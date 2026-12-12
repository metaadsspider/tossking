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
  constructor(message, status) {
    super(message);
    this.status = status;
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
  if (!res.ok) throw new ApiError(data.error || 'Something went wrong — please try again', res.status);
  return data;
}

// Run a cloud action; on success refresh the snapshot, on failure return {error}
async function act(method, path, body) {
  try {
    const r = await callAPI(method, path, body);
    await refresh();
    return r;
  } catch (e) {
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
  };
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

function applyState(state) {
  db = {
    seededAt: null,
    users: state.users || [],
    deposits: state.deposits || [],
    withdrawals: state.withdrawals || [],
    bets: state.bets || [],
    adjustments: state.adjustments || [],
    matches: state.matches || [],
    settings: { ...defaultSettings(), ...(state.settings || {}) },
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
  } catch (e) {
    if (e.status === 401) await hardLogout();
  }
}

async function hardLogout() {
  setToken(null);
  setSession(null);
  db = cloudEmpty();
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
  db = cloudEmpty();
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
    if (!user) return { error: 'Account not found. Check your User ID.' };
    if (user.password !== password) return { error: 'Incorrect password. Try again.' };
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
      if (np.length < 6) {
        result = { error: 'New password must be at least 6 characters' };
        return;
      }
      if (np === u.password) {
        result = { error: 'New password must be different from the current one' };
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
      const tempPass = randStr(6);
      const user = {
        id: uid('U_'),
        role: 'user',
        username: uname,
        password: tempPass,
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
      const tempPass = randStr(6);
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

export async function setUserStatus(userId, status) {
  if (MODE === 'local') {
    mutate((d) => {
      const u = d.users.find((x) => x.id === userId);
      if (u) u.status = status;
    });
    return { ok: true };
  }
  return act('POST', `/api/users/${encodeURIComponent(userId)}/status`, { status });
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

export async function createMatch({ teamA, teamB, tossTime, note }) {
  if (MODE === 'local') {
    let result;
    mutate((d) => {
      const a = String(teamA || '').trim();
      const b = String(teamB || '').trim();
      if (!a || !b) {
        result = { error: 'Enter both team names' };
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
      if (m.status !== 'upcoming') {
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
      if (!['heads', 'tails'].includes(pick)) {
        result = { error: 'Pick Heads or Tails' };
        return;
      }

      // stake is held (deducted) immediately; settled when the real toss lands
      u.balance -= amt;
      const bet = {
        id: uid('B_'),
        userId: u.id,
        username: u.username,
        game: 'match',
        gameName: `Match Toss — ${m.teamA} vs ${m.teamB}`,
        matchId,
        choice: pick,
        choiceLabel: pick.toUpperCase(),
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

export async function setMatchResult(matchId, result) {
  if (MODE === 'local') {
    let out;
    mutate((d) => {
      const m = d.matches.find((x) => x.id === matchId);
      if (!m || m.status !== 'upcoming') {
        out = { error: 'Match not found or already settled' };
        return;
      }
      if (!['heads', 'tails'].includes(result)) {
        out = { error: 'Result must be heads or tails' };
        return;
      }
      const mult = 1 + d.settings.payoutRate / 100;
      let winners = 0;
      const now = nowISO();
      for (const b of d.bets) {
        if (b.matchId !== matchId || b.status !== 'pending') continue;
        const won = b.choice === result;
        const payout = won ? Math.round(b.amount * mult) : 0;
        b.result = result;
        b.resultLabel = result.toUpperCase();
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
      out = { ok: true, settled: d.bets.filter((b) => b.matchId === matchId && b.status !== 'pending').length, winners };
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

export async function requestDeposit(userId, { amount, txnRef, screenshot }) {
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
  return act('POST', '/api/deposits', { amount, txnRef, screenshot });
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

export async function requestWithdrawal(userId, { amount, method, accountName, upiId, accountNumber, ifsc, bankName }) {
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
      if (!String(accountName || '').trim()) {
        result = { error: 'Enter the account holder name' };
        return;
      }
      if (method === 'upi' && !String(upiId || '').trim()) {
        result = { error: 'Enter your UPI ID' };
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
    amount, method, accountName, upiId, accountNumber, ifsc, bankName,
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
        }
      })
      .catch(() => {
        /* API unreachable — login page still renders */
      })
      .finally(markBooted);
  }
}
