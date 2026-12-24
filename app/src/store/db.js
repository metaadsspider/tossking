import { useSyncExternalStore } from 'react';

/* ============================================================
   TossKing data layer — dual mode
   ------------------------------------------------------------
   MODE 'local' (default): everything lives in this browser's
     localStorage. Zero setup, used for demo/preview.
   MODE 'cloud' (when VITE_API_URL is set): this module becomes a
     thin client over the Cloudflare Worker + D1 backend. It keeps
     a live snapshot (`db`) that useDB() reads, refreshed after
     every action and by polling, so pages work identically in
     both modes.
   ============================================================ */

export const MODE = import.meta.env.VITE_API_URL ? 'cloud' : 'local';
const API_BASE = MODE === 'cloud' ? String(import.meta.env.VITE_API_URL).replace(/\/+$/, '') : '';
const TOKEN_KEY = 'tossking_token_v1';
const DB_KEY = 'tossking_db_v1';
const SESSION_KEY = 'tossking_session_v1';

/* ---------------- helpers ---------------- */

export const uid = (prefix) =>
  prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function randStr(n) {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const a = new Uint32Array(n);
  window.crypto.getRandomValues(a);
  return Array.from(a, (x) => chars[x % chars.length]).join('');
}

export const nowISO = () => new Date().toISOString();

export function fmtCoins(n) {
  const v = Math.round(Number(n) || 0);
  return v.toLocaleString('en-IN');
}

export function fmtDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

/* ---------------- account-setup rules (shared with the server) ---------------- */

// bump when the platform rules change: everyone must accept them again
export const RULES_VERSION = 1;

const COMMON_PASSWORDS = new Set([
  'password', 'password1', 'password123', '12345678', '123456789', '1234567890', 'qwerty123', 'qwertyuiop',
  'iloveyou', 'admin123', 'letmein1', 'welcome1', 'abc12345', 'abcd1234', '11111111', '00000000', 'test1234',
  'tossking', 'tossking1', 'tossking123', 'owner123', 'owner@123', 'demo1234', 'player123',
]);

// login password: 8+ chars, a letter AND a number, not common, not containing the User ID
export function passwordProblem(pw, username) {
  pw = String(pw || '');
  if (pw.length < 8) return 'Password must be at least 8 characters';
  if (pw.length > 100) return 'Password is too long (max 100 characters)';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Password must contain at least one letter and one number';
  if (COMMON_PASSWORDS.has(pw.toLowerCase())) return 'That password is too common — choose a harder one';
  if (username && String(username).length >= 4 && pw.toLowerCase().includes(String(username).toLowerCase()))
    return 'Password must not contain your User ID';
  return '';
}

// withdrawal password: 6-32 chars (digits allowed), not trivially guessable
export function withdrawPassProblem(pw) {
  pw = String(pw || '');
  if (pw.length < 6) return 'Withdrawal password must be at least 6 characters';
  if (pw.length > 32) return 'Withdrawal password is too long (max 32 characters)';
  if (/^(.)\1+$/.test(pw) || ['123456', '1234567', '12345678', '654321', '000000', '111111'].includes(pw))
    return 'Withdrawal password is too easy to guess';
  return '';
}

// a player must (1) replace the temp password, (2) set a withdrawal password, (3) accept the rules
export function needsSetup(u) {
  return !!u && u.role === 'user' && (!!u.mustChangePass || !u.hasWithdrawPass || !u.rulesAccepted);
}

function secureRandomInt(n) {
  const a = new Uint32Array(1);
  window.crypto.getRandomValues(a);
  return a[0] % n;
}

/* ---------------- games ---------------- */

export const GAMES = {
  toss: {
    id: 'toss',
    name: 'Coin Toss',
    tagline: 'Heads or Tails',
    options: [
      { id: 'heads', label: 'HEADS' },
      { id: 'tails', label: 'TAILS' },
    ],
    mult: (rate) => 1 + rate / 100,
    winChance: '50%',
  },
  dice: {
    id: 'dice',
    name: 'Lucky Dice',
    tagline: 'Pick a number 1-6',
    options: [1, 2, 3, 4, 5, 6].map((n) => ({ id: String(n), label: String(n) })),
    mult: (rate) => 6 * (rate / 100),
    winChance: '1 in 6',
  },
};

export function getMultiplier(gameId, payoutRate) {
  const g = GAMES[gameId];
  return g ? g.mult(payoutRate) : 0;
}

/* ================= CLOUD plumbing ================= */

let token = '';
try { token = localStorage.getItem(TOKEN_KEY) || ''; } catch { token = ''; }

export function setToken(t) {
  token = t || '';
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* private mode */ }
}

class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function callAPI(method, path, body) {
  const res = await fetch(API_BASE + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = {};
  try { data = await res.json(); } catch { /* non-json */ }
  if (!res.ok) throw new ApiError(data.error || 'Something went wrong — please try again', res.status, data.code);
  return data;
}

// Run a cloud action; on success refresh the snapshot, on failure return {error}
async function act(method, path, body) {
  try {
    const r = await callAPI(method, path, body);
    await refresh();
    return r;
  } catch (e) {
    // server says setup is unfinished (or rules changed): re-sync so the app redirects to /welcome
    if (e.code === 'SETUP_REQUIRED') await refresh();
    return { error: e.message || 'Network error — check your connection and try again' };
  }
}

function defaultSettings() {
  return {
    siteName: 'TossKing',
    upiId: 'tossking@ybl',
    upiName: 'TossKing Games',
    upiNumber: '98765 43210',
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
    siteLogo: '',
    logoVersion: '',
  };
}

// signed-out state: keep the branding, drop everything private (payment details included)
function signedOut(prev) {
  const { siteName, tagline, supportContact, showSiteName, siteLogo, logoVersion, payoutRate } = prev.settings;
  const empty = cloudEmpty();
  Object.assign(empty.settings, { siteName, tagline, supportContact, showSiteName, siteLogo, logoVersion, payoutRate });
  return empty;
}

function cloudEmpty() {
  return {
    seededAt: null,
    users: [],
    deposits: [],
    withdrawals: [],
    bets: [],
    adjustments: [],
    matches: [],
    settings: defaultSettings(),
    me: null,
  };
}

/* ================= store core ================= */

let db;
if (MODE === 'local') {
  db = loadDB();
} else {
  db = cloudEmpty();
}

const listeners = new Set();

function loadDB() {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.users) && parsed.users.length) {
        if (!Array.isArray(parsed.matches)) parsed.matches = [];
        parsed.settings = { ...defaultSettings(), ...(parsed.settings || {}) };
        return parsed;
      }
    }
  } catch (e) {
    console.warn('DB load failed, reseeding', e);
  }
  const fresh = seedDB();
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(fresh));
  } catch (e) {
    console.error('DB persist failed', e);
  }
  return fresh;
}

function persist(next) {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(next));
  } catch (e) {
    console.error('DB persist failed', e);
  }
}

export function subscribe(l) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function getSnapshot() {
  return db;
}

export function useDB() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

function notify() {
  listeners.forEach((l) => l());
}

function mutate(fn) {
  const next = JSON.parse(JSON.stringify(db));
  fn(next);
  db = next;
  if (MODE === 'local') persist(db);
  notify();
}

/* The logo image is fetched only when its version changes, and kept in localStorage
   so it shows on the first paint next time. */
const LOGO_KEY = 'tossking_logo_v1';
let logoCache = { version: '', data: '' };
if (MODE === 'cloud') {
  try { logoCache = JSON.parse(localStorage.getItem(LOGO_KEY)) || logoCache; } catch { /* no cache */ }
}

async function syncLogo() {
  const want = db.settings.logoVersion || '';
  if (want && logoCache.version !== want) {
    try {
      const r = await callAPI('GET', '/api/logo');
      logoCache = { version: r.logoVersion, data: r.logo };
      try { localStorage.setItem(LOGO_KEY, JSON.stringify(logoCache)); } catch { /* storage full */ }
    } catch {
      return; // keep the current logo; the next poll retries
    }
  }
  const siteLogo = want ? logoCache.data : '';
  if (db.settings.siteLogo !== siteLogo) {
    db = { ...db, settings: { ...db.settings, siteLogo } };
    notify();
  }
}

const teamLogoCache = {}; // key -> { version, logo }

async function syncTeamLogos(versions) {
  await Promise.all(
    Object.entries(versions).map(async ([key, version]) => {
      if (teamLogoCache[key]?.version === version) return;
      try {
        teamLogoCache[key] = await callAPI('GET', `/api/team-logos/${encodeURIComponent(key)}`);
      } catch { /* the next poll retries */ }
    })
  );
  const next = {};
  for (const key of Object.keys(versions)) if (teamLogoCache[key]?.logo) next[key] = teamLogoCache[key].logo;
  const cur = db.teamLogos || {};
  const keys = Object.keys(next);
  if (keys.length !== Object.keys(cur).length || keys.some((k) => cur[k] !== next[k])) {
    db = { ...db, teamLogos: next };
    notify();
  }
}

function applyState(state) {
  db = {
    seededAt: null,
    users: state.users || [],
    deposits: state.deposits || [],
    withdrawals: state.withdrawals || [],
    bets: state.bets || [],
    adjustments: state.adjustments || [],
    matches: state.matches || [],
    settings: { ...defaultSettings(), siteLogo: db.settings.siteLogo, ...(state.settings || {}) },
    teamLogos: db.teamLogos || {},
    me: state.me || null, // the logged-in account (owner is NOT part of `users`)
  };
  if (state.me) {
    const s = getSession();
    if (!s || s.userId !== state.me.id) setSession({ userId: state.me.id, at: Date.now() });
  }
  notify();
}

/* ---------------- cloud boot / refresh / polling ---------------- */

let booted = MODE === 'local';
let bootCbs = [];

export function onBootComplete(cb) {
  if (booted) {
    cb();
    return () => {};
  }
  bootCbs.push(cb);
  return () => {
    bootCbs = bootCbs.filter((x) => x !== cb);
  };
}

function markBooted() {
  if (booted) return;
  booted = true;
  bootCbs.forEach((cb) => {
    try { cb(); } catch { /* noop */ }
  });
  bootCbs = [];
}

let pollTimer = null;

export async function refresh() {
  if (MODE !== 'cloud' || !token) return;
  try {
    const state = await callAPI('GET', '/api/state');
    applyState(state);
    await Promise.all([syncLogo(), syncTeamLogos(state.teamLogoVersions || {})]);
  } catch (e) {
    if (e.status === 401) await hardLogout();
  }
}

async function hardLogout() {
  setToken(null);
  setSession(null);
  db = signedOut(db);
  notify();
}

function startPolling() {
  if (MODE !== 'cloud' || pollTimer) return;
  pollTimer = setInterval(() => {
    if (!document.hidden) refresh();
  }, 12000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh();
  });
}

/* ---------------- session ---------------- */

export function getSession() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
  } catch {
    return null;
  }
}

export function setSession(s) {
  if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
  else localStorage.removeItem(SESSION_KEY);
}

export async function serverLogout() {
  if (MODE !== 'cloud') return;
  // clear local state immediately so the UI logs out at once, then revoke server-side
  const oldToken = token;
  setToken(null);
  db = signedOut(db);
  notify();
  if (!oldToken) return;
  try {
    await fetch(API_BASE + '/api/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + oldToken },
      body: '{}',
    });
  } catch { /* session may already be gone / offline */ }
}

// Deposit screenshots are not part of the polled state (they are large);
// fetch one on demand. Local mode already holds it in the deposit record.
const shotCache = new Map();
export async function fetchScreenshot(deposit) {
  if (deposit.screenshot) return deposit.screenshot;
  if (MODE !== 'cloud') return '';
  if (shotCache.has(deposit.id)) return shotCache.get(deposit.id);
  const r = await callAPI('GET', `/api/deposits/${encodeURIComponent(deposit.id)}/screenshot`);
  const shot = r.screenshot || '';
  if (shot) shotCache.set(deposit.id, shot);
  return shot;
}

/* ================= auth ================= */

export async function login(usernameOrId, password) {
  if (MODE === 'local') {
    const uname = String(usernameOrId || '').trim().toLowerCase();
    const user = db.users.find((u) => u.username.toLowerCase() === uname);
    if (!user || user.password !== password) return { error: 'Incorrect User ID or password.' };
    if (user.status !== 'active')
      return { error: 'Your account is suspended. Please contact the owner.' };
    return { user };
  }
  try {
    const r = await callAPI('POST', '/api/login', { username: usernameOrId, password });
    setToken(r.token);
    setSession({ userId: r.user.id, at: Date.now() });
    await refresh();
    startPolling();
    return r;
  } catch (e) {
    return { error: e.message || 'Login failed — please try again' };
  }
}

export async function changePassword(userId, currentPass, newPass) {
  if (MODE === 'local') {
    let result;
    mutate((d) => {
      const u = d.users.find((x) => x.id === userId);
      if (!u) {
        result = { error: 'Account not found' };
        return;
      }
      if (u.password !== String(currentPass)) {
        result = { error: 'Current password is incorrect' };
        return;
      }
      const np = String(newPass || '');
      if (np === u.password) {
        result = { error: 'New password must be different from the current one' };
        return;
      }
      const problem = passwordProblem(np, u.username);
      if (problem) {
        result = { error: problem };
        return;
      }
      if (u.withdrawPass && np === u.withdrawPass) {
        result = { error: 'Login password must be different from your withdrawal password' };
        return;
      }
      u.password = np;
      u.mustChangePass = false;
      result = { ok: true };
    });
    return result;
  }
  return act('POST', '/api/me/password', { current: currentPass, next: newPass });
}

// Set (first time) or change the WITHDRAWAL password.
export async function setWithdrawPassword(userId, { loginPassword, next, current }) {
  if (MODE === 'local') {
    let result;
    mutate((d) => {
      const u = d.users.find((x) => x.id === userId);
      if (!u) { result = { error: 'Account not found' }; return; }
      if (u.mustChangePass) { result = { error: 'Change your temporary login password first' }; return; }
      if (u.password !== String(loginPassword || '')) { result = { error: 'Your login password is incorrect' }; return; }
      if (u.hasWithdrawPass) {
        if (u.wdLockedUntil && u.wdLockedUntil > Date.now()) {
          result = { error: 'Withdrawal password is locked after too many wrong attempts. Try again later or contact the owner.' };
          return;
        }
        if (u.withdrawPass !== String(current || '')) {
          u.wdFails = (u.wdFails || 0) + 1;
          if (u.wdFails >= 5) u.wdLockedUntil = Date.now() + 30 * 60 * 1000;
          result = { error: 'Current withdrawal password is incorrect' };
          return;
        }
      }
      const np = String(next || '');
      const problem = withdrawPassProblem(np);
      if (problem) { result = { error: problem }; return; }
      if (np === u.password) { result = { error: 'Withdrawal password must be DIFFERENT from your login password' }; return; }
      u.withdrawPass = np;
      u.hasWithdrawPass = true;
      u.wdFails = 0;
      u.wdLockedUntil = 0;
      result = { ok: true };
    });
    return result;
  }
  return act('POST', '/api/me/withdraw-password', { loginPassword, next, current });
}

export async function acceptRules(userId, { accept, confirmAge, confirmCountry }) {
  if (MODE === 'local') {
    let result;
    mutate((d) => {
      const u = d.users.find((x) => x.id === userId);
      if (!u) { result = { error: 'Account not found' }; return; }
      if (u.mustChangePass) { result = { error: 'Change your temporary login password first' }; return; }
      if (accept !== true || confirmAge !== true || confirmCountry !== true) {
        result = { error: 'You must tick every confirmation to continue' };
        return;
      }
      u.rulesAccepted = true;
      u.rulesAcceptedAt = nowISO();
      result = { ok: true };
    });
    return result;
  }
  return act('POST', '/api/me/accept-rules', { accept, confirmAge, confirmCountry });
}

/* ================= users (owner) ================= */

export async function createUser({ name, username, initialCoins = 0 }) {
  if (MODE === 'local') {
    let result;
    mutate((d) => {
      let uname = String(username || '').trim().toLowerCase();
      if (!uname) {
        do {
          uname = 'player' + Math.floor(100 + Math.random() * 900);
        } while (d.users.some((u) => u.username.toLowerCase() === uname));
      } else if (d.users.some((u) => u.username.toLowerCase() === uname)) {
        result = { error: 'This User ID already exists. Choose another one.' };
        return;
      }
      if (!/^[a-z0-9_]{3,15}$/.test(uname)) {
        result = { error: 'User ID must be 3-15 characters (letters, numbers, _)' };
        return;
      }
      const tempPass = randStr(8);
      const user = {
        id: uid('U_'),
        role: 'user',
        username: uname,
        password: tempPass,
        hasWithdrawPass: false,
        withdrawPass: '',
        rulesAccepted: false,
        payoutKey: '',
        payoutAccount: '',
        name: String(name || uname).trim(),
        balance: Math.max(0, Math.floor(Number(initialCoins) || 0)),
        status: 'active',
        mustChangePass: true,
        createdAt: nowISO(),
      };
      d.users.push(user);
      if (user.balance > 0) {
        d.adjustments.unshift({
          id: uid('A_'),
          userId: user.id,
          username: user.username,
          delta: user.balance,
          balanceAfter: user.balance,
          note: 'Opening coins at account creation',
          createdAt: nowISO(),
        });
      }
      result = { user, tempPassword: tempPass };
    });
    return result;
  }
  return act('POST', '/api/users', { name, username, initialCoins });
}

export async function resetPassword(userId) {
  if (MODE === 'local') {
    let result;
    mutate((d) => {
      const u = d.users.find((x) => x.id === userId);
      if (!u) {
        result = { error: 'User not found' };
        return;
      }
      const tempPass = randStr(8);
      u.password = tempPass;
      u.mustChangePass = true;
      result = { tempPassword: tempPass };
    });
    return result;
  }
  return act('POST', `/api/users/${encodeURIComponent(userId)}/password-reset`);
}

export async function adjustBalance(userId, delta, note) {
  if (MODE === 'local') {
    let result;
    mutate((d) => {
      const u = d.users.find((x) => x.id === userId);
      if (!u) {
        result = { error: 'User not found' };
        return;
      }
      const amt = Math.floor(Number(delta) || 0);
      if (!amt) {
        result = { error: 'Enter a non-zero amount' };
        return;
      }
      if (u.balance + amt < 0) {
        result = { error: `Resulting balance cannot be negative (current: ${fmtCoins(u.balance)})` };
        return;
      }
      u.balance += amt;
      d.adjustments.unshift({
        id: uid('A_'),
        userId: u.id,
        username: u.username,
        delta: amt,
        balanceAfter: u.balance,
        note: String(note || '').trim() || (amt > 0 ? 'Coins added by owner' : 'Coins deducted by owner'),
        createdAt: nowISO(),
      });
      result = { ok: true };
    });
    return result;
  }
  return act('POST', `/api/users/${encodeURIComponent(userId)}/balance`, { delta, note });
}

export async function setUserStatus(userId, status, reason = '') {
  if (MODE === 'local') {
    mutate((d) => {
      const u = d.users.find((x) => x.id === userId);
      if (u) u.status = status;
    });
    return { ok: true };
  }
  return act('POST', `/api/users/${encodeURIComponent(userId)}/status`, { status, reason });
}

// forgotten withdrawal password / lock: the player must set a new one on next visit
export async function resetWithdrawPassword(userId) {
  if (MODE === 'local') {
    mutate((d) => {
      const u = d.users.find((x) => x.id === userId);
      if (u) { u.hasWithdrawPass = false; u.withdrawPass = ''; u.wdFails = 0; u.wdLockedUntil = 0; }
    });
    return { ok: true };
  }
  return act('POST', `/api/users/${encodeURIComponent(userId)}/withdraw-reset`);
}

// let a player register a different payout account (owner verified the reason)
export async function resetPayoutAccount(userId) {
  if (MODE === 'local') {
    mutate((d) => {
      const u = d.users.find((x) => x.id === userId);
      if (u) { u.payoutKey = ''; u.payoutAccount = ''; }
    });
    return { ok: true };
  }
  return act('POST', `/api/users/${encodeURIComponent(userId)}/payout-reset`);
}

/* ================= games & betting ================= */

export async function placeBet(userId, gameId, choiceId, amount) {
  if (MODE === 'local') {
    let result;
    mutate((d) => {
      const u = d.users.find((x) => x.id === userId);
      if (!u) {
        result = { error: 'Session expired. Please login again.' };
        return;
      }
      if (u.status !== 'active') {
        result = { error: 'Your account is suspended. Please contact the owner.' };
        return;
      }
      const s = d.settings;
      const amt = Math.floor(Number(amount));
      if (!amt || amt <= 0) {
        result = { error: 'Enter a valid bet amount' };
        return;
      }
      if (amt < s.minBet) {
        result = { error: `Minimum bet is ${s.minBet} coins` };
        return;
      }
      if (amt > s.maxBet) {
        result = { error: `Maximum bet is ${s.maxBet} coins` };
        return;
      }
      if (amt > u.balance) {
        result = {
          error: `Not enough coins. Your balance is ${fmtCoins(u.balance)} — deposit first to keep playing.`,
        };
        return;
      }
      const limited = limitProblem(d, u, amt);
      if (limited) {
        result = { error: limited };
        return;
      }
      const game = GAMES[gameId];
      if (!game || !game.options.some((o) => o.id === choiceId)) {
        result = { error: 'Pick a side first' };
        return;
      }

      // stake is deducted immediately; payout credited on win
      u.balance -= amt;

      const roll = secureRandomInt(game.options.length);
      const outcome = game.options[roll];
      const win = outcome.id === choiceId;
      const payout = win ? Math.round(amt * game.mult(s.payoutRate)) : 0;
      u.balance += payout;

      const bet = {
        id: uid('B_'),
        userId: u.id,
        username: u.username,
        game: gameId,
        gameName: game.name,
        matchId: null,
        choice: choiceId,
        choiceLabel: game.options.find((o) => o.id === choiceId).label,
        result: outcome.id,
        resultLabel: outcome.label,
        amount: amt,
        payout,
        win,
        status: win ? 'won' : 'lost',
        balanceAfter: u.balance,
        createdAt: nowISO(),
        settledAt: nowISO(),
      };
      d.bets.unshift(bet);
      result = { bet };
    });
    return result;
  }
  return act('POST', '/api/bets', { game: gameId, choice: choiceId, amount });
}

/* ================= real matches ================= */

// Betting closes by itself at toss time (same rules as the server).
// Older matches stored a bare local time; those were typed on the owner's clock, so read them as IST.
export const tossMs = (t) => {
  if (/T.*(Z|[+-]\d\d:\d\d)$/.test(t || '')) return Date.parse(t);
  return /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/.test(t || '') ? Date.parse(t + '+05:30') : NaN;
};
export const tossPassed = (t) => tossMs(t) <= Date.now();
export const isMatchOpen = (m) => m.status === 'upcoming' && !tossPassed(m.tossTime);

// 'a' / 'b' -> team name; finished matches from before team betting hold 'heads' / 'tails'
export const teamName = (m, side) => (side === 'a' ? m.teamA : side === 'b' ? m.teamB : String(side || '').toUpperCase());
export const teamKey = (name) => String(name || '').trim().slice(0, 40).toLowerCase().replace(/\s+/g, ' ');

export async function saveTeamLogo(team, logo) {
  if (!teamKey(team)) return { error: 'Enter the team name first' };
  if (MODE === 'local') {
    mutate((d) => {
      d.teamLogos = { ...d.teamLogos };
      if (logo) d.teamLogos[teamKey(team)] = logo;
      else delete d.teamLogos[teamKey(team)];
    });
    return { ok: true };
  }
  return act('PUT', '/api/team-logos', { team, logo });
}

// <input type="datetime-local"> has no timezone; pin it to the owner's clock
const toISO = (t) => (t && !Number.isNaN(Date.parse(t)) ? new Date(t).toISOString() : '');

export async function changeTossTime(matchId, { tossTime, close = false }) {
  const t = close ? nowISO() : toISO(tossTime);
  if (!t || (!close && tossPassed(t))) return { error: 'Choose a toss time in the future' };
  if (MODE === 'local') {
    let out;
    mutate((d) => {
      const m = d.matches.find((x) => x.id === matchId);
      if (!m || !isMatchOpen(m)) {
        out = { error: 'Betting has already closed for this match. Record the result or cancel it.' };
        return;
      }
      m.tossTime = t;
      out = { ok: true };
    });
    return out;
  }
  return act('POST', `/api/matches/${encodeURIComponent(matchId)}/time`, { tossTime: t, close });
}

export async function createMatch({ teamA, teamB, tossTime: localTime, note }) {
  const tossTime = toISO(localTime);
  if (!tossTime) return { error: 'Set the toss time, so betting closes by itself' };
  if (tossPassed(tossTime)) return { error: 'The toss time must be in the future' };
  if (MODE === 'local') {
    let result;
    mutate((d) => {
      const a = String(teamA || '').trim();
      const b = String(teamB || '').trim();
      if (!a || !b) {
        result = { error: 'Enter both team names' };
        return;
      }
      if (teamKey(a) === teamKey(b)) {
        result = { error: 'The two teams must be different' };
        return;
      }
      const match = {
        id: uid('M_'),
        teamA: a,
        teamB: b,
        tossTime: String(tossTime || '').trim(),
        note: String(note || '').trim(),
        status: 'upcoming',
        result: null,
        createdAt: nowISO(),
        settledAt: null,
      };
      d.matches.unshift(match);
      result = { match };
    });
    return result;
  }
  return act('POST', '/api/matches', { teamA, teamB, tossTime, note });
}

export async function placeMatchBet(userId, matchId, pick, amount) {
  if (MODE === 'local') {
    let result;
    mutate((d) => {
      const u = d.users.find((x) => x.id === userId);
      if (!u) {
        result = { error: 'Session expired. Please login again.' };
        return;
      }
      if (u.status !== 'active') {
        result = { error: 'Your account is suspended. Please contact the owner.' };
        return;
      }
      const m = d.matches.find((x) => x.id === matchId);
      if (!m) {
        result = { error: 'Match not found' };
        return;
      }
      if (!isMatchOpen(m)) {
        result = { error: 'This match is no longer open for bets' };
        return;
      }
      const s = d.settings;
      const amt = Math.floor(Number(amount));
      if (!amt || amt <= 0) {
        result = { error: 'Enter a valid bet amount' };
        return;
      }
      if (amt < s.minBet) {
        result = { error: `Minimum bet is ${s.minBet} coins` };
        return;
      }
      if (amt > s.maxBet) {
        result = { error: `Maximum bet is ${s.maxBet} coins` };
        return;
      }
      if (amt > u.balance) {
        result = {
          error: `Not enough coins. Your balance is ${fmtCoins(u.balance)} — deposit first to keep playing.`,
        };
        return;
      }
      const limited = limitProblem(d, u, amt);
      if (limited) {
        result = { error: limited };
        return;
      }
      if (!['a', 'b'].includes(pick)) {
        result = { error: 'Pick a team' };
        return;
      }

      // stake is held (deducted) immediately; settled when the real toss lands
      u.balance -= amt;
      const bet = {
        id: uid('B_'),
        userId: u.id,
        username: u.username,
        game: 'match',
        gameName: `Toss winner — ${m.teamA} vs ${m.teamB}`,
        matchId,
        choice: pick,
        choiceLabel: teamName(m, pick),
        result: null,
        resultLabel: null,
        amount: amt,
        payout: 0,
        win: null,
        status: 'pending',
        balanceAfter: u.balance,
        createdAt: nowISO(),
        settledAt: null,
      };
      d.bets.unshift(bet);
      result = { bet };
    });
    return result;
  }
  return act('POST', `/api/matches/${encodeURIComponent(matchId)}/bet`, { pick, amount });
}

function refundLocal(d, b, now) {
  b.status = 'cancelled';
  b.result = 'cancelled';
  b.resultLabel = 'REFUNDED';
  b.win = null;
  b.settledAt = now;
  const u = d.users.find((x) => x.id === b.userId);
  if (u) {
    u.balance += b.amount;
    b.balanceAfter = u.balance;
  }
}

export async function setMatchResult(matchId, result) {
  if (MODE === 'local') {
    let out;
    mutate((d) => {
      const m = d.matches.find((x) => x.id === matchId);
      if (!m || m.status !== 'upcoming') {
        out = { error: 'Match not found or already settled' };
        return;
      }
      if (!['a', 'b'].includes(result)) {
        out = { error: 'Choose the team that won the toss' };
        return;
      }
      const mult = 1 + d.settings.payoutRate / 100;
      let winners = 0;
      let settled = 0;
      let refunded = 0;
      const now = nowISO();
      for (const b of d.bets) {
        if (b.matchId !== matchId || b.status !== 'pending') continue;
        // old heads/tails bets cannot be decided by a toss winner: refund
        if (b.choice !== 'a' && b.choice !== 'b') {
          refundLocal(d, b, now);
          refunded++;
          continue;
        }
        settled++;
        const won = b.choice === result;
        const payout = won ? Math.round(b.amount * mult) : 0;
        b.result = result;
        b.resultLabel = teamName(m, result);
        b.settledAt = now;
        if (won) {
          winners++;
          b.win = true;
          b.status = 'won';
          b.payout = payout;
          const u = d.users.find((x) => x.id === b.userId);
          if (u) {
            u.balance += payout;
            b.balanceAfter = u.balance;
          }
        } else {
          b.win = false;
          b.status = 'lost';
          b.payout = 0;
        }
      }
      m.status = 'finished';
      m.result = result;
      m.settledAt = now;
      out = { ok: true, settled, winners, refunded };
    });
    return out;
  }
  return act('POST', `/api/matches/${encodeURIComponent(matchId)}/result`, { result });
}

export async function cancelMatch(matchId) {
  if (MODE === 'local') {
    let out;
    mutate((d) => {
      const m = d.matches.find((x) => x.id === matchId);
      if (!m || m.status !== 'upcoming') {
        out = { error: 'Match not found or already settled' };
        return;
      }
      const now = nowISO();
      let refunded = 0;
      for (const b of d.bets) {
        if (b.matchId !== matchId || b.status !== 'pending') continue;
        refundLocal(d, b, now);
        refunded++;
      }
      m.status = 'cancelled';
      m.settledAt = now;
      out = { ok: true, refunded };
    });
    return out;
  }
  return act('POST', `/api/matches/${encodeURIComponent(matchId)}/cancel`);
}

/* ================= deposits ================= */

export async function requestDeposit(userId, { amount, txnRef, screenshot, payerAccount }) {
  if (MODE === 'local') {
    let result;
    mutate((d) => {
      const u = d.users.find((x) => x.id === userId);
      if (!u) {
        result = { error: 'Session expired' };
        return;
      }
      const limited = limitProblem(d, u);
      if (limited) {
        result = { error: limited };
        return;
      }
      const s = d.settings;
      const amt = Math.floor(Number(amount));
      if (!amt || amt <= 0) {
        result = { error: 'Enter the amount you paid' };
        return;
      }
      if (amt < s.minDeposit) {
        result = { error: `Minimum deposit is ₹${s.minDeposit}` };
        return;
      }
      if (!String(txnRef || '').trim()) {
        result = { error: 'Enter the UTR / transaction reference from your payment app' };
        return;
      }
      if (!/^[A-Za-z0-9_-]{6,40}$/.test(String(txnRef).trim())) {
        result = { error: 'UTR looks invalid — use the letters/numbers shown in your payment app (6-40 characters)' };
        return;
      }
      if (String(payerAccount || '').trim().length < 3) {
        result = { error: 'Enter the UPI ID / account you PAID FROM — it must be your own account' };
        return;
      }
      if (d.deposits.some((x) => x.txnRef.toLowerCase() === String(txnRef).trim().toLowerCase() && x.status !== 'rejected')) {
        result = { error: 'This UTR has already been submitted. Each payment can be used only once.' };
        return;
      }
      if (!screenshot) {
        result = { error: 'Attach the payment screenshot — the owner needs it to verify your payment' };
        return;
      }
      const dep = {
        id: uid('D_'),
        userId: u.id,
        username: u.username,
        name: u.name,
        amount: amt,
        txnRef: String(txnRef).trim(),
        payerAccount: String(payerAccount).trim(),
        screenshot,
        status: 'pending',
        coinsAdded: 0,
        createdAt: nowISO(),
        processedAt: null,
        note: '',
      };
      d.deposits.unshift(dep);
      result = { deposit: dep };
    });
    return result;
  }
  return act('POST', '/api/deposits', { amount, txnRef, screenshot, payerAccount });
}

export async function approveDeposit(depositId, coinsToAdd) {
  if (MODE === 'local') {
    let result;
    mutate((d) => {
      const dep = d.deposits.find((x) => x.id === depositId);
      if (!dep || dep.status !== 'pending') {
        result = { error: 'Request not found or already processed' };
        return;
      }
      const amt = Math.floor(Number(coinsToAdd));
      if (!amt || amt <= 0) {
        result = { error: 'Enter how many coins to credit' };
        return;
      }
      const u = d.users.find((x) => x.id === dep.userId);
      if (u) u.balance = Math.max(0, (u.balance || 0) + amt);
      dep.status = 'approved';
      dep.coinsAdded = amt;
      dep.processedAt = nowISO();
      result = { ok: true };
    });
    return result;
  }
  return act('POST', `/api/deposits/${encodeURIComponent(depositId)}/approve`, { coins: coinsToAdd });
}

export async function rejectDeposit(depositId, note) {
  if (MODE === 'local') {
    let result;
    mutate((d) => {
      const dep = d.deposits.find((x) => x.id === depositId);
      if (!dep || dep.status !== 'pending') {
        result = { error: 'Request not found or already processed' };
        return;
      }
      dep.status = 'rejected';
      dep.note = String(note || '').trim();
      dep.processedAt = nowISO();
      result = { ok: true };
    });
    return result;
  }
  return act('POST', `/api/deposits/${encodeURIComponent(depositId)}/reject`, { note });
}

/* ================= withdrawals ================= */

export async function requestWithdrawal(userId, { amount, method, accountName, upiId, accountNumber, ifsc, bankName, withdrawPassword }) {
  if (MODE === 'local') {
    let result;
    mutate((d) => {
      const u = d.users.find((x) => x.id === userId);
      if (!u) {
        result = { error: 'Session expired' };
        return;
      }
      const s = d.settings;
      const amt = Math.floor(Number(amount));
      if (!amt || amt <= 0) {
        result = { error: 'Enter how many coins you want to withdraw' };
        return;
      }
      if (amt < s.minWithdraw) {
        result = { error: `Minimum withdrawal is ${s.minWithdraw} coins` };
        return;
      }
      if (amt > s.maxWithdraw) {
        result = { error: `Maximum withdrawal is ${s.maxWithdraw} coins` };
        return;
      }
      if (amt > u.balance) {
        result = {
          error: `You don't have enough coins. Your balance is ${fmtCoins(u.balance)} — please enter an appropriate amount.`,
        };
        return;
      }
      if (d.withdrawals.some((x) => x.userId === u.id && x.status === 'pending')) {
        result = { error: 'You already have a withdrawal waiting for the owner. Wait until it is approved or rejected before requesting another.' };
        return;
      }
      if (!String(accountName || '').trim()) {
        result = { error: 'Enter the account holder name' };
        return;
      }
      if (method === 'upi' && !/^[a-z0-9._-]{2,40}@[a-z][a-z0-9.-]{1,30}$/.test(String(upiId || '').trim().toLowerCase())) {
        result = { error: 'Enter a valid UPI ID (like name@bank)' };
        return;
      }
      if (method === 'bank') {
        if (!/^\d{6,18}$/.test(String(accountNumber || '').trim())) {
          result = { error: 'Enter a valid bank account number (6-18 digits)' };
          return;
        }
        if (!/^[A-Za-z]{4}0[A-Za-z0-9]{6}$/.test(String(ifsc || '').trim())) {
          result = { error: 'Enter a valid IFSC code (e.g. HDFC0001234)' };
          return;
        }
      }
      // withdrawal password (separate from login) with a 5-try / 30-minute lock
      if (!u.hasWithdrawPass) {
        result = { error: 'Set your withdrawal password first.' };
        return;
      }
      if (u.wdLockedUntil && u.wdLockedUntil > Date.now()) {
        result = { error: 'Withdrawals are locked for 30 minutes after too many wrong withdrawal-password attempts.' };
        return;
      }
      if (!withdrawPassword) {
        result = { error: 'Enter your withdrawal password' };
        return;
      }
      if (u.withdrawPass !== String(withdrawPassword)) {
        u.wdFails = (u.wdFails || 0) + 1;
        const left = Math.max(0, 5 - u.wdFails);
        if (u.wdFails >= 5) u.wdLockedUntil = Date.now() + 30 * 60 * 1000;
        result = {
          error: left > 0
            ? `Wrong withdrawal password. ${left} attempt(s) left before a 30-minute lock.`
            : 'Wrong withdrawal password. Withdrawals are now locked for 30 minutes.',
        };
        return;
      }
      u.wdFails = 0;

      // one payout account per player, and one player per payout account
      const payoutKey = method === 'upi'
        ? `upi:${String(upiId).trim().toLowerCase()}`
        : `bank:${String(accountNumber).trim()}:${String(ifsc).trim().toUpperCase()}`;
      const payoutLabel = method === 'upi'
        ? String(upiId).trim().toLowerCase()
        : `A/C •••${String(accountNumber).trim().slice(-4)} (${String(ifsc).trim().toUpperCase()})`;
      if (u.payoutKey && u.payoutKey !== payoutKey) {
        result = { error: `Withdrawals must go to the SAME account every time (${u.payoutAccount}). Contact the owner if you need to change it.` };
        return;
      }
      if (!u.payoutKey && d.users.some((x) => x.id !== u.id && x.payoutKey === payoutKey)) {
        result = { error: 'This payout account is already linked to another player. Account sharing is not allowed.' };
        return;
      }
      u.payoutKey = payoutKey;
      u.payoutAccount = payoutLabel;

      // coins are held (deducted) immediately, refunded if owner rejects
      u.balance -= amt;
      const wd = {
        id: uid('W_'),
        userId: u.id,
        username: u.username,
        name: u.name,
        amount: amt,
        method,
        accountName: String(accountName).trim(),
        upiId: method === 'upi' ? String(upiId).trim() : '',
        accountNumber: method === 'bank' ? String(accountNumber).trim() : '',
        ifsc: method === 'bank' ? String(ifsc).trim().toUpperCase() : '',
        bankName: method === 'bank' ? String(bankName || '').trim() : '',
        status: 'pending',
        createdAt: nowISO(),
        processedAt: null,
        note: '',
      };
      d.withdrawals.unshift(wd);
      result = { ok: true, withdrawal: wd };
    });
    return result;
  }
  return act('POST', '/api/withdrawals', {
    amount, method, accountName, upiId, accountNumber, ifsc, bankName, withdrawPassword,
  });
}

export async function approveWithdrawal(withdrawalId) {
  if (MODE === 'local') {
    let result;
    mutate((d) => {
      const wd = d.withdrawals.find((x) => x.id === withdrawalId);
      if (!wd || wd.status !== 'pending') {
        result = { error: 'Request not found or already processed' };
        return;
      }
      wd.status = 'approved';
      wd.processedAt = nowISO();
      result = { ok: true };
    });
    return result;
  }
  return act('POST', `/api/withdrawals/${encodeURIComponent(withdrawalId)}/approve`);
}

export async function rejectWithdrawal(withdrawalId, note) {
  if (MODE === 'local') {
    let result;
    mutate((d) => {
      const wd = d.withdrawals.find((x) => x.id === withdrawalId);
      if (!wd || wd.status !== 'pending') {
        result = { error: 'Request not found or already processed' };
        return;
      }
      const u = d.users.find((x) => x.id === wd.userId);
      if (u) u.balance += wd.amount; // refund held coins
      wd.status = 'rejected';
      wd.note = String(note || '').trim();
      wd.processedAt = nowISO();
      result = { ok: true };
    });
    return result;
  }
  return act('POST', `/api/withdrawals/${encodeURIComponent(withdrawalId)}/reject`, { note });
}

/* ================= settings & reset ================= */

export async function saveSettings(patch) {
  if (MODE === 'local') {
    mutate((d) => {
      Object.assign(d.settings, patch);
    });
    return { ok: true };
  }
  return act('PUT', '/api/settings', patch);
}

// logo: PNG/JPG/WebP data URL, or '' to go back to the built-in logo
export async function saveLogo(logo) {
  if (MODE === 'local') {
    mutate((d) => { d.settings.siteLogo = logo; });
    return { ok: true };
  }
  return act('PUT', '/api/logo', { logo });
}

// dashboard figures (demo twin of GET /api/stats)
export async function fetchStats() {
  if (MODE === 'cloud') return callAPI('GET', '/api/stats');
  const dayOf = (iso) => new Date(Date.parse(iso) + 330 * 60000).toISOString().slice(0, 10);
  const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);
  const settled = db.bets.filter((b) => b.status === 'won' || b.status === 'lost');
  const deps = db.deposits.filter((d) => d.status === 'approved');
  const wds = db.withdrawals.filter((w) => w.status === 'approved');
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = dayOf(new Date(Date.now() - (6 - i) * 86400000).toISOString());
    const b = settled.filter((x) => dayOf(x.settledAt) === day);
    return {
      day, bets: b.length, players: new Set(b.map((x) => x.userId)).size, staked: sum(b, (x) => x.amount),
      profit: sum(b, (x) => x.amount - x.payout),
      deposits: sum(deps.filter((x) => dayOf(x.processedAt) === day), (x) => x.coinsAdded),
      withdrawals: sum(wds.filter((x) => dayOf(x.processedAt) === day), (x) => x.amount),
    };
  });
  return {
    days,
    totals: { profit: sum(settled, (x) => x.amount - x.payout), bets: settled.length, deposits: sum(deps, (x) => x.coinsAdded), withdrawals: sum(wds, (x) => x.amount) },
  };
}

// per-player totals for the owner (demo twin of GET /api/users/totals)
export async function fetchPlayerTotals() {
  if (MODE === 'cloud') return (await callAPI('GET', '/api/users/totals')).totals;
  const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);
  return Object.fromEntries(db.users.filter((u) => u.role === 'user').map((u) => {
    const s = getUserStats(db, u.id);
    const mine = (list) => list.filter((x) => x.userId === u.id && x.status === 'approved');
    return [u.id, {
      bets: s.count, settled: s.settled, won: s.wins, net: s.net,
      deposited: sum(mine(db.deposits), (d) => d.coinsAdded), withdrawn: sum(mine(db.withdrawals), (w) => w.amount),
    }];
  }));
}

// one player's newest bets, payments and coin changes (GET /api/users/:id/history)
export async function fetchPlayerHistory(userId) {
  if (MODE === 'cloud') return callAPI('GET', `/api/users/${encodeURIComponent(userId)}/history`);
  const mine = (list) => list.filter((x) => x.userId === userId).slice(0, 100);
  return { bets: mine(db.bets), deposits: mine(db.deposits), withdrawals: mine(db.withdrawals), adjustments: mine(db.adjustments) };
}

/* ================= player safety limits ================= */

export function getLimits(u) {
  const l = u?.limits || {};
  const due = l.nextLimitAt && Date.parse(l.nextLimitAt) <= Date.now();
  return {
    lossLimit: (due ? l.nextLimit : l.lossLimit) || 0,
    nextLimit: l.nextLimitAt && !due ? l.nextLimit || 0 : null,
    nextLimitAt: due ? null : l.nextLimitAt || null,
    breakUntil: l.breakUntil && Date.parse(l.breakUntil) > Date.now() ? l.breakUntil : null,
  };
}

// net loss over the last 24 hours; open bets count as lost until they settle
export function lostToday(dbx, userId) {
  const since = Date.now() - 24 * 3600 * 1000;
  const net = dbx.bets
    .filter((b) => b.userId === userId && b.status !== 'cancelled' && Date.parse(b.createdAt) > since)
    .reduce((t, b) => t + b.amount - b.payout, 0);
  return Math.max(0, net);
}

// demo-mode twin of the server's break / loss-limit checks
function limitProblem(d, u, stake = 0) {
  const l = getLimits(u);
  if (l.breakUntil) return `You are on a break until ${fmtDateTime(l.breakUntil)}. Withdrawals are still open.`;
  if (stake && l.lossLimit) {
    const left = Math.max(0, l.lossLimit - lostToday(d, u.id));
    if (stake > left) return `This bet would pass your daily loss limit of ${l.lossLimit} coins. You have ${left} left for now.`;
  }
  return '';
}

export async function setLossLimit(userId, lossLimit) {
  if (!Number.isInteger(lossLimit) || lossLimit < 0) return { error: 'Enter a whole number of coins (0 = no limit)' };
  if (MODE === 'local') {
    let delayed = false;
    mutate((d) => {
      const u = d.users.find((x) => x.id === userId);
      const cur = getLimits(u);
      delayed = cur.lossLimit > 0 && (lossLimit === 0 || lossLimit > cur.lossLimit);
      u.limits = {
        breakUntil: cur.breakUntil,
        lossLimit: delayed ? cur.lossLimit : lossLimit,
        nextLimit: delayed ? lossLimit : null,
        nextLimitAt: delayed ? new Date(Date.now() + 24 * 3600 * 1000).toISOString() : null,
      };
    });
    return { ok: true, delayed };
  }
  return act('POST', '/api/me/limits', { lossLimit });
}

export async function startBreak(userId, days) {
  if (MODE === 'local') {
    mutate((d) => {
      const u = d.users.find((x) => x.id === userId);
      const cur = getLimits(u);
      const until = new Date(Date.now() + days * 24 * 3600 * 1000).toISOString();
      u.limits = { ...cur, breakUntil: cur.breakUntil > until ? cur.breakUntil : until };
    });
    return { ok: true };
  }
  return act('POST', '/api/me/break', { days });
}

export function resetAllData() {
  if (MODE !== 'local') return;
  db = seedDB();
  persist(db);
  setSession(null);
  notify();
}

/* ---------------- misc selectors ---------------- */

export function getUserBets(dbx, userId) {
  return dbx.bets.filter((b) => b.userId === userId);
}

// Refunded (cancelled) and still-pending bets are not wins or losses yet,
// so they are left out of the profit/loss figures.
export function getUserStats(dbx, userId) {
  const bets = dbx.bets.filter((b) => b.userId === userId && b.status !== 'cancelled');
  const settled = bets.filter((b) => b.status === 'won' || b.status === 'lost');
  const wins = settled.filter((b) => b.win).length;
  const staked = bets.reduce((s, b) => s + b.amount, 0);
  const returned = settled.reduce((s, b) => s + b.payout, 0);
  const settledStaked = settled.reduce((s, b) => s + b.amount, 0);
  return { count: bets.length, settled: settled.length, wins, staked, returned, net: returned - settledStaked };
}

/* ================= seed (local/demo mode) ================= */

function seedDB() {
  const t = nowISO();
  const plusHours = (h) => new Date(Date.now() + h * 3600 * 1000).toISOString();
  return {
    seededAt: t,
    users: [
      {
        id: 'U_owner',
        role: 'owner',
        username: 'owner',
        password: 'Owner@123',
        name: 'Owner',
        balance: 0,
        status: 'active',
        mustChangePass: false,
        createdAt: t,
      },
      {
        id: 'U_demo',
        role: 'user',
        username: 'demo',
        password: 'demo123',
        name: 'Demo Player',
        balance: 1000,
        status: 'active',
        mustChangePass: false,
        hasWithdrawPass: false,
        withdrawPass: '',
        rulesAccepted: false,
        payoutKey: '',
        payoutAccount: '',
        createdAt: t,
      },
    ],
    deposits: [],
    withdrawals: [],
    bets: [],
    adjustments: [],
    matches: [
      {
        id: 'M_demo1',
        teamA: 'India',
        teamB: 'Australia',
        tossTime: plusHours(2),
        note: '1st T20 International — toss 30 min before start',
        status: 'upcoming',
        result: null,
        createdAt: t,
        settledAt: null,
      },
    ],
    settings: {
      siteName: 'TossKing',
      upiId: 'tossking@ybl',
      upiName: 'TossKing Games',
      upiNumber: '98765 43210',
      supportNote:
        'Pay the exact amount to the UPI ID above, then submit this form with the payment screenshot. The owner verifies every payment manually and credits coins to your wallet.',
      minDeposit: 100,
      minWithdraw: 200,
      maxWithdraw: 50000,
      minBet: 10,
      maxBet: 5000,
      payoutRate: 95,
      blockedCountries: '',
      allowedCountries: '',
    },
  };
}

/* ================= cloud boot ================= */

if (MODE === 'cloud') {
  if (token) {
    refresh().finally(markBooted);
    startPolling();
  } else {
    // Not logged in: still pull public settings so the login page shows
    // the owner's site name and payment details.
    callAPI('GET', '/api/settings')
      .then((r) => {
        if (r && r.settings) {
          db = { ...db, settings: { ...db.settings, ...r.settings } };
          notify();
          return syncLogo();
        }
      })
      .catch(() => {
        /* API unreachable — login page still renders */
      })
      .finally(markBooted);
  }
}
