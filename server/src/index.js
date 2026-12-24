/* ============================================================
   TossKing API — Cloudflare Worker + D1
   ------------------------------------------------------------
   Auth: PBKDF2-hashed passwords + bearer session tokens.
   Money: coins (1 coin = Rs 1), guarded atomic balance updates.
   Bets: instant games settle server-side with crypto RNG;
         match bets settle when the owner records the real toss.
   ============================================================ */

const SESSION_DAYS = 7;
const MAX_SESSIONS_PER_USER = 5;
const MAX_BODY_BYTES = 2_000_000;
// bump this when the platform rules change: every player must accept them again
const RULES_VERSION = 1;
const PASS_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';
const ID_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/* ---------------- tiny helpers ---------------- */

const json = (data, status = 200) => ({ status, body: JSON.stringify(data) });

function uid(prefix) {
  const a = crypto.getRandomValues(new Uint8Array(8));
  const rand = Array.from(a, (x) => ID_ALPHABET[x % ID_ALPHABET.length]).join('');
  return prefix + Date.now().toString(36) + rand;
}

function randPass(n) {
  const a = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(a, (x) => PASS_CHARS[x % PASS_CHARS.length]).join('');
}

function secureRandomInt(n) {
  const a = crypto.getRandomValues(new Uint32Array(1));
  return a[0] % n;
}

async function sha256Hex(str) {
  return bytesToHex(await crypto.subtle.digest('SHA-256', enc.encode(str)));
}

function randomToken() {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(32))); // 256-bit
}

// constant-time string compare
function safeEqual(a, b) {
  a = String(a); b = String(b);
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

// whole, safe, positive-or-zero integers only
function toInt(v, max = 1_000_000_000) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || Math.abs(n) > max) return 0;
  return n;
}

const clip = (v, n) => String(v ?? '').trim().slice(0, n);

const COMMON_PASSWORDS = new Set([
  'password', 'password1', 'password123', '12345678', '123456789', '1234567890', 'qwerty123', 'qwertyuiop',
  'iloveyou', 'admin123', 'letmein1', 'welcome1', 'abc12345', 'abcd1234', '11111111', '00000000', 'test1234',
  'tossking', 'tossking1', 'tossking123', 'owner123', 'owner@123', 'demo1234', 'player123',
]);

// Login password policy: 8+ chars, a letter AND a number, not common, not the User ID
function passwordProblem(pw, username) {
  if (pw.length < 8) return 'Password must be at least 8 characters';
  if (pw.length > 100) return 'Password is too long (max 100 characters)';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Password must contain at least one letter and one number';
  if (COMMON_PASSWORDS.has(pw.toLowerCase())) return 'That password is too common — choose a harder one';
  if (username && pw.toLowerCase().includes(String(username).toLowerCase()) && String(username).length >= 4)
    return 'Password must not contain your User ID';
  return '';
}

// Withdrawal password: 6-32 chars (digits allowed), must differ from the login password
function withdrawPassProblem(pw) {
  if (pw.length < 6) return 'Withdrawal password must be at least 6 characters';
  if (pw.length > 32) return 'Withdrawal password is too long (max 32 characters)';
  if (/^(.)\1+$/.test(pw) || ['123456', '1234567', '12345678', '654321', '000000', '111111'].includes(pw))
    return 'Withdrawal password is too easy to guess';
  return '';
}

// ---- fixed-window rate limiter backed by D1 ----
async function rateLimit(db, key, max, windowSec) {
  const now = Math.floor(Date.now() / 1000);
  try {
    const row = await db
      .prepare(
        `INSERT INTO rate_limits (key, count, reset_at) VALUES (?1, 1, ?2)
         ON CONFLICT(key) DO UPDATE SET
           count    = CASE WHEN reset_at <= ?3 THEN 1 ELSE count + 1 END,
           reset_at = CASE WHEN reset_at <= ?3 THEN ?2 ELSE reset_at END
         RETURNING count, reset_at`
      )
      .bind(key, now + windowSec, now)
      .first();
    if (row && row.count > max) return { ok: false, retryAfter: Math.max(1, row.reset_at - now) };
  } catch (e) {
    if (String(e?.message || '').includes('no such table')) throw e;
    /* limiter failure must never take the API down */
  }
  return { ok: true };
}

const tooMany = (r) =>
  json({ error: `Too many requests. Please wait ${Math.ceil(r.retryAfter / 60) || 1} minute(s) and try again.` }, 429);

async function audit(db, actor, action, target = '', detail = '', ip = '') {
  try {
    await db
      .prepare('INSERT INTO audit_log (actor, action, target, detail, ip) VALUES (?, ?, ?, ?, ?)')
      .bind(clip(actor, 60), clip(action, 60), clip(target, 80), clip(detail, 300), clip(ip, 60))
      .run();
  } catch { /* audit must never break the request */ }
}

// ---- country rule (Cloudflare supplies the visitor's country on every request) ----
const parseCountries = (v) =>
  String(v || '').split(/[\s,;]+/).map((c) => c.trim().toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c));

function countryProblem(settings, country) {
  if (!country || country === 'XX') return ''; // unknown (e.g. local dev) -> not blocked
  const blocked = parseCountries(settings.blockedCountries);
  const allowed = parseCountries(settings.allowedCountries);
  if (blocked.includes(country)) return 'This service is not available in your country.';
  if (allowed.length && !allowed.includes(country)) return 'This service is not available in your country.';
  return '';
}

// SQLite datetime('now') -> ISO with Z so the client renders local time correctly
const isoTS = (s) => (s ? (s.includes('T') ? s : s.replace(' ', 'T') + 'Z') : null);

/* ---------------- password hashing (PBKDF2-SHA256) ---------------- */

const enc = new TextEncoder();

function bytesToHex(buf) {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}
function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

async function hashPassword(pw, saltHex) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: hexToBytes(saltHex), iterations: 100000 },
    key,
    256
  );
  return bytesToHex(bits);
}

async function makePasswordRecord(pw) {
  const salt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await hashPassword(pw, salt);
  return `pbkdf2$${salt}$${hash}`;
}

async function verifyPassword(pw, record) {
  try {
    const [, salt, hash] = String(record).split('$');
    if (!salt || !hash) return false;
    const candidate = await hashPassword(pw, salt);
    // constant-time-ish compare
    if (candidate.length !== hash.length) return false;
    let diff = 0;
    for (let i = 0; i < hash.length; i++) diff |= candidate.charCodeAt(i) ^ hash.charCodeAt(i);
    return diff === 0;
  } catch {
    return false;
  }
}

/* ---------------- row -> client shape ---------------- */

const safeUser = (r) =>
  r && {
    id: r.id,
    role: r.role,
    username: r.username,
    name: r.name,
    balance: r.balance,
    status: r.status,
    mustChangePass: !!r.must_change_pass,
    hasWithdrawPass: !!r.has_wd_pass,
    rulesAccepted: (r.rules_version || 0) >= RULES_VERSION,
    setupRequired: needsSetup(r),
    payoutAccount: r.payout_label || '',
    limits: rowLimits(r),
    createdAt: isoTS(r.created_at),
  };

// players must finish: change temp password -> set withdrawal password -> accept rules
function needsSetup(r) {
  return r.role === 'user' && (!!r.must_change_pass || !r.has_wd_pass || (r.rules_version || 0) < RULES_VERSION);
}

const USER_SELECT = `SELECT u.*, (COALESCE(sec.withdraw_pass, '') != '') AS has_wd_pass,
  COALESCE(sec.rules_version, 0) AS rules_version, COALESCE(sec.payout_label, '') AS payout_label,
  COALESCE(lim.loss_limit, 0) AS loss_limit, lim.next_limit, lim.next_limit_at, lim.break_until
  FROM users u LEFT JOIN user_security sec ON sec.user_id = u.id
  LEFT JOIN player_limits lim ON lim.user_id = u.id`;

// Player's own safety limits. A raised limit is parked in next_limit until next_limit_at.
function rowLimits(r) {
  const due = r.next_limit_at && Date.parse(isoTS(r.next_limit_at)) <= Date.now();
  return {
    lossLimit: due ? r.next_limit || 0 : r.loss_limit || 0, // 0 = no limit
    nextLimit: r.next_limit_at && !due ? r.next_limit || 0 : null,
    nextLimitAt: r.next_limit_at && !due ? isoTS(r.next_limit_at) : null,
    breakUntil: r.break_until && Date.parse(isoTS(r.break_until)) > Date.now() ? isoTS(r.break_until) : null,
  };
}

const rowDeposit = (r, withShot = false) =>
  r && {
    id: r.id,
    userId: r.user_id,
    username: r.username,
    name: r.name,
    amount: r.amount,
    txnRef: r.txn_ref,
    // screenshots are large — the state poll only says whether one exists;
    // the image itself is fetched on demand via GET /api/deposits/:id/screenshot
    payerAccount: r.payer_account || '',
    hasScreenshot: !!r.has_shot || !!r.screenshot,
    screenshot: withShot ? r.screenshot || '' : '',
    status: r.status,
    coinsAdded: r.coins_added,
    note: r.note || '',
    createdAt: isoTS(r.created_at),
    processedAt: isoTS(r.processed_at),
  };

const rowWithdrawal = (r) =>
  r && {
    id: r.id,
    userId: r.user_id,
    username: r.username,
    name: r.name,
    amount: r.amount,
    method: r.method,
    accountName: r.account_name,
    upiId: r.upi_id,
    accountNumber: r.account_number,
    ifsc: r.ifsc,
    bankName: r.bank_name,
    status: r.status,
    note: r.note || '',
    createdAt: isoTS(r.created_at),
    processedAt: isoTS(r.processed_at),
  };

const rowBet = (r) =>
  r && {
    id: r.id,
    userId: r.user_id,
    username: r.username,
    game: r.game,
    gameName: r.game_name,
    matchId: r.match_id || null,
    choice: r.choice,
    choiceLabel: r.choice_label,
    result: r.result || null,
    resultLabel: r.result_label || null,
    amount: r.amount,
    payout: r.payout,
    win: r.win === null || r.win === undefined ? null : !!r.win,
    status: r.status,
    balanceAfter: r.balance_after,
    createdAt: isoTS(r.created_at),
    settledAt: isoTS(r.settled_at),
  };

const rowMatch = (r) =>
  r && {
    id: r.id,
    teamA: r.team_a,
    teamB: r.team_b,
    tossTime: r.toss_time || '',
    note: r.note || '',
    status: r.status,
    result: r.result || null,
    createdAt: isoTS(r.created_at),
    settledAt: isoTS(r.settled_at),
  };

const rowAdjustment = (r) =>
  r && {
    id: r.id,
    userId: r.user_id,
    username: r.username,
    delta: r.delta,
    balanceAfter: r.balance_after,
    note: r.note || '',
    createdAt: isoTS(r.created_at),
  };

/* ---------------- settings ---------------- */

const SETTING_KEYS = [
  'siteName', 'upiId', 'upiName', 'upiNumber', 'supportNote',
  'minDeposit', 'minWithdraw', 'maxWithdraw', 'minBet', 'maxBet', 'payoutRate',
  'blockedCountries', 'allowedCountries',
  'tagline', 'announcement', 'supportContact', 'showSiteName',
];

async function loadSettings(db) {
  const defaults = {
    siteName: 'TossKing',
    upiId: '',
    upiName: '',
    upiNumber: '',
    supportNote: '',
    minDeposit: 100,
    minWithdraw: 200,
    maxWithdraw: 50000,
    minBet: 10,
    maxBet: 5000,
    payoutRate: 95,
    blockedCountries: '',
    allowedCountries: '',
    tagline: '',
    announcement: '',
    supportContact: '',
    showSiteName: '1',
    logoVersion: '', // changes on every upload; '' = built-in logo
  };
  try {
    // the logo image itself is large, so it is only served by GET /api/logo
    const { results } = await db.prepare("SELECT key, value FROM settings WHERE key != 'siteLogo'").all();
    for (const row of results || []) {
      if (row.key === 'logoVersion' || SETTING_KEYS.includes(row.key)) defaults[row.key] = row.value;
    }
  } catch {
    /* fresh database without seed — defaults apply */
  }
  for (const k of ['minDeposit', 'minWithdraw', 'maxWithdraw', 'minBet', 'maxBet', 'payoutRate']) {
    defaults[k] = Math.floor(Number(defaults[k]) || 0);
  }
  return defaults;
}

/* ---------------- money ops (guarded, atomic where it matters) ---------------- */

async function debit(db, userId, amount) {
  const r = await db
    .prepare('UPDATE users SET balance = balance - ? WHERE id = ? AND balance >= ? AND status = ?')
    .bind(amount, userId, amount, 'active')
    .run();
  return r.meta.changes === 1;
}

async function credit(db, userId, amount) {
  await db.prepare('UPDATE users SET balance = balance + ? WHERE id = ?').bind(amount, userId).run();
}

async function getBalance(db, userId) {
  const r = await db.prepare('SELECT balance, status FROM users WHERE id = ?').bind(userId).first();
  return r ? { balance: r.balance, status: r.status } : null;
}

/* ---------------- router ---------------- */

const ROUTES = [];
function on(method, pattern, handler, opts = {}) {
  ROUTES.push({
    method,
    parts: pattern.split('/').filter(Boolean),
    handler,
    owner: !!opts.owner,
    // owner-only routes always require a valid session
    auth: !!opts.auth || !!opts.owner,
  });
}

function matchRoute(method, pathname) {
  const parts = pathname.split('/').filter(Boolean);
  for (const r of ROUTES) {
    if (r.method !== method || r.parts.length !== parts.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < parts.length; i++) {
      const p = r.parts[i];
      if (p.startsWith(':')) params[p.slice(1)] = decodeURIComponent(parts[i]);
      else if (p !== parts[i]) { ok = false; break; }
    }
    if (ok) return { route: r, params };
  }
  return null;
}

function corsHeaders(env, requestOrigin) {
  const cfg = String(env.ALLOWED_ORIGIN || '*').trim();
  const h = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (cfg === '*') {
    h['Access-Control-Allow-Origin'] = '*';
  } else {
    const allowed = cfg.split(',').map((x) => x.trim()).filter(Boolean);
    // only echo an origin that is explicitly allowed
    if (requestOrigin && allowed.includes(requestOrigin)) h['Access-Control-Allow-Origin'] = requestOrigin;
  }
  return h;
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Cross-Origin-Resource-Policy': 'cross-origin',
};

function bearerToken(request) {
  const h = request.headers.get('Authorization') || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
}

// Session tokens are random 256-bit values; only their SHA-256 is stored in D1,
// so a database leak does not expose usable sessions.
async function getAuthUser(request, db) {
  const token = bearerToken(request);
  if (!token || token.length > 200) return null;
  const hash = await sha256Hex(token);
  const r = await db
    .prepare(
      `${USER_SELECT} JOIN sessions s ON s.user_id = u.id
       WHERE s.token = ? AND s.expires_at > datetime('now')`
    )
    .bind(hash)
    .first();
  return r ? { user: r, tokenHash: hash } : null;
}

// block money / game actions until the player finished account setup
const setupGate = (user) =>
  needsSetup({ ...user })
    ? json({ error: 'Finish your account setup first (password, withdrawal password and rules).', code: 'SETUP_REQUIRED' }, 403)
    : null;

const suspendedGate = (user) =>
  user.status !== 'active' ? json({ error: 'Your account is suspended. Please contact the owner.' }, 403) : null;

// owner is never geo-blocked; players are checked on every money/game action
function geoGate(settings, ctx) {
  if (ctx.user && ctx.user.role === 'owner') return null;
  const msg = countryProblem(settings, ctx.country);
  return msg ? json({ error: msg, code: 'COUNTRY_BLOCKED' }, 403) : null;
}

/* ============================ route handlers ============================ */

/* ---- public ---- */

on('GET', '/api/health', async ({ db }) => {
  let dbOk = true;
  try { await db.prepare('SELECT 1').first(); } catch { dbOk = false; }
  return json({ ok: true, service: 'tossking-api', database: dbOk ? 'up' : 'unavailable', time: new Date().toISOString() });
});

// Public settings: only what the login/terms pages need. Payment details are
// served to logged-in players only (via /api/state).
on('GET', '/api/settings', async ({ db }) => {
  const st = await loadSettings(db);
  return json({
    settings: {
      siteName: st.siteName,
      payoutRate: st.payoutRate,
      minBet: st.minBet,
      maxBet: st.maxBet,
      minDeposit: st.minDeposit,
      minWithdraw: st.minWithdraw,
      maxWithdraw: st.maxWithdraw,
      blockedCountries: st.blockedCountries,
      allowedCountries: st.allowedCountries,
      tagline: st.tagline,
      supportContact: st.supportContact,
      showSiteName: st.showSiteName,
      logoVersion: st.logoVersion,
    },
    rulesVersion: RULES_VERSION,
  });
});

// Site logo (public: the login page shows it). Clients refetch only when logoVersion changes.
on('GET', '/api/logo', async ({ db }) => {
  const { results } = await db.prepare("SELECT key, value FROM settings WHERE key IN ('siteLogo', 'logoVersion')").all();
  const m = Object.fromEntries((results || []).map((r) => [r.key, r.value]));
  return json({ logo: m.siteLogo || '', logoVersion: m.logoVersion || '' });
});

// First-time owner creation. Protected by BOOTSTRAP_SECRET; only works while
// no owner account exists yet.
on('POST', '/api/bootstrap', async ({ db, env, body, ip }) => {
  const rl = await rateLimit(db, `boot:${ip}`, 5, 900);
  if (!rl.ok) return tooMany(rl);

  const secret = String(env.BOOTSTRAP_SECRET || '');
  if (!secret) return json({ error: 'Server not set up yet: the owner must run "wrangler secret put BOOTSTRAP_SECRET" first.' }, 400);
  if (!safeEqual(String(body.secret || ''), secret)) {
    await audit(db, '', 'bootstrap_bad_secret', '', '', ip);
    return json({ error: 'Invalid setup secret.' }, 403);
  }

  const ownerRow = await db.prepare("SELECT id FROM users WHERE role = 'owner' LIMIT 1").first();
  if (ownerRow) return json({ error: 'An owner account already exists on this database.' }, 400);

  const username = String(body.username || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!/^[a-z0-9_]{3,15}$/.test(username)) return json({ error: 'Owner ID must be 3-15 characters (letters, numbers, _).' }, 400);
  if (password.length < 10) return json({ error: 'Owner password must be at least 10 characters.' }, 400);
  const pwProblem = passwordProblem(password, username);
  if (pwProblem) return json({ error: pwProblem }, 400);
  const exists = await db.prepare('SELECT id FROM users WHERE username = ?').bind(username).first();
  if (exists) return json({ error: 'This User ID already exists. Choose another one.' }, 400);

  const id = uid('U_');
  await db
    .prepare(
      `INSERT INTO users (id, role, username, password, name, balance, status, must_change_pass)
       VALUES (?, 'owner', ?, ?, 'Owner', 0, 'active', 0)`
    )
    .bind(id, username, await makePasswordRecord(password))
    .run();
  await audit(db, username, 'owner_created', id, '', ip);
  return json({ ok: true, username });
});

const BAD_LOGIN = 'Incorrect User ID or password.';
let DUMMY_RECORD = null; // used to keep timing equal when the User ID does not exist

on('POST', '/api/login', async ({ db, body, ip, country }) => {
  const uname = String(body.username || '').trim().toLowerCase().slice(0, 40);
  const password = String(body.password || '').slice(0, 200);
  if (!uname || !password) return json({ error: 'Enter your User ID and password.' }, 400);

  // per-IP throttle (stops one machine from trying many IDs / passwords)
  const rl = await rateLimit(db, `login:${ip}`, 30, 600);
  if (!rl.ok) return tooMany(rl);

  // per-User-ID lock: 8 wrong passwords -> 10 minute lock
  const att = await db
    .prepare(`SELECT fails, (locked_until IS NOT NULL AND locked_until > datetime('now')) AS locked FROM login_attempts WHERE username = ?`)
    .bind(uname)
    .first();
  if (att && att.locked) return json({ error: 'Too many failed attempts. Try again in 10 minutes.' }, 429);

  const user = await db.prepare('SELECT * FROM users WHERE username = ?').bind(uname).first();
  if (!user) {
    // same work + same message as a wrong password: no User-ID enumeration
    if (!DUMMY_RECORD) DUMMY_RECORD = await makePasswordRecord('dummy-password-for-timing');
    await verifyPassword(password, DUMMY_RECORD);
    return json({ error: BAD_LOGIN }, 401);
  }
  if (!(await verifyPassword(password, user.password))) {
    await db
      .prepare(
        `INSERT INTO login_attempts (username, fails, locked_until) VALUES (?, 1, NULL)
         ON CONFLICT(username) DO UPDATE SET
           fails = CASE WHEN fails >= 7 THEN 0 ELSE fails + 1 END,
           locked_until = CASE WHEN fails >= 7 THEN datetime('now', '+10 minutes') ELSE locked_until END`
      )
      .bind(uname)
      .run();
    if (user.role === 'owner') await audit(db, uname, 'owner_login_failed', user.id, '', ip);
    return json({ error: BAD_LOGIN }, 401);
  }
  await db.prepare('DELETE FROM login_attempts WHERE username = ?').bind(uname).run();
  await db.prepare(`DELETE FROM sessions WHERE expires_at < datetime('now')`).run();

  if (user.status !== 'active') return json({ error: 'Your account is suspended. Please contact the owner.' }, 403);
  if (user.role !== 'owner') {
    const settings = await loadSettings(db);
    const geo = countryProblem(settings, country);
    if (geo) return json({ error: geo, code: 'COUNTRY_BLOCKED' }, 403);
  }

  const token = randomToken();
  const tokenHash = await sha256Hex(token);
  await db
    .prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, datetime('now', '+${SESSION_DAYS} days'))`)
    .bind(tokenHash, user.id)
    .run();
  // drop sessions from the old (un-hashed) token format, then keep only the
  // most recently CREATED few per account (order by insertion, not by expiry date)
  await db.prepare('DELETE FROM sessions WHERE length(token) != 64').run();
  await db
    .prepare(
      `DELETE FROM sessions WHERE user_id = ? AND token NOT IN
         (SELECT token FROM sessions WHERE user_id = ? ORDER BY rowid DESC LIMIT ${MAX_SESSIONS_PER_USER})`
    )
    .bind(user.id, user.id)
    .run();
  await audit(db, uname, user.role === 'owner' ? 'owner_login' : 'login', user.id, country || '', ip);

  const full = await db.prepare(`${USER_SELECT} WHERE u.id = ?`).bind(user.id).first();
  return json({ token, user: safeUser(full) });
});

on('POST', '/api/logout', async ({ db, tokenHash }) => {
  if (tokenHash) await db.prepare('DELETE FROM sessions WHERE token = ?').bind(tokenHash).run();
  return json({ ok: true });
}, { auth: true });

/* ---- session-scoped state ---- */

// Single fetch that refreshes the whole client snapshot, scoped by role.
const DEPOSIT_COLS =
  "d.id, d.user_id, d.username, d.name, d.amount, d.txn_ref, d.status, d.coins_added, d.note, d.created_at, d.processed_at, (d.screenshot != '') AS has_shot, COALESCE(e.payer_account, '') AS payer_account";

on('GET', '/api/state', async ({ db, user }) => {
  const settings = await loadSettings(db);
  const out = { me: safeUser(user), settings, rulesVersion: RULES_VERSION, users: [], bets: [], deposits: [], withdrawals: [], matches: [], adjustments: [] };

  const matches = await db.prepare('SELECT * FROM matches ORDER BY created_at DESC').all();
  out.matches = (matches.results || []).map(rowMatch);
  // name -> version only; the app fetches an image once per version
  const logos = await db.prepare('SELECT team, version FROM team_logos').all();
  out.teamLogoVersions = Object.fromEntries((logos.results || []).map((l) => [l.team, l.version]));

  if (user.role === 'owner') {
    const users = await db.prepare(`${USER_SELECT} WHERE u.role = 'user' ORDER BY u.created_at ASC`).all();
    out.users = (users.results || []).map(safeUser);
    const bets = await db.prepare('SELECT * FROM bets ORDER BY created_at DESC LIMIT 500').all();
    out.bets = (bets.results || []).map(rowBet);
    const deps = await db.prepare(`SELECT ${DEPOSIT_COLS} FROM deposits d LEFT JOIN deposit_extra e ON e.deposit_id = d.id ORDER BY d.created_at DESC LIMIT 300`).all();
    out.deposits = (deps.results || []).map(rowDeposit);
    const wds = await db.prepare('SELECT * FROM withdrawals ORDER BY created_at DESC LIMIT 300').all();
    out.withdrawals = (wds.results || []).map(rowWithdrawal);
    const adjs = await db.prepare('SELECT * FROM adjustments ORDER BY created_at DESC LIMIT 50').all();
    out.adjustments = (adjs.results || []).map(rowAdjustment);
  } else {
    out.users = [safeUser(user)];
    // payment details are only handed to logged-in players
    const bets = await db.prepare('SELECT * FROM bets WHERE user_id = ? ORDER BY created_at DESC LIMIT 300').bind(user.id).all();
    out.bets = (bets.results || []).map(rowBet);
    const deps = await db.prepare(`SELECT ${DEPOSIT_COLS} FROM deposits d LEFT JOIN deposit_extra e ON e.deposit_id = d.id WHERE d.user_id = ? ORDER BY d.created_at DESC LIMIT 100`).bind(user.id).all();
    out.deposits = (deps.results || []).map(rowDeposit);
    const wds = await db.prepare('SELECT * FROM withdrawals WHERE user_id = ? ORDER BY created_at DESC LIMIT 100').bind(user.id).all();
    out.withdrawals = (wds.results || []).map(rowWithdrawal);
    const adjs = await db.prepare('SELECT * FROM adjustments WHERE user_id = ? ORDER BY created_at DESC LIMIT 30').bind(user.id).all();
    out.adjustments = (adjs.results || []).map(rowAdjustment);
  }
  return json(out);
}, { auth: true });

/* ---- account security (player + owner) ---- */

async function wdLocked(db, userId) {
  const r = await db
    .prepare(`SELECT (wd_locked_until IS NOT NULL AND wd_locked_until > datetime('now')) AS locked FROM user_security WHERE user_id = ?`)
    .bind(userId)
    .first();
  return !!(r && r.locked);
}

async function getSec(db, userId) {
  return (await db.prepare('SELECT * FROM user_security WHERE user_id = ?').bind(userId).first()) || null;
}

on('POST', '/api/me/password', async ({ db, user, body, ip, tokenHash }) => {
  const rl = await rateLimit(db, `pw:${user.id}`, 10, 3600);
  if (!rl.ok) return tooMany(rl);
  const current = String(body.current || '').slice(0, 200);
  const next = String(body.next || '');
  if (!(await verifyPassword(current, user.password))) return json({ error: 'Current password is incorrect' }, 400);
  if (next === current) return json({ error: 'New password must be different from the current one' }, 400);
  const problem = passwordProblem(next, user.username);
  if (problem) return json({ error: problem }, 400);
  // the withdrawal password must never equal the login password
  const sec = await getSec(db, user.id);
  if (sec && sec.withdraw_pass && (await verifyPassword(next, sec.withdraw_pass)))
    return json({ error: 'Login password must be different from your withdrawal password' }, 400);

  await db
    .prepare('UPDATE users SET password = ?, must_change_pass = 0 WHERE id = ?')
    .bind(await makePasswordRecord(next), user.id)
    .run();
  // sign out every other device
  await db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').bind(user.id, tokenHash).run();
  await audit(db, user.username, 'password_changed', user.id, '', ip);
  return json({ ok: true });
}, { auth: true });

// Set (first time) or change the WITHDRAWAL password.
on('POST', '/api/me/withdraw-password', async ({ db, user, body, ip }) => {
  if (user.role !== 'user') return json({ error: 'Only players have a withdrawal password' }, 400);
  if (user.must_change_pass) return json({ error: 'Change your temporary login password first' }, 400);
  const rl = await rateLimit(db, `wpw:${user.id}`, 10, 3600);
  if (!rl.ok) return tooMany(rl);

  const loginPass = String(body.loginPassword || '').slice(0, 200);
  const next = String(body.next || '');
  const current = String(body.current || '');
  if (!(await verifyPassword(loginPass, user.password))) return json({ error: 'Your login password is incorrect' }, 400);

  const sec = await getSec(db, user.id);
  if (sec && sec.withdraw_pass) {
    // changing an existing withdrawal password also needs the current one (and respects the lock)
    if (await wdLocked(db, user.id))
      return json({ error: 'Withdrawal password is locked after too many wrong attempts. Try again later or contact the owner.' }, 429);
    if (!(await verifyPassword(current, sec.withdraw_pass))) {
      await db
        .prepare(`UPDATE user_security SET wd_fails = wd_fails + 1,
                    wd_locked_until = CASE WHEN wd_fails + 1 >= 5 THEN datetime('now', '+30 minutes') ELSE wd_locked_until END
                  WHERE user_id = ?`)
        .bind(user.id)
        .run();
      return json({ error: 'Current withdrawal password is incorrect' }, 400);
    }
  }
  const problem = withdrawPassProblem(next);
  if (problem) return json({ error: problem }, 400);
  if (await verifyPassword(next, user.password)) return json({ error: 'Withdrawal password must be DIFFERENT from your login password' }, 400);

  await db
    .prepare(
      `INSERT INTO user_security (user_id, withdraw_pass) VALUES (?, ?)
       ON CONFLICT(user_id) DO UPDATE SET withdraw_pass = excluded.withdraw_pass, wd_fails = 0, wd_locked_until = NULL`
    )
    .bind(user.id, await makePasswordRecord(next))
    .run();
  await audit(db, user.username, 'withdraw_password_set', user.id, '', ip);
  return json({ ok: true });
}, { auth: true });

// Player accepts the platform rules (version-stamped, with the country we saw).
on('POST', '/api/me/accept-rules', async ({ db, user, body, ip, country }) => {
  if (user.role !== 'user') return json({ ok: true });
  if (user.must_change_pass) return json({ error: 'Change your temporary login password first' }, 400);
  if (body.accept !== true || body.confirmAge !== true || body.confirmCountry !== true)
    return json({ error: 'You must tick every confirmation to continue' }, 400);
  const settings = await loadSettings(db);
  const geo = countryProblem(settings, country);
  if (geo) return json({ error: geo, code: 'COUNTRY_BLOCKED' }, 403);
  await db
    .prepare(
      `INSERT INTO user_security (user_id, rules_version, rules_accepted_at, rules_country) VALUES (?, ?, datetime('now'), ?)
       ON CONFLICT(user_id) DO UPDATE SET rules_version = excluded.rules_version,
         rules_accepted_at = excluded.rules_accepted_at, rules_country = excluded.rules_country`
    )
    .bind(user.id, RULES_VERSION, country || '')
    .run();
  await audit(db, user.username, 'rules_accepted', user.id, `v${RULES_VERSION} ${country || ''}`, ip);
  return json({ ok: true });
}, { auth: true });

/* ---- player safety limits ---- */

const BREAK_DAYS = [1, 7, 30, 180];

// no bets or deposits while the player is on a break (withdrawals stay open)
function breakGate(user) {
  const until = rowLimits(user).breakUntil;
  return until
    ? json({ error: `You are on a break until ${until.slice(0, 16).replace('T', ' ')} UTC. Withdrawals are still open.`, code: 'ON_BREAK' }, 403)
    : null;
}

// net loss over the last 24 hours; open bets count as lost until they settle
async function lossLimitGate(db, user, stake) {
  const { lossLimit } = rowLimits(user);
  if (!lossLimit) return null;
  const r = await db
    .prepare(`SELECT COALESCE(SUM(amount - payout), 0) AS lost FROM bets
              WHERE user_id = ? AND status != 'cancelled' AND created_at > datetime('now', '-1 day')`)
    .bind(user.id)
    .first();
  const left = Math.max(0, lossLimit - Math.max(0, r.lost));
  if (stake <= left) return null;
  return json({ error: `This bet would pass your daily loss limit of ${lossLimit} coins. You have ${left} left for now.`, code: 'LOSS_LIMIT' }, 403);
}

// Lowering a limit is instant. Raising or removing one waits 24 hours.
on('POST', '/api/me/limits', async ({ db, user, body, ip }) => {
  if (user.role !== 'user') return json({ error: 'Only players have limits' }, 400);
  const raw = Number(body.lossLimit);
  if (!Number.isInteger(raw) || raw < 0 || raw > 100_000_000) return json({ error: 'Enter a whole number of coins (0 = no limit)' }, 400);
  const cur = rowLimits(user).lossLimit;
  const loosen = cur > 0 && (raw === 0 || raw > cur);
  await db
    .prepare(
      `INSERT INTO player_limits (user_id, loss_limit, next_limit, next_limit_at)
       VALUES (?1, ?2, ?3, CASE WHEN ?4 = 1 THEN datetime('now', '+1 day') END)
       ON CONFLICT(user_id) DO UPDATE SET loss_limit = excluded.loss_limit,
         next_limit = excluded.next_limit, next_limit_at = excluded.next_limit_at`
    )
    .bind(user.id, loosen ? cur : raw, loosen ? raw : null, loosen ? 1 : 0)
    .run();
  await audit(db, user.username, 'loss_limit_set', user.id, `${raw || 'none'}${loosen ? ' (in 24h)' : ''}`, ip);
  return json({ ok: true, delayed: loosen });
}, { auth: true });

// A break can be extended but never shortened by the player.
on('POST', '/api/me/break', async ({ db, user, body, ip }) => {
  if (user.role !== 'user') return json({ error: 'Only players can take a break' }, 400);
  const days = Number(body.days);
  if (!BREAK_DAYS.includes(days)) return json({ error: 'Choose how long the break should be' }, 400);
  await db
    .prepare(
      `INSERT INTO player_limits (user_id, break_until) VALUES (?1, datetime('now', ?2))
       ON CONFLICT(user_id) DO UPDATE SET break_until = MAX(COALESCE(break_until, ''), excluded.break_until)`
    )
    .bind(user.id, `+${days} days`)
    .run();
  await audit(db, user.username, 'break_started', user.id, `${days} day(s)`, ip);
  return json({ ok: true });
}, { auth: true });

/* ---- owner: users ---- */

on('POST', '/api/users', async ({ db, body, user: actor, ip }) => {
  let uname = String(body.username || '').trim().toLowerCase();
  if (!uname) {
    for (let tries = 0; tries < 20; tries++) {
      const candidate = 'player' + Math.floor(100 + secureRandomInt(900));
      const taken = await db.prepare('SELECT id FROM users WHERE username = ?').bind(candidate).first();
      if (!taken) { uname = candidate; break; }
    }
    if (!uname) return json({ error: 'Could not generate a free User ID — specify one manually.' }, 500);
  }
  if (!/^[a-z0-9_]{3,15}$/.test(uname)) return json({ error: 'User ID must be 3-15 characters (letters, numbers, _)' }, 400);
  const exists = await db.prepare('SELECT id FROM users WHERE username = ?').bind(uname).first();
  if (exists) return json({ error: 'This User ID already exists. Choose another one.' }, 400);

  const tempPassword = randPass(8);
  const id = uid('U_');
  const balance = Math.max(0, toInt(body.initialCoins, 10_000_000));
  const name = clip(body.name || uname, 60);
  await db
    .prepare(
      `INSERT INTO users (id, role, username, password, name, balance, status, must_change_pass)
       VALUES (?, 'user', ?, ?, ?, ?, 'active', 1)`
    )
    .bind(id, uname, await makePasswordRecord(tempPassword), name, balance)
    .run();
  if (balance > 0) {
    await db
      .prepare(`INSERT INTO adjustments (id, user_id, username, delta, balance_after, note) VALUES (?, ?, ?, ?, ?, ?)`)
      .bind(uid('A_'), id, uname, balance, balance, 'Opening coins at account creation')
      .run();
  }
  await audit(db, actor.username, 'user_created', id, uname, ip);
  const row = await db.prepare(`${USER_SELECT} WHERE u.id = ?`).bind(id).first();
  return json({ user: safeUser(row), tempPassword });
}, { owner: true });

// Totals for every player, counted in the database (the app only holds the newest bets)
on('GET', '/api/users/totals', async ({ db }) => {
  const [bets, deps, wds] = await db.batch([
    db.prepare(`SELECT user_id, COUNT(*) AS bets, SUM(status IN ('won', 'lost')) AS settled, SUM(status = 'won') AS won,
                SUM(CASE WHEN status IN ('won', 'lost') THEN payout - amount ELSE 0 END) AS net
                FROM bets WHERE status != 'cancelled' GROUP BY user_id`),
    db.prepare("SELECT user_id, SUM(coins_added) AS total FROM deposits WHERE status = 'approved' GROUP BY user_id"),
    db.prepare("SELECT user_id, SUM(amount) AS total FROM withdrawals WHERE status = 'approved' GROUP BY user_id"),
  ]);
  const totals = {};
  const of = (id) => (totals[id] ||= { bets: 0, settled: 0, won: 0, net: 0, deposited: 0, withdrawn: 0 });
  for (const { user_id: id, ...b } of bets.results) Object.assign(of(id), b);
  for (const d of deps.results) of(d.user_id).deposited = d.total;
  for (const w of wds.results) of(w.user_id).withdrawn = w.total;
  return json({ totals });
}, { owner: true });

on('GET', '/api/users/:id/history', async ({ db, params }) => {
  const id = params.id;
  const [bets, deps, wds, adjs] = await db.batch([
    db.prepare('SELECT * FROM bets WHERE user_id = ? ORDER BY created_at DESC LIMIT 100').bind(id),
    db.prepare(`SELECT ${DEPOSIT_COLS} FROM deposits d LEFT JOIN deposit_extra e ON e.deposit_id = d.id WHERE d.user_id = ? ORDER BY d.created_at DESC LIMIT 100`).bind(id),
    db.prepare('SELECT * FROM withdrawals WHERE user_id = ? ORDER BY created_at DESC LIMIT 100').bind(id),
    db.prepare('SELECT * FROM adjustments WHERE user_id = ? ORDER BY created_at DESC LIMIT 100').bind(id),
  ]);
  return json({
    bets: bets.results.map(rowBet), deposits: deps.results.map(rowDeposit),
    withdrawals: wds.results.map(rowWithdrawal), adjustments: adjs.results.map(rowAdjustment),
  });
}, { owner: true });

on('POST', '/api/users/:id/password-reset', async ({ db, params, user: actor, ip }) => {
  const target = await db.prepare("SELECT * FROM users WHERE id = ? AND role = 'user'").bind(params.id).first();
  if (!target) return json({ error: 'User not found' }, 404);
  const tempPassword = randPass(8);
  await db.batch([
    db.prepare('UPDATE users SET password = ?, must_change_pass = 1 WHERE id = ?').bind(await makePasswordRecord(tempPassword), params.id),
    db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(params.id), // kick every device
    db.prepare('DELETE FROM login_attempts WHERE username = ?').bind(target.username),
  ]);
  await audit(db, actor.username, 'password_reset', params.id, target.username, ip);
  return json({ tempPassword });
}, { owner: true });

// forgotten withdrawal password / lock: owner clears it, player sets a new one on next login
on('POST', '/api/users/:id/withdraw-reset', async ({ db, params, user: actor, ip }) => {
  const target = await db.prepare("SELECT * FROM users WHERE id = ? AND role = 'user'").bind(params.id).first();
  if (!target) return json({ error: 'User not found' }, 404);
  await db
    .prepare(`UPDATE user_security SET withdraw_pass = '', wd_fails = 0, wd_locked_until = NULL WHERE user_id = ?`)
    .bind(params.id)
    .run();
  await audit(db, actor.username, 'withdraw_password_reset', params.id, target.username, ip);
  return json({ ok: true });
}, { owner: true });

// allow a player to register a different payout account (after the owner verifies why)
on('POST', '/api/users/:id/payout-reset', async ({ db, params, user: actor, ip }) => {
  const target = await db.prepare("SELECT * FROM users WHERE id = ? AND role = 'user'").bind(params.id).first();
  if (!target) return json({ error: 'User not found' }, 404);
  await db.prepare(`UPDATE user_security SET payout_key = '', payout_label = '' WHERE user_id = ?`).bind(params.id).run();
  await audit(db, actor.username, 'payout_account_reset', params.id, target.username, ip);
  return json({ ok: true });
}, { owner: true });

on('POST', '/api/users/:id/balance', async ({ db, params, body, user: actor, ip }) => {
  const target = await db.prepare("SELECT * FROM users WHERE id = ? AND role = 'user'").bind(params.id).first();
  if (!target) return json({ error: 'User not found' }, 404);
  const amt = toInt(body.delta, 100_000_000);
  if (!amt) return json({ error: 'Enter a non-zero amount (max 100,000,000)' }, 400);
  if (target.balance + amt < 0) return json({ error: `Resulting balance cannot be negative (current: ${target.balance})` }, 400);
  const newBalance = target.balance + amt;
  // relative update (not "= newBalance") so a concurrent bet is never overwritten
  const r = await db
    .prepare('UPDATE users SET balance = balance + ? WHERE id = ? AND balance + ? >= 0')
    .bind(amt, params.id, amt)
    .run();
  if (r.meta.changes !== 1) return json({ error: 'Balance changed — please try again' }, 409);
  const cur = await getBalance(db, params.id);
  await db
    .prepare(`INSERT INTO adjustments (id, user_id, username, delta, balance_after, note) VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(uid('A_'), params.id, target.username, amt, cur ? cur.balance : newBalance,
      clip(body.note, 200) || (amt > 0 ? 'Coins added by owner' : 'Coins deducted by owner'))
    .run();
  await audit(db, actor.username, 'balance_adjust', params.id, `${amt > 0 ? '+' : ''}${amt}`, ip);
  return json({ ok: true, balanceAfter: cur ? cur.balance : newBalance });
}, { owner: true });

// Suspend = BAN. A suspended player is signed out everywhere and cannot log in.
on('POST', '/api/users/:id/status', async ({ db, params, body, user: actor, ip }) => {
  const status = body.status === 'suspended' ? 'suspended' : 'active';
  const r = await db.prepare('UPDATE users SET status = ? WHERE id = ? AND role = ?').bind(status, params.id, 'user').run();
  if (r.meta.changes === 0) return json({ error: 'User not found' }, 404);
  if (status === 'suspended') await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(params.id).run();
  await audit(db, actor.username, status === 'suspended' ? 'user_banned' : 'user_unbanned', params.id, clip(body.reason, 200), ip);
  return json({ ok: true, status });
}, { owner: true });

/* ---- deposits ---- */

const SHOT_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

on('POST', '/api/deposits', async (ctx) => {
  const { db, user, body, ip } = ctx;
  const settings = await loadSettings(db);
  const bad = suspendedGate(user) || setupGate(user) || geoGate(settings, ctx) || breakGate(user);
  if (bad) return bad;
  const rl = await rateLimit(db, `dep:${user.id}`, 30, 3600);
  if (!rl.ok) return tooMany(rl);

  const amt = toInt(body.amount, 10_000_000);
  if (!amt || amt <= 0) return json({ error: 'Enter the amount you paid' }, 400);
  if (amt < settings.minDeposit) return json({ error: `Minimum deposit is Rs ${settings.minDeposit}` }, 400);

  const txnRef = clip(body.txnRef, 40);
  if (!txnRef) return json({ error: 'Enter the UTR / transaction reference from your payment app' }, 400);
  if (!/^[A-Za-z0-9_-]{6,40}$/.test(txnRef)) return json({ error: 'UTR looks invalid — use the letters/numbers shown in your payment app (6-40 characters)' }, 400);

  const payerAccount = clip(body.payerAccount, 60);
  if (payerAccount.length < 3) return json({ error: 'Enter the UPI ID / account you PAID FROM — it must be your own account' }, 400);

  const screenshot = String(body.screenshot || '');
  if (!screenshot) return json({ error: 'Attach the payment screenshot — the owner needs it to verify your payment' }, 400);
  if (screenshot.length > 1_500_000) return json({ error: 'Screenshot too large — please attach a smaller image' }, 400);
  if (!SHOT_RE.test(screenshot)) return json({ error: 'Screenshot must be a PNG, JPG or WebP image' }, 400);

  // the same UTR can never be used twice (recycled / fake proof)
  const dup = await db
    .prepare("SELECT id FROM deposits WHERE lower(txn_ref) = lower(?) AND status IN ('pending', 'approved') LIMIT 1")
    .bind(txnRef)
    .first();
  if (dup) return json({ error: 'This UTR has already been submitted. Each payment can be used only once.' }, 400);
  const pend = await db.prepare("SELECT COUNT(*) AS n FROM deposits WHERE user_id = ? AND status = 'pending'").bind(user.id).first();
  if (pend && pend.n >= 3) return json({ error: 'You already have 3 deposits waiting for approval. Please wait for the owner to process them.' }, 400);

  const id = uid('D_');
  await db.batch([
    db
      .prepare(
        `INSERT INTO deposits (id, user_id, username, name, amount, txn_ref, screenshot, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`
      )
      .bind(id, user.id, user.username, user.name, amt, txnRef, screenshot),
    db.prepare('INSERT INTO deposit_extra (deposit_id, payer_account) VALUES (?, ?)').bind(id, payerAccount),
  ]);
  const row = await db
    .prepare(`SELECT ${DEPOSIT_COLS} FROM deposits d LEFT JOIN deposit_extra e ON e.deposit_id = d.id WHERE d.id = ?`)
    .bind(id)
    .first();
  await audit(db, user.username, 'deposit_submitted', id, `Rs ${amt}`, ip);
  return json({ deposit: rowDeposit(row) });
}, { auth: true });

// Screenshot on demand: the owner can view any, a player only their own.
on('GET', '/api/deposits/:id/screenshot', async ({ db, user, params }) => {
  const row = await db.prepare('SELECT user_id, screenshot FROM deposits WHERE id = ?').bind(params.id).first();
  if (!row || (user.role !== 'owner' && row.user_id !== user.id)) return json({ error: 'Not found' }, 404);
  return json({ screenshot: row.screenshot || '' });
}, { auth: true });

async function depositStatusUpdate(db, id, status, extra) {
  const res = await db
    .prepare(
      `UPDATE deposits SET status = ?, processed_at = datetime('now')${extra.setClause ? ', ' + extra.setClause : ''} WHERE id = ? AND status = 'pending'`
    )
    .bind(status, ...(extra.binds || []), id)
    .run();
  return res.meta.changes === 1;
}

on('POST', '/api/deposits/:id/approve', async ({ db, params, body, user: actor, ip }) => {
  const dep = await db.prepare("SELECT * FROM deposits WHERE id = ? AND status = 'pending'").bind(params.id).first();
  if (!dep) return json({ error: 'Request not found or already processed' }, 400);
  const amt = toInt(body.coins, 10_000_000);
  if (!amt || amt <= 0) return json({ error: 'Enter how many coins to credit' }, 400);
  // atomic: credit only while the deposit is still pending, then flip its status
  const res = await db.batch([
    db
      .prepare(`UPDATE users SET balance = balance + ? WHERE id = ? AND (SELECT status FROM deposits WHERE id = ?) = 'pending'`)
      .bind(amt, dep.user_id, params.id),
    db
      .prepare(`UPDATE deposits SET status = 'approved', coins_added = ?, processed_at = datetime('now') WHERE id = ? AND status = 'pending'`)
      .bind(amt, params.id),
  ]);
  if (res[1].meta.changes !== 1) return json({ error: 'Request not found or already processed' }, 400);
  const bal = await getBalance(db, dep.user_id);
  await audit(db, actor.username, 'deposit_approved', params.id, `${dep.username} +${amt}`, ip);
  return json({ ok: true, newBalance: bal ? bal.balance : null });
}, { owner: true });

on('POST', '/api/deposits/:id/reject', async ({ db, params, body, user: actor, ip }) => {
  const done = await depositStatusUpdate(db, params.id, 'rejected', { setClause: 'note = ?', binds: [clip(body.note, 200)] });
  if (!done) return json({ error: 'Request not found or already processed' }, 400);
  await audit(db, actor.username, 'deposit_rejected', params.id, clip(body.note, 100), ip);
  return json({ ok: true });
}, { owner: true });

/* ---- withdrawals ---- */

const maskAcct = (k) => (k.length > 8 ? k.slice(0, 3) + '•••' + k.slice(-4) : '•••');

on('POST', '/api/withdrawals', async (ctx) => {
  const { db, user, body, ip } = ctx;
  const settings = await loadSettings(db);
  const bad = suspendedGate(user) || setupGate(user) || geoGate(settings, ctx);
  if (bad) return bad;
  const rl = await rateLimit(db, `wd:${user.id}`, 30, 3600);
  if (!rl.ok) return tooMany(rl);

  const amt = toInt(body.amount, 10_000_000);
  if (!amt || amt <= 0) return json({ error: 'Enter how many coins you want to withdraw' }, 400);
  if (amt < settings.minWithdraw) return json({ error: `Minimum withdrawal is ${settings.minWithdraw} coins` }, 400);
  if (amt > settings.maxWithdraw) return json({ error: `Maximum withdrawal is ${settings.maxWithdraw} coins` }, 400);

  const cur = await getBalance(db, user.id);
  if (!cur) return json({ error: 'Account not found' }, 404);
  if (cur.status !== 'active') return json({ error: 'Your account is suspended. Please contact the owner.' }, 403);
  if (amt > cur.balance) {
    return json(
      { error: `You don't have enough coins. Your balance is ${cur.balance} — please enter an appropriate amount.` },
      400
    );
  }

  // ONE withdrawal at a time: no new request while one is still waiting for approval
  const open = await db.prepare("SELECT id FROM withdrawals WHERE user_id = ? AND status = 'pending' LIMIT 1").bind(user.id).first();
  if (open) {
    return json({ error: 'You already have a withdrawal waiting for the owner. Wait until it is approved or rejected before requesting another.', code: 'PENDING_WITHDRAWAL' }, 400);
  }

  const accountName = clip(body.accountName, 60);
  const method = body.method === 'bank' ? 'bank' : 'upi';
  if (!accountName) return json({ error: 'Enter the account holder name' }, 400);
  const upiId = method === 'upi' ? clip(body.upiId, 60).toLowerCase() : '';
  const accountNumber = method === 'bank' ? clip(body.accountNumber, 20) : '';
  const ifsc = method === 'bank' ? clip(body.ifsc, 11).toUpperCase() : '';
  const bankName = method === 'bank' ? clip(body.bankName, 60) : '';
  if (method === 'upi' && !/^[a-z0-9._-]{2,40}@[a-z][a-z0-9.-]{1,30}$/.test(upiId)) return json({ error: 'Enter a valid UPI ID (like name@bank)' }, 400);
  if (method === 'bank') {
    if (!/^\d{6,18}$/.test(accountNumber)) return json({ error: 'Enter a valid bank account number (6-18 digits)' }, 400);
    if (!/^[A-Za-z]{4}0[A-Za-z0-9]{6}$/.test(ifsc)) return json({ error: 'Enter a valid IFSC code (e.g. HDFC0001234)' }, 400);
  }

  // withdrawal password (separate from the login password), with its own lock
  const sec = await getSec(db, user.id);
  if (!sec || !sec.withdraw_pass) return json({ error: 'Set your withdrawal password first.', code: 'SETUP_REQUIRED' }, 403);
  if (await wdLocked(db, user.id)) {
    return json({ error: 'Withdrawals are locked for 30 minutes after too many wrong withdrawal-password attempts.' }, 429);
  }
  const wdPass = String(body.withdrawPassword || '').slice(0, 100);
  if (!wdPass) return json({ error: 'Enter your withdrawal password' }, 400);
  if (!(await verifyPassword(wdPass, sec.withdraw_pass))) {
    const r = await db
      .prepare(
        `UPDATE user_security SET wd_fails = wd_fails + 1,
           wd_locked_until = CASE WHEN wd_fails + 1 >= 5 THEN datetime('now', '+30 minutes') ELSE wd_locked_until END
         WHERE user_id = ? RETURNING wd_fails`
      )
      .bind(user.id)
      .first();
    await audit(db, user.username, 'withdraw_password_wrong', user.id, `fails=${r ? r.wd_fails : '?'}`, ip);
    const left = r ? Math.max(0, 5 - r.wd_fails) : 0;
    return json({ error: left > 0 ? `Wrong withdrawal password. ${left} attempt(s) left before a 30-minute lock.` : 'Wrong withdrawal password. Withdrawals are now locked for 30 minutes.' }, 400);
  }

  // ONE payout account per player, and one player per payout account
  const payoutKey = method === 'upi' ? `upi:${upiId}` : `bank:${accountNumber}:${ifsc}`;
  const payoutLabel = method === 'upi' ? upiId : `A/C ${maskAcct(accountNumber)} (${ifsc})`;
  if (sec.payout_key && sec.payout_key !== payoutKey) {
    return json({ error: `Withdrawals must go to the SAME account every time (${sec.payout_label}). Contact the owner if you need to change it.`, code: 'PAYOUT_LOCKED' }, 400);
  }
  if (!sec.payout_key) {
    const clash = await db.prepare("SELECT user_id FROM user_security WHERE payout_key = ? AND user_id != ?").bind(payoutKey, user.id).first();
    if (clash) return json({ error: 'This payout account is already linked to another player. Account sharing is not allowed.', code: 'PAYOUT_SHARED' }, 400);
  }

  // atomic: hold coins ONLY IF the balance is enough AND no other request is pending,
  // then create the request in the same transaction
  const id = uid('W_');
  const res = await db.batch([
    db
      .prepare(
        `UPDATE users SET balance = balance - ?1 WHERE id = ?2 AND balance >= ?1 AND status = 'active'
           AND NOT EXISTS (SELECT 1 FROM withdrawals WHERE user_id = ?2 AND status = 'pending')`
      )
      .bind(amt, user.id),
    db
      .prepare(
        `INSERT INTO withdrawals (id, user_id, username, name, amount, method, account_name, upi_id, account_number, ifsc, bank_name, status)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending' WHERE changes() = 1`
      )
      .bind(id, user.id, user.username, user.name, amt, method, accountName, upiId, accountNumber, ifsc, bankName),
    db.prepare('UPDATE user_security SET wd_fails = 0 WHERE user_id = ?').bind(user.id),
  ]);
  if (res[0].meta.changes !== 1 || res[1].meta.changes !== 1) {
    const again = await db.prepare("SELECT id FROM withdrawals WHERE user_id = ? AND status = 'pending' LIMIT 1").bind(user.id).first();
    return json({ error: again ? 'You already have a withdrawal waiting for the owner.' : "You don't have enough coins — please enter an appropriate amount." }, 400);
  }
  if (!sec.payout_key) {
    try {
      await db.prepare('UPDATE user_security SET payout_key = ?, payout_label = ? WHERE user_id = ?').bind(payoutKey, payoutLabel, user.id).run();
    } catch { /* unique clash in a rare race: owner will see both requests */ }
  }
  await audit(db, user.username, 'withdraw_requested', id, `${amt} -> ${payoutLabel}`, ip);
  const row = await db.prepare('SELECT * FROM withdrawals WHERE id = ?').bind(id).first();
  return json({ withdrawal: rowWithdrawal(row) });
}, { auth: true });

on('POST', '/api/withdrawals/:id/approve', async ({ db, params, user: actor, ip }) => {
  const r = await db
    .prepare(`UPDATE withdrawals SET status = 'approved', processed_at = datetime('now') WHERE id = ? AND status = 'pending'`)
    .bind(params.id)
    .run();
  if (r.meta.changes === 0) return json({ error: 'Request not found or already processed' }, 400);
  await audit(db, actor.username, 'withdraw_approved', params.id, '', ip);
  return json({ ok: true });
}, { owner: true });

on('POST', '/api/withdrawals/:id/reject', async ({ db, params, body, user: actor, ip }) => {
  const wd = await db.prepare("SELECT * FROM withdrawals WHERE id = ? AND status = 'pending'").bind(params.id).first();
  if (!wd) return json({ error: 'Request not found or already processed' }, 400);
  // atomic: refund only while still pending, then mark rejected
  const res = await db.batch([
    db
      .prepare(`UPDATE users SET balance = balance + ? WHERE id = ? AND (SELECT status FROM withdrawals WHERE id = ?) = 'pending'`)
      .bind(wd.amount, wd.user_id, params.id),
    db
      .prepare(`UPDATE withdrawals SET status = 'rejected', processed_at = datetime('now'), note = ? WHERE id = ? AND status = 'pending'`)
      .bind(clip(body.note, 200), params.id),
  ]);
  if (res[1].meta.changes !== 1) return json({ error: 'Request not found or already processed' }, 400);
  await audit(db, actor.username, 'withdraw_rejected', params.id, clip(body.note, 100), ip);
  return json({ ok: true });
}, { owner: true });

/* ---- instant games (coin toss / dice) ---- */

// mult(rate) must match GAMES[...].mult in app/src/store/db.js
const INSTANT_GAMES = {
  toss: {
    name: 'Coin Toss',
    options: ['heads', 'tails'],
    labels: { heads: 'HEADS', tails: 'TAILS' },
    mult: (rate) => 1 + rate / 100,
  },
  dice: {
    name: 'Lucky Dice',
    options: ['1', '2', '3', '4', '5', '6'],
    labels: null,
    mult: (rate) => 6 * (rate / 100),
  },
};

on('POST', '/api/bets', async (ctx) => {
  const { db, user, body } = ctx;
  const settings = await loadSettings(db);
  const bad = suspendedGate(user) || setupGate(user) || geoGate(settings, ctx) || breakGate(user);
  if (bad) return bad;
  const rl = await rateLimit(db, `bet:${user.id}`, 120, 60);
  if (!rl.ok) return tooMany(rl);

  const gameId = String(body.game || '');
  const game = INSTANT_GAMES[gameId];
  if (!game) return json({ error: 'Unknown game' }, 400);
  const choice = String(body.choice || '');
  if (!game.options.includes(choice)) return json({ error: 'Pick a side first' }, 400);

  const amt = toInt(body.amount, 10_000_000);
  if (!amt || amt <= 0) return json({ error: 'Enter a valid bet amount' }, 400);
  if (amt < settings.minBet) return json({ error: `Minimum bet is ${settings.minBet} coins` }, 400);
  if (amt > settings.maxBet) return json({ error: `Maximum bet is ${settings.maxBet} coins` }, 400);

  const over = await lossLimitGate(db, user, amt);
  if (over) return over;

  const ok = await debit(db, user.id, amt); // stake deducted immediately
  if (!ok) return json({ error: `Not enough coins — deposit first to keep playing.` }, 400);

  const outcome = game.options[secureRandomInt(game.options.length)];
  const mult = game.mult(settings.payoutRate);
  const win = outcome === choice;
  const payout = win ? Math.round(amt * mult) : 0;

  // credit + bet record in ONE atomic batch so a failure can never lose a payout
  const id = uid('B_');
  const stmts = [];
  if (payout > 0) stmts.push(db.prepare('UPDATE users SET balance = balance + ? WHERE id = ?').bind(payout, user.id));
  stmts.push(
    db
      .prepare(
        `INSERT INTO bets (id, user_id, username, game, game_name, choice, choice_label, result, result_label, amount, payout, win, status, balance_after, settled_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT balance FROM users WHERE id = ?), datetime('now'))`
      )
      .bind(
        id, user.id, user.username, gameId, game.name, choice,
        game.labels ? game.labels[choice] : choice,
        outcome,
        game.labels ? game.labels[outcome] : outcome,
        amt, payout, win ? 1 : 0, win ? 'won' : 'lost', user.id
      )
  );
  await db.batch(stmts);
  const row = await db.prepare('SELECT * FROM bets WHERE id = ?').bind(id).first();
  return json({ bet: rowBet(row) });
}, { auth: true });

/* ---- real matches ---- */

// Betting closes by itself at toss time.
// Older matches stored a bare local time; those were typed on the owner's clock, so read them as IST.
const tossMs = (t) => {
  if (/T.*(Z|[+-]\d\d:\d\d)$/.test(t || '')) return Date.parse(t);
  return /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/.test(t || '') ? Date.parse(t + '+05:30') : NaN;
};
const tossPassed = (t) => tossMs(t) <= Date.now();

// Match bets are on which team wins the toss: 'a' = team_a, 'b' = team_b.
const teamKey = (name) => clip(name, 40).toLowerCase().replace(/\s+/g, ' ');
const teamName = (match, side) => (side === 'a' ? match.team_a : match.team_b);

// Team logos are stored once per team name and reused for every match.
const MAX_TEAM_LOGO_CHARS = 90_000;

on('GET', '/api/team-logos/:key', async ({ db, params }) => {
  const row = await db.prepare('SELECT logo, version FROM team_logos WHERE team = ?').bind(teamKey(params.key)).first();
  return json({ logo: row ? row.logo : '', version: row ? row.version : '' });
}, { auth: true });

on('PUT', '/api/team-logos', async ({ db, body, user: actor, ip }) => {
  const key = teamKey(body.team);
  const logo = String(body.logo || '');
  if (!key) return json({ error: 'Enter the team name first' }, 400);
  if (logo.length > MAX_TEAM_LOGO_CHARS) return json({ error: 'Logo is too large — please use a smaller image' }, 400);
  if (logo && !SHOT_RE.test(logo)) return json({ error: 'Logo must be a PNG, JPG or WebP image' }, 400);
  if (logo) {
    await db
      .prepare('INSERT INTO team_logos (team, logo, version) VALUES (?, ?, ?) ON CONFLICT(team) DO UPDATE SET logo = excluded.logo, version = excluded.version')
      .bind(key, logo, uid('T_'))
      .run();
  } else {
    await db.prepare('DELETE FROM team_logos WHERE team = ?').bind(key).run();
  }
  await audit(db, actor.username, logo ? 'team_logo_changed' : 'team_logo_removed', '', key, ip);
  return json({ ok: true });
}, { owner: true });

on('POST', '/api/matches', async ({ db, body, user: actor, ip }) => {
  const teamA = clip(body.teamA, 40);
  const teamB = clip(body.teamB, 40);
  if (!teamA || !teamB) return json({ error: 'Enter both team names' }, 400);
  if (teamKey(teamA) === teamKey(teamB)) return json({ error: 'The two teams must be different' }, 400);
  const tossTime = clip(body.tossTime, 60);
  if (tossPassed(tossTime)) return json({ error: 'The toss time must be in the future' }, 400);
  const note = clip(body.note, 200);
  const id = uid('M_');
  await db
    .prepare(`INSERT INTO matches (id, team_a, team_b, toss_time, note, status) VALUES (?, ?, ?, ?, ?, 'upcoming')`)
    .bind(id, teamA, teamB, tossTime, note)
    .run();
  await audit(db, actor.username, 'match_created', id, `${teamA} vs ${teamB}`, ip);
  const row = await db.prepare('SELECT * FROM matches WHERE id = ?').bind(id).first();
  return json({ match: rowMatch(row) });
}, { owner: true });

// Move the toss time, or close betting right now (close: true). Once betting has closed
// it cannot be reopened, because the real result may already be known.
on('POST', '/api/matches/:id/time', async ({ db, params, body, user: actor, ip }) => {
  const match = await db.prepare('SELECT * FROM matches WHERE id = ?').bind(params.id).first();
  if (!match || match.status !== 'upcoming') return json({ error: 'Match not found or already settled' }, 400);
  if (tossPassed(match.toss_time)) return json({ error: 'Betting has already closed for this match. Record the result or cancel it.' }, 400);
  const t = body.close === true ? new Date().toISOString() : clip(body.tossTime, 60);
  if (body.close !== true && (!/T.*(Z|[+-]\d\d:\d\d)$/.test(t) || !(Date.parse(t) > Date.now())))
    return json({ error: 'Choose a toss time in the future' }, 400);
  await db.prepare("UPDATE matches SET toss_time = ? WHERE id = ? AND status = 'upcoming'").bind(t, params.id).run();
  await audit(db, actor.username, body.close === true ? 'match_betting_closed' : 'match_time_changed', params.id, t, ip);
  return json({ ok: true });
}, { owner: true });

on('POST', '/api/matches/:id/bet', async (ctx) => {
  const { db, user, params, body } = ctx;
  const settings = await loadSettings(db);
  const bad = suspendedGate(user) || setupGate(user) || geoGate(settings, ctx) || breakGate(user);
  if (bad) return bad;
  const rl = await rateLimit(db, `bet:${user.id}`, 120, 60);
  if (!rl.ok) return tooMany(rl);

  const match = await db.prepare('SELECT * FROM matches WHERE id = ?').bind(params.id).first();
  if (!match) return json({ error: 'Match not found' }, 404);
  if (match.status !== 'upcoming' || tossPassed(match.toss_time)) return json({ error: 'This match is no longer open for bets' }, 400);

  const pick = String(body.pick || '');
  if (!['a', 'b'].includes(pick)) return json({ error: 'Pick a team. If you do not see the teams, refresh the page.' }, 400);
  const amt = toInt(body.amount, 10_000_000);
  if (!amt || amt <= 0) return json({ error: 'Enter a valid bet amount' }, 400);
  if (amt < settings.minBet) return json({ error: `Minimum bet is ${settings.minBet} coins` }, 400);
  if (amt > settings.maxBet) return json({ error: `Maximum bet is ${settings.maxBet} coins` }, 400);

  const over = await lossLimitGate(db, user, amt);
  if (over) return over;

  const ok = await debit(db, user.id, amt); // stake held immediately
  if (!ok) return json({ error: `Not enough coins — deposit first to keep playing.` }, 400);

  const id = uid('B_');
  const gameName = `Toss winner — ${match.team_a} vs ${match.team_b}`;
  await db
    .prepare(
      `INSERT INTO bets (id, user_id, username, game, game_name, match_id, choice, choice_label, amount, status, balance_after)
       VALUES (?, ?, ?, 'match', ?, ?, ?, ?, ?, 'pending', (SELECT balance FROM users WHERE id = ?))`
    )
    .bind(id, user.id, user.username, gameName, params.id, pick, teamName(match, pick), amt, user.id)
    .run();

  // the owner may have settled/cancelled the match between our check and the insert;
  // if so, refund this stake atomically (only if it is still pending)
  const still = await db.prepare('SELECT status, toss_time FROM matches WHERE id = ?').bind(params.id).first();
  if (!still || still.status !== 'upcoming' || tossPassed(still.toss_time)) {
    await db.batch([
      db
        .prepare(`UPDATE users SET balance = balance + ? WHERE id = ? AND (SELECT status FROM bets WHERE id = ?) = 'pending'`)
        .bind(amt, user.id, id),
      db
        .prepare(`UPDATE bets SET status = 'cancelled', result = 'cancelled', result_label = 'REFUNDED', settled_at = datetime('now') WHERE id = ? AND status = 'pending'`)
        .bind(id),
    ]);
    return json({ error: 'This match is no longer open for bets — your stake was refunded' }, 400);
  }
  const row = await db.prepare('SELECT * FROM bets WHERE id = ?').bind(id).first();
  return json({ bet: rowBet(row) });
}, { auth: true });

// give a stake back, only while the bet is still pending
const refundBet = (db, b) => [
  db
    .prepare(`UPDATE users SET balance = balance + ? WHERE id = ? AND (SELECT status FROM bets WHERE id = ?) = 'pending'`)
    .bind(b.amount, b.user_id, b.id),
  db
    .prepare(
      `UPDATE bets SET status = 'cancelled', result = 'cancelled', result_label = 'REFUNDED', settled_at = datetime('now'),
         balance_after = (SELECT balance FROM users WHERE id = ?)
       WHERE id = ? AND status = 'pending'`
    )
    .bind(b.user_id, b.id),
];

// Owner records which team won the REAL toss -> all pending bets on the match settle
// automatically at the platform payout rate (95% -> 1.95x total return).
on('POST', '/api/matches/:id/result', async ({ db, params, body, user: actor, ip }) => {
  const result = String(body.result || '');
  if (!['a', 'b'].includes(result)) return json({ error: 'Choose the team that won the toss' }, 400);

  // close the match first (guarded) so nobody can settle twice or add late bets
  const closed = await db
    .prepare(`UPDATE matches SET status = 'finished', result = ?, settled_at = datetime('now') WHERE id = ? AND status = 'upcoming'`)
    .bind(result, params.id)
    .run();
  if (closed.meta.changes !== 1) return json({ error: 'Match not found or already settled' }, 400);

  const match = await db.prepare('SELECT * FROM matches WHERE id = ?').bind(params.id).first();
  const settings = await loadSettings(db);
  const mult = 1 + settings.payoutRate / 100;
  const pend = await db.prepare("SELECT * FROM bets WHERE match_id = ? AND status = 'pending'").bind(params.id).all();
  const bets = pend.results || [];

  const stmts = [];
  let winners = 0;
  let refunded = 0;
  for (const b of bets) {
    // bets from before team betting were on heads/tails: a toss winner cannot decide them, so refund
    if (b.choice !== 'a' && b.choice !== 'b') {
      refunded++;
      stmts.push(...refundBet(db, b));
      continue;
    }
    const won = b.choice === result;
    const payout = won ? Math.round(b.amount * mult) : 0;
    if (won) {
      winners++;
      // credit only while this bet is still pending (idempotent), then settle it
      stmts.push(
        db
          .prepare(`UPDATE users SET balance = balance + ? WHERE id = ? AND (SELECT status FROM bets WHERE id = ?) = 'pending'`)
          .bind(payout, b.user_id, b.id)
      );
    }
    stmts.push(
      db
        .prepare(
          `UPDATE bets SET status = ?, win = ?, payout = ?, result = ?, result_label = ?, settled_at = datetime('now'),
             balance_after = (SELECT balance FROM users WHERE id = ?)
           WHERE id = ? AND status = 'pending'`
        )
        .bind(won ? 'won' : 'lost', won ? 1 : 0, payout, result, teamName(match, result), b.user_id, b.id)
    );
  }
  // D1 batches are transactional; chunk to stay well inside statement limits
  for (let i = 0; i < stmts.length; i += 90) await db.batch(stmts.slice(i, i + 90));
  await audit(db, actor.username, 'match_settled', params.id, `${teamName(match, result)} won the toss: ${bets.length - refunded} bet(s), ${winners} winner(s), ${refunded} refund(s)`, ip);
  return json({ ok: true, settled: bets.length - refunded, winners, refunded });
}, { owner: true });

// Cancel an upcoming match -> every pending stake is refunded automatically.
on('POST', '/api/matches/:id/cancel', async ({ db, params, user: actor, ip }) => {
  const closed = await db
    .prepare(`UPDATE matches SET status = 'cancelled', settled_at = datetime('now') WHERE id = ? AND status = 'upcoming'`)
    .bind(params.id)
    .run();
  if (closed.meta.changes !== 1) return json({ error: 'Match not found or already settled' }, 400);

  const pend = await db.prepare("SELECT * FROM bets WHERE match_id = ? AND status = 'pending'").bind(params.id).all();
  const bets = pend.results || [];
  const stmts = [];
  for (const b of bets) stmts.push(...refundBet(db, b));
  for (let i = 0; i < stmts.length; i += 90) await db.batch(stmts.slice(i, i + 90));
  await audit(db, actor.username, 'match_cancelled', params.id, `${bets.length} refund(s)`, ip);
  return json({ ok: true, refunded: bets.length });
}, { owner: true });

/* ---- owner settings ---- */

on('PUT', '/api/settings', async ({ db, body, user: actor, ip }) => {
  const patch = {};
  for (const k of SETTING_KEYS) {
    if (body[k] === undefined || body[k] === null) continue;
    let v = body[k];
    if (['minDeposit', 'minWithdraw', 'maxWithdraw', 'minBet', 'maxBet'].includes(k)) {
      v = String(Math.min(100_000_000, Math.max(1, toInt(v, 100_000_000) || 1)));
    } else if (k === 'payoutRate') {
      v = String(Math.min(100, Math.max(50, toInt(v, 1000) || 95)));
    } else if (k === 'blockedCountries' || k === 'allowedCountries') {
      v = parseCountries(v).join(',');
    } else if (k === 'showSiteName') {
      v = String(v) === '0' ? '0' : '1';
    } else {
      v = clip(v, { supportNote: 600, announcement: 240, supportContact: 120 }[k] || 80);
    }
    patch[k] = v;
  }
  const cur = await loadSettings(db);
  const merged = { ...cur, ...Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, /^\d+$/.test(v) && !k.endsWith('Countries') ? Number(v) : v])) };
  if (merged.minBet > merged.maxBet) return json({ error: 'Minimum bet cannot be higher than the maximum bet' }, 400);
  if (merged.minWithdraw > merged.maxWithdraw) return json({ error: 'Minimum withdrawal cannot be higher than the maximum withdrawal' }, 400);
  const stmts = Object.entries(patch).map(([k, v]) =>
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(k, v)
  );
  if (stmts.length) await db.batch(stmts);
  await audit(db, actor.username, 'settings_changed', '', Object.keys(patch).join(','), ip);
  return json({ ok: true, settings: await loadSettings(db) });
}, { owner: true });

// Owner uploads (or removes, with an empty string) the site logo.
// SVG is refused on purpose: it can carry scripts.
const MAX_LOGO_CHARS = 400_000;

on('PUT', '/api/logo', async ({ db, body, user: actor, ip }) => {
  const logo = String(body.logo || '');
  if (logo.length > MAX_LOGO_CHARS) return json({ error: 'Logo is too large — please use a smaller image' }, 400);
  if (logo && !SHOT_RE.test(logo)) return json({ error: 'Logo must be a PNG, JPG or WebP image' }, 400);
  const version = logo ? uid('L_') : '';
  const put = (k, v) =>
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(k, v);
  await db.batch([put('siteLogo', logo), put('logoVersion', version)]);
  await audit(db, actor.username, logo ? 'logo_changed' : 'logo_removed', '', '', ip);
  return json({ ok: true, logoVersion: version });
}, { owner: true });

/* ---- owner: dashboard figures ---- */

// Counted in the database, because the app itself only holds the newest few hundred rows.
// Days are Indian days (UTC+5:30). A bet belongs to the day it settled.
on('GET', '/api/stats', async ({ db }) => {
  const day = (col) => `date(${col}, '+330 minutes')`;
  const recent = (col) => `${day(col)} > date('now', '+330 minutes', '-7 days')`;
  const [today, bets, deps, wds, totals] = await db.batch([
    db.prepare("SELECT date('now', '+330 minutes') AS day"),
    db.prepare(`SELECT ${day('settled_at')} AS day, COUNT(*) AS bets, COUNT(DISTINCT user_id) AS players, SUM(amount) AS staked, SUM(payout) AS paid
                FROM bets WHERE status IN ('won', 'lost') AND ${recent('settled_at')} GROUP BY 1`),
    db.prepare(`SELECT ${day('processed_at')} AS day, SUM(coins_added) AS total FROM deposits WHERE status = 'approved' AND ${recent('processed_at')} GROUP BY 1`),
    db.prepare(`SELECT ${day('processed_at')} AS day, SUM(amount) AS total FROM withdrawals WHERE status = 'approved' AND ${recent('processed_at')} GROUP BY 1`),
    db.prepare(`SELECT
      (SELECT COALESCE(SUM(amount - payout), 0) FROM bets WHERE status IN ('won', 'lost')) AS profit,
      (SELECT COUNT(*) FROM bets WHERE status IN ('won', 'lost')) AS bets,
      (SELECT COALESCE(SUM(coins_added), 0) FROM deposits WHERE status = 'approved') AS deposits,
      (SELECT COALESCE(SUM(amount), 0) FROM withdrawals WHERE status = 'approved') AS withdrawals`),
  ]);
  const on = (res, d) => (res.results || []).find((r) => r.day === d) || {};
  const end = Date.parse(today.results[0].day);
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(end - (6 - i) * 86400000).toISOString().slice(0, 10);
    const b = on(bets, d);
    return {
      day: d, bets: b.bets || 0, players: b.players || 0, staked: b.staked || 0, profit: (b.staked || 0) - (b.paid || 0),
      deposits: on(deps, d).total || 0, withdrawals: on(wds, d).total || 0,
    };
  });
  return json({ days, totals: totals.results[0] });
}, { owner: true });

/* ============================ entrypoint ============================ */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(env, request.headers.get('Origin'));
    const baseHeaders = { ...cors, ...SECURITY_HEADERS };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: baseHeaders });
    }

    let out;
    try {
      const matched = matchRoute(request.method, url.pathname);
      if (!matched) {
        out = json({ error: 'Not found' }, 404);
      } else {
        const ctx = {
          request,
          db: env.DB,
          env,
          params: matched.params,
          url,
          body: {},
          ip: request.headers.get('CF-Connecting-IP') || 'unknown',
          // Cloudflare's own geo-lookup (cannot be spoofed by the browser); DEV_COUNTRY is only for local testing
          country: String(request.cf?.country || env.DEV_COUNTRY || '').toUpperCase(),
        };
        let tooBig = false;
        if (request.method === 'POST' || request.method === 'PUT') {
          const declared = Number(request.headers.get('Content-Length') || 0);
          if (declared > MAX_BODY_BYTES) {
            tooBig = true;
          } else {
            const text = await request.text();
            if (text.length > MAX_BODY_BYTES) tooBig = true;
            else {
              try {
                const parsed = text ? JSON.parse(text) : {};
                ctx.body = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
              } catch {
                ctx.body = {};
              }
            }
          }
        }
        if (tooBig) {
          out = json({ error: 'Request too large' }, 413);
        } else if (matched.route.auth) {
          const found = await getAuthUser(request, env.DB);
          if (!found) {
            out = json({ error: 'Session expired. Please login again.' }, 401);
          } else {
            ctx.user = found.user;
            ctx.tokenHash = found.tokenHash;
            if (matched.route.owner && found.user.role !== 'owner') {
              out = json({ error: 'Owner access required.' }, 403);
            } else {
              out = await matched.route.handler(ctx);
            }
          }
        } else {
          out = await matched.route.handler(ctx);
        }
      }
    } catch (e) {
      console.error('API error:', e);
      const msg = String(e?.message || '');
      // never leak internals to the browser
      out = msg.includes('no such table') || msg.includes('no such column')
        ? json({ error: 'The server database is out of date. The owner must run "npm run db:init" in the server folder and redeploy.' }, 500)
        : json({ error: 'Server error — please try again' }, 500);
    }

    return new Response(out.body, {
      status: out.status,
      headers: { ...baseHeaders, 'Content-Type': 'application/json; charset=utf-8' },
    });
  },
};
