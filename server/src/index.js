/* ============================================================
   TossKing API — Cloudflare Worker + D1
   ------------------------------------------------------------
   Auth: PBKDF2-hashed passwords + bearer session tokens.
   Money: coins (1 coin = Rs 1), guarded atomic balance updates.
   Bets: instant games settle server-side with crypto RNG;
         match bets settle when the owner records the real toss.
   ============================================================ */

const SESSION_DAYS = 30;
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
    createdAt: isoTS(r.created_at),
  };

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
  };
  try {
    const { results } = await db.prepare('SELECT key, value FROM settings').all();
    for (const row of results || []) {
      if (SETTING_KEYS.includes(row.key)) defaults[row.key] = row.value;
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
  let origin = '*';
  if (cfg !== '*') {
    const allowed = cfg.split(',').map((s) => s.trim()).filter(Boolean);
    if (requestOrigin && allowed.includes(requestOrigin)) origin = requestOrigin;
    else origin = allowed[0] || '*';
  }
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
  };
}

async function getAuthUser(request, db) {
  const h = request.headers.get('Authorization') || '';
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  if (!token) return null;
  const r = await db
    .prepare(
      `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > datetime('now')`
    )
    .bind(token)
    .first();
  return r || null;
}

/* ============================ route handlers ============================ */

/* ---- public ---- */

on('GET', '/api/health', async ({ db }) => {
  let dbOk = true;
  try { await db.prepare('SELECT 1').first(); } catch { dbOk = false; }
  return json({ ok: true, service: 'tossking-api', database: dbOk ? 'up' : 'unavailable', time: new Date().toISOString() });
});

on('GET', '/api/settings', async ({ db }) => json({ settings: await loadSettings(db) }));

// First-time owner creation. Protected by BOOTSTRAP_SECRET; only works while
// no owner account exists yet.
on('POST', '/api/bootstrap', async ({ db, env, body }) => {
  const secret = String(env.BOOTSTRAP_SECRET || '');
  if (!secret) return json({ error: 'Server not set up yet: the owner must run "wrangler secret put BOOTSTRAP_SECRET" first.' }, 400);
  if (String(body.secret || '') !== secret) return json({ error: 'Invalid setup secret.' }, 403);

  const ownerRow = await db.prepare("SELECT id FROM users WHERE role = 'owner' LIMIT 1").first();
  if (ownerRow) return json({ error: 'An owner account already exists on this database.' }, 400);

  const username = String(body.username || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!/^[a-z0-9_]{3,15}$/.test(username)) return json({ error: 'Owner ID must be 3-15 characters (letters, numbers, _).' }, 400);
  if (password.length < 8) return json({ error: 'Owner password must be at least 8 characters.' }, 400);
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
  return json({ ok: true, username });
});

on('POST', '/api/login', async ({ db, body }) => {
  const uname = String(body.username || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!uname || !password) return json({ error: 'Enter your User ID and password.' }, 400);

  // brute-force protection: 8 wrong passwords -> 10 minute lock for that User ID
  const att = await db.prepare(`SELECT fails, (locked_until IS NOT NULL AND locked_until > datetime('now')) AS locked FROM login_attempts WHERE username = ?`).bind(uname).first().catch(() => null);
  if (att && att.locked) return json({ error: 'Too many failed attempts. Try again in a few minutes.' }, 429);

  const user = await db.prepare('SELECT * FROM users WHERE username = ?').bind(uname).first();
  if (!user) return json({ error: 'Account not found. Check your User ID.' }, 401);
  if (!(await verifyPassword(password, user.password))) {
    await db
      .prepare(
        `INSERT INTO login_attempts (username, fails, locked_until) VALUES (?, 1, NULL)
         ON CONFLICT(username) DO UPDATE SET
           fails = CASE WHEN fails >= 7 THEN 0 ELSE fails + 1 END,
           locked_until = CASE WHEN fails >= 7 THEN datetime('now', '+10 minutes') ELSE locked_until END`
      )
      .bind(uname)
      .run()
      .catch(() => {});
    return json({ error: 'Incorrect password. Try again.' }, 401);
  }
  await db.prepare('DELETE FROM login_attempts WHERE username = ?').bind(uname).run().catch(() => {});
  await db.prepare(`DELETE FROM sessions WHERE expires_at < datetime('now')`).run().catch(() => {});
  if (user.status !== 'active') return json({ error: 'Your account is suspended. Please contact the owner.' }, 403);

  const token = uid('S_') + uid('S_');
  await db
    .prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, datetime('now', '+${SESSION_DAYS} days'))`)
    .bind(token, user.id)
    .run();
  return json({ token, user: safeUser(user) });
});

on('POST', '/api/logout', async ({ request, db }) => {
  const h = request.headers.get('Authorization') || '';
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  if (token) await db.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run();
  return json({ ok: true });
}, { auth: true });

/* ---- session-scoped state ---- */

// Single fetch that refreshes the whole client snapshot, scoped by role.
on('GET', '/api/state', async ({ db, user }) => {
  const settings = await loadSettings(db);
  const out = { me: safeUser(user), settings, users: [], bets: [], deposits: [], withdrawals: [], matches: [], adjustments: [] };

  const matches = await db.prepare('SELECT * FROM matches ORDER BY created_at DESC').all();
  out.matches = (matches.results || []).map(rowMatch);

  if (user.role === 'owner') {
    const users = await db.prepare("SELECT * FROM users WHERE role = 'user' ORDER BY created_at ASC").all();
    out.users = (users.results || []).map(safeUser);
    const bets = await db.prepare('SELECT * FROM bets ORDER BY created_at DESC LIMIT 500').all();
    out.bets = (bets.results || []).map(rowBet);
    const deps = await db.prepare("SELECT id, user_id, username, name, amount, txn_ref, status, coins_added, note, created_at, processed_at, (screenshot != '') AS has_shot FROM deposits ORDER BY created_at DESC LIMIT 300").all();
    out.deposits = (deps.results || []).map(rowDeposit);
    const wds = await db.prepare('SELECT * FROM withdrawals ORDER BY created_at DESC LIMIT 300').all();
    out.withdrawals = (wds.results || []).map(rowWithdrawal);
    const adjs = await db.prepare('SELECT * FROM adjustments ORDER BY created_at DESC LIMIT 50').all();
    out.adjustments = (adjs.results || []).map(rowAdjustment);
  } else {
    const me = safeUser(user);
    out.users = [me];
    const bets = await db.prepare('SELECT * FROM bets WHERE user_id = ? ORDER BY created_at DESC LIMIT 300').bind(user.id).all();
    out.bets = (bets.results || []).map(rowBet);
    const deps = await db.prepare("SELECT id, user_id, username, name, amount, txn_ref, status, coins_added, note, created_at, processed_at, (screenshot != '') AS has_shot FROM deposits WHERE user_id = ? ORDER BY created_at DESC LIMIT 100").bind(user.id).all();
    out.deposits = (deps.results || []).map(rowDeposit);
    const wds = await db.prepare('SELECT * FROM withdrawals WHERE user_id = ? ORDER BY created_at DESC LIMIT 100').bind(user.id).all();
    out.withdrawals = (wds.results || []).map(rowWithdrawal);
    const adjs = await db.prepare('SELECT * FROM adjustments WHERE user_id = ? ORDER BY created_at DESC LIMIT 30').bind(user.id).all();
    out.adjustments = (adjs.results || []).map(rowAdjustment);
  }
  return json(out);
}, { auth: true });

on('POST', '/api/me/password', async ({ db, user, body }) => {
  const current = String(body.current || '');
  const next = String(body.next || '');
  if (!(await verifyPassword(current, user.password))) return json({ error: 'Current password is incorrect' }, 400);
  if (next.length < 6) return json({ error: 'New password must be at least 6 characters' }, 400);
  if (next === current) return json({ error: 'New password must be different from the current one' }, 400);
  await db
    .prepare('UPDATE users SET password = ?, must_change_pass = 0 WHERE id = ?')
    .bind(await makePasswordRecord(next), user.id)
    .run();
  return json({ ok: true });
}, { auth: true });

/* ---- owner: users ---- */

on('POST', '/api/users', async ({ db, body }) => {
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

  const tempPassword = randPass(6);
  const id = uid('U_');
  const balance = Math.max(0, Math.floor(Number(body.initialCoins) || 0));
  const name = String(body.name || uname).trim();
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
  const row = await db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
  return json({ user: safeUser(row), tempPassword });
}, { owner: true });

on('POST', '/api/users/:id/password-reset', async ({ db, params }) => {
  const target = await db.prepare('SELECT * FROM users WHERE id = ?').bind(params.id).first();
  if (!target) return json({ error: 'User not found' }, 404);
  const tempPassword = randPass(6);
  await db
    .prepare('UPDATE users SET password = ?, must_change_pass = 1 WHERE id = ?')
    .bind(await makePasswordRecord(tempPassword), params.id)
    .run();
  return json({ tempPassword });
}, { owner: true });

on('POST', '/api/users/:id/balance', async ({ db, params, body }) => {
  const target = await db.prepare('SELECT * FROM users WHERE id = ?').bind(params.id).first();
  if (!target) return json({ error: 'User not found' }, 404);
  const amt = Math.floor(Number(body.delta) || 0);
  if (!amt) return json({ error: 'Enter a non-zero amount' }, 400);
  if (target.balance + amt < 0) return json({ error: `Resulting balance cannot be negative (current: ${target.balance})` }, 400);
  const newBalance = target.balance + amt;
  await db.prepare('UPDATE users SET balance = ? WHERE id = ?').bind(newBalance, params.id).run();
  await db
    .prepare(`INSERT INTO adjustments (id, user_id, username, delta, balance_after, note) VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(uid('A_'), params.id, target.username, amt, newBalance,
      String(body.note || '').trim() || (amt > 0 ? 'Coins added by owner' : 'Coins deducted by owner'))
    .run();
  return json({ ok: true, balanceAfter: newBalance });
}, { owner: true });

on('POST', '/api/users/:id/status', async ({ db, params, body }) => {
  const status = body.status === 'suspended' ? 'suspended' : 'active';
  const r = await db.prepare('UPDATE users SET status = ? WHERE id = ? AND role = ?').bind(status, params.id, 'user').run();
  if (r.meta.changes === 0) return json({ error: 'User not found' }, 404);
  return json({ ok: true, status });
}, { owner: true });

/* ---- deposits ---- */

on('POST', '/api/deposits', async ({ db, user, body }) => {
  const settings = await loadSettings(db);
  if (user.status !== 'active') return json({ error: 'Your account is suspended. Please contact the owner.' }, 403);

  const amt = Math.floor(Number(body.amount));
  if (!amt || amt <= 0) return json({ error: 'Enter the amount you paid' }, 400);
  if (amt < settings.minDeposit) return json({ error: `Minimum deposit is Rs ${settings.minDeposit}` }, 400);
  const txnRef = String(body.txnRef || '').trim();
  if (!txnRef) return json({ error: 'Enter the UTR / transaction reference from your payment app' }, 400);
  const screenshot = String(body.screenshot || '');
  if (!screenshot) return json({ error: 'Attach the payment screenshot — the owner needs it to verify your payment' }, 400);
  if (screenshot.length > 1500000) return json({ error: 'Screenshot too large — please attach a smaller image' }, 400);

  const id = uid('D_');
  await db
    .prepare(
      `INSERT INTO deposits (id, user_id, username, name, amount, txn_ref, screenshot, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`
    )
    .bind(id, user.id, user.username, user.name, amt, txnRef, screenshot)
    .run();
  const row = await db.prepare('SELECT * FROM deposits WHERE id = ?').bind(id).first();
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

on('POST', '/api/deposits/:id/approve', async ({ db, params, body }) => {
  const dep = await db.prepare("SELECT * FROM deposits WHERE id = ? AND status = 'pending'").bind(params.id).first();
  if (!dep) return json({ error: 'Request not found or already processed' }, 400);
  const amt = Math.floor(Number(body.coins));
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
  return json({ ok: true, newBalance: bal ? bal.balance : null });
}, { owner: true });

on('POST', '/api/deposits/:id/reject', async ({ db, params, body }) => {
  const done = await depositStatusUpdate(db, params.id, 'rejected', { setClause: 'note = ?', binds: [String(body.note || '').trim()] });
  if (!done) return json({ error: 'Request not found or already processed' }, 400);
  return json({ ok: true });
}, { owner: true });

/* ---- withdrawals ---- */

on('POST', '/api/withdrawals', async ({ db, user, body }) => {
  const settings = await loadSettings(db);
  if (user.status !== 'active') return json({ error: 'Your account is suspended. Please contact the owner.' }, 403);

  const amt = Math.floor(Number(body.amount));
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

  const accountName = String(body.accountName || '').trim();
  const method = body.method === 'bank' ? 'bank' : 'upi';
  if (!accountName) return json({ error: 'Enter the account holder name' }, 400);
  const upiId = method === 'upi' ? String(body.upiId || '').trim() : '';
  const accountNumber = method === 'bank' ? String(body.accountNumber || '').trim() : '';
  const ifsc = method === 'bank' ? String(body.ifsc || '').trim().toUpperCase() : '';
  const bankName = method === 'bank' ? String(body.bankName || '').trim() : '';
  if (method === 'upi' && !upiId) return json({ error: 'Enter your UPI ID' }, 400);
  if (method === 'bank') {
    if (!/^\d{6,18}$/.test(accountNumber)) return json({ error: 'Enter a valid bank account number (6-18 digits)' }, 400);
    if (!/^[A-Za-z]{4}0[A-Za-z0-9]{6}$/.test(ifsc)) return json({ error: 'Enter a valid IFSC code (e.g. HDFC0001234)' }, 400);
  }

  // coins are held (deducted) immediately, refunded if the owner rejects
  const ok = await debit(db, user.id, amt);
  if (!ok) return json({ error: `You don't have enough coins — please enter an appropriate amount.` }, 400);

  const id = uid('W_');
  await db
    .prepare(
      `INSERT INTO withdrawals (id, user_id, username, name, amount, method, account_name, upi_id, account_number, ifsc, bank_name, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`
    )
    .bind(id, user.id, user.username, user.name, amt, method, accountName, upiId, accountNumber, ifsc, bankName)
    .run();
  const row = await db.prepare('SELECT * FROM withdrawals WHERE id = ?').bind(id).first();
  return json({ withdrawal: rowWithdrawal(row) });
}, { auth: true });

on('POST', '/api/withdrawals/:id/approve', async ({ db, params }) => {
  const r = await db
    .prepare(`UPDATE withdrawals SET status = 'approved', processed_at = datetime('now') WHERE id = ? AND status = 'pending'`)
    .bind(params.id)
    .run();
  if (r.meta.changes === 0) return json({ error: 'Request not found or already processed' }, 400);
  return json({ ok: true });
}, { owner: true });

on('POST', '/api/withdrawals/:id/reject', async ({ db, params, body }) => {
  const wd = await db.prepare("SELECT * FROM withdrawals WHERE id = ? AND status = 'pending'").bind(params.id).first();
  if (!wd) return json({ error: 'Request not found or already processed' }, 400);
  // atomic: refund only while still pending, then mark rejected
  const res = await db.batch([
    db
      .prepare(`UPDATE users SET balance = balance + ? WHERE id = ? AND (SELECT status FROM withdrawals WHERE id = ?) = 'pending'`)
      .bind(wd.amount, wd.user_id, params.id),
    db
      .prepare(`UPDATE withdrawals SET status = 'rejected', processed_at = datetime('now'), note = ? WHERE id = ? AND status = 'pending'`)
      .bind(String(body.note || '').trim(), params.id),
  ]);
  if (res[1].meta.changes !== 1) return json({ error: 'Request not found or already processed' }, 400);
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

on('POST', '/api/bets', async ({ db, user, body }) => {
  const settings = await loadSettings(db);
  if (user.status !== 'active') return json({ error: 'Your account is suspended. Please contact the owner.' }, 403);

  const gameId = String(body.game || '');
  const game = INSTANT_GAMES[gameId];
  if (!game) return json({ error: 'Unknown game' }, 400);
  const choice = String(body.choice || '');
  if (!game.options.includes(choice)) return json({ error: 'Pick a side first' }, 400);

  const amt = Math.floor(Number(body.amount));
  if (!amt || amt <= 0) return json({ error: 'Enter a valid bet amount' }, 400);
  if (amt < settings.minBet) return json({ error: `Minimum bet is ${settings.minBet} coins` }, 400);
  if (amt > settings.maxBet) return json({ error: `Maximum bet is ${settings.maxBet} coins` }, 400);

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

on('POST', '/api/matches', async ({ db, body }) => {
  const teamA = String(body.teamA || '').trim();
  const teamB = String(body.teamB || '').trim();
  if (!teamA || !teamB) return json({ error: 'Enter both team names' }, 400);
  const tossTime = String(body.tossTime || '').trim();
  const note = String(body.note || '').trim();
  const id = uid('M_');
  await db
    .prepare(`INSERT INTO matches (id, team_a, team_b, toss_time, note, status) VALUES (?, ?, ?, ?, ?, 'upcoming')`)
    .bind(id, teamA, teamB, tossTime, note)
    .run();
  const row = await db.prepare('SELECT * FROM matches WHERE id = ?').bind(id).first();
  return json({ match: rowMatch(row) });
}, { owner: true });

on('POST', '/api/matches/:id/bet', async ({ db, user, params, body }) => {
  const settings = await loadSettings(db);
  if (user.status !== 'active') return json({ error: 'Your account is suspended. Please contact the owner.' }, 403);

  const match = await db.prepare('SELECT * FROM matches WHERE id = ?').bind(params.id).first();
  if (!match) return json({ error: 'Match not found' }, 404);
  if (match.status !== 'upcoming') return json({ error: 'This match is no longer open for bets' }, 400);

  const pick = String(body.pick || '');
  if (!['heads', 'tails'].includes(pick)) return json({ error: 'Pick Heads or Tails' }, 400);
  const amt = Math.floor(Number(body.amount));
  if (!amt || amt <= 0) return json({ error: 'Enter a valid bet amount' }, 400);
  if (amt < settings.minBet) return json({ error: `Minimum bet is ${settings.minBet} coins` }, 400);
  if (amt > settings.maxBet) return json({ error: `Maximum bet is ${settings.maxBet} coins` }, 400);

  const ok = await debit(db, user.id, amt); // stake held immediately
  if (!ok) return json({ error: `Not enough coins — deposit first to keep playing.` }, 400);

  const id = uid('B_');
  const gameName = `Match Toss — ${match.team_a} vs ${match.team_b}`;
  await db
    .prepare(
      `INSERT INTO bets (id, user_id, username, game, game_name, match_id, choice, choice_label, amount, status, balance_after)
       VALUES (?, ?, ?, 'match', ?, ?, ?, ?, ?, 'pending', (SELECT balance FROM users WHERE id = ?))`
    )
    .bind(id, user.id, user.username, gameName, params.id, pick, pick.toUpperCase(), amt, user.id)
    .run();

  // the owner may have settled/cancelled the match between our check and the insert;
  // if so, refund this stake atomically (only if it is still pending)
  const still = await db.prepare('SELECT status FROM matches WHERE id = ?').bind(params.id).first();
  if (!still || still.status !== 'upcoming') {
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

// Owner records the REAL toss result -> all pending bets on the match settle
// automatically at the platform payout rate (95% -> 1.95x total return).
on('POST', '/api/matches/:id/result', async ({ db, params, body }) => {
  const result = String(body.result || '');
  if (!['heads', 'tails'].includes(result)) return json({ error: 'Result must be heads or tails' }, 400);

  // close the match first (guarded) so nobody can settle twice or add late bets
  const closed = await db
    .prepare(`UPDATE matches SET status = 'finished', result = ?, settled_at = datetime('now') WHERE id = ? AND status = 'upcoming'`)
    .bind(result, params.id)
    .run();
  if (closed.meta.changes !== 1) return json({ error: 'Match not found or already settled' }, 400);

  const settings = await loadSettings(db);
  const mult = 1 + settings.payoutRate / 100;
  const pend = await db.prepare("SELECT * FROM bets WHERE match_id = ? AND status = 'pending'").bind(params.id).all();
  const bets = pend.results || [];

  const stmts = [];
  let winners = 0;
  for (const b of bets) {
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
        .bind(won ? 'won' : 'lost', won ? 1 : 0, payout, result, result.toUpperCase(), b.user_id, b.id)
    );
  }
  // D1 batches are transactional; chunk to stay well inside statement limits
  for (let i = 0; i < stmts.length; i += 90) await db.batch(stmts.slice(i, i + 90));
  return json({ ok: true, settled: bets.length, winners });
}, { owner: true });

// Cancel an upcoming match -> every pending stake is refunded automatically.
on('POST', '/api/matches/:id/cancel', async ({ db, params }) => {
  const closed = await db
    .prepare(`UPDATE matches SET status = 'cancelled', settled_at = datetime('now') WHERE id = ? AND status = 'upcoming'`)
    .bind(params.id)
    .run();
  if (closed.meta.changes !== 1) return json({ error: 'Match not found or already settled' }, 400);

  const pend = await db.prepare("SELECT * FROM bets WHERE match_id = ? AND status = 'pending'").bind(params.id).all();
  const bets = pend.results || [];
  const stmts = [];
  for (const b of bets) {
    stmts.push(
      db
        .prepare(`UPDATE users SET balance = balance + ? WHERE id = ? AND (SELECT status FROM bets WHERE id = ?) = 'pending'`)
        .bind(b.amount, b.user_id, b.id)
    );
    stmts.push(
      db
        .prepare(
          `UPDATE bets SET status = 'cancelled', result = 'cancelled', result_label = 'REFUNDED', settled_at = datetime('now'),
             balance_after = (SELECT balance FROM users WHERE id = ?)
           WHERE id = ? AND status = 'pending'`
        )
        .bind(b.user_id, b.id)
    );
  }
  for (let i = 0; i < stmts.length; i += 90) await db.batch(stmts.slice(i, i + 90));
  return json({ ok: true, refunded: bets.length });
}, { owner: true });

/* ---- owner settings ---- */

on('PUT', '/api/settings', async ({ db, body }) => {
  const patch = {};
  for (const k of SETTING_KEYS) {
    if (body[k] === undefined || body[k] === null) continue;
    let v = body[k];
    if (['minDeposit', 'minWithdraw', 'maxWithdraw', 'minBet', 'maxBet'].includes(k)) {
      v = String(Math.max(1, Math.floor(Number(v) || 1)));
    } else if (k === 'payoutRate') {
      v = String(Math.min(100, Math.max(50, Math.floor(Number(v) || 95))));
    } else {
      v = String(v).trim();
    }
    patch[k] = v;
  }
  for (const [k, v] of Object.entries(patch)) {
    await db
      .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .bind(k, v)
      .run();
  }
  return json({ ok: true, settings: await loadSettings(db) });
}, { owner: true });

/* ============================ entrypoint ============================ */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(env, request.headers.get('Origin'));

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    let out;
    try {
      const matched = matchRoute(request.method, url.pathname);
      if (!matched) {
        out = json({ error: 'Not found' }, 404);
      } else {
        const ctx = { db: env.DB, env, params: matched.params, url, body: {} };
        if (request.method === 'POST' || request.method === 'PUT') {
          try { ctx.body = await request.json(); } catch { ctx.body = {}; }
        }
        if (matched.route.auth) {
          const user = await getAuthUser(request, env.DB);
          if (!user) {
            out = json({ error: 'Session expired. Please login again.' }, 401);
          } else {
            ctx.user = user;
            if (matched.route.owner && user.role !== 'owner') {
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
      out = json({ error: e?.message ? String(e.message) : 'Server error — please try again' }, 500);
    }

    return new Response(out.body, {
      status: out.status,
      headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' },
    });
  },
};
