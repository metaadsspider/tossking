-- ============================================================
-- TossKing — Cloudflare D1 schema
-- Run with:  npm run db:init        (remote / production)
--        or  npm run db:init:local  (local wrangler dev)
-- Safe to run multiple times (IF NOT EXISTS / OR IGNORE).
-- ============================================================

CREATE TABLE IF NOT EXISTS users (
  id              TEXT PRIMARY KEY,
  role            TEXT NOT NULL DEFAULT 'user',   -- 'user' | 'owner'
  username        TEXT NOT NULL UNIQUE,
  password        TEXT NOT NULL,                  -- 'pbkdf2$<salt-hex>$<hash-hex>'
  name            TEXT NOT NULL DEFAULT '',
  balance         INTEGER NOT NULL DEFAULT 0,     -- coins (1 coin = Rs 1)
  status          TEXT NOT NULL DEFAULT 'active', -- 'active' | 'suspended'
  must_change_pass INTEGER NOT NULL DEFAULT 1,    -- temp password flag
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

-- Failed-login counter (brute-force protection)
CREATE TABLE IF NOT EXISTS login_attempts (
  username     TEXT PRIMARY KEY,
  fails        INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT
);

CREATE TABLE IF NOT EXISTS deposits (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  username    TEXT NOT NULL DEFAULT '',
  name        TEXT NOT NULL DEFAULT '',
  amount      INTEGER NOT NULL,                 -- Rs paid (1 coin = Rs 1)
  txn_ref     TEXT NOT NULL DEFAULT '',         -- UTR / transaction reference
  screenshot  TEXT NOT NULL DEFAULT '',         -- compressed base64 data URL
  status      TEXT NOT NULL DEFAULT 'pending',  -- pending | approved | rejected
  coins_added INTEGER NOT NULL DEFAULT 0,
  note        TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  processed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_deposits_user ON deposits(user_id);
CREATE INDEX IF NOT EXISTS idx_deposits_status ON deposits(status);

CREATE TABLE IF NOT EXISTS withdrawals (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL,
  username       TEXT NOT NULL DEFAULT '',
  name           TEXT NOT NULL DEFAULT '',
  amount         INTEGER NOT NULL,              -- coins held from wallet
  method         TEXT NOT NULL DEFAULT 'upi',   -- 'upi' | 'bank'
  account_name   TEXT NOT NULL DEFAULT '',
  upi_id         TEXT NOT NULL DEFAULT '',
  account_number TEXT NOT NULL DEFAULT '',
  ifsc           TEXT NOT NULL DEFAULT '',
  bank_name      TEXT NOT NULL DEFAULT '',
  status         TEXT NOT NULL DEFAULT 'pending', -- pending | approved | rejected
  note           TEXT NOT NULL DEFAULT '',
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  processed_at   TEXT
);
CREATE INDEX IF NOT EXISTS idx_withdrawals_user ON withdrawals(user_id);
CREATE INDEX IF NOT EXISTS idx_withdrawals_status ON withdrawals(status);

-- One row per bet. Instant games (toss / dice) settle immediately.
-- Match bets stay 'pending' until the owner records the real toss result.
CREATE TABLE IF NOT EXISTS bets (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL,
  username      TEXT NOT NULL DEFAULT '',
  game          TEXT NOT NULL,                  -- 'toss' | 'dice' | 'match'
  game_name     TEXT NOT NULL DEFAULT '',
  match_id      TEXT,
  choice        TEXT NOT NULL DEFAULT '',       -- 'heads' | 'tails' | '1'..'6' | match: 'a' | 'b'
  choice_label  TEXT NOT NULL DEFAULT '',
  result        TEXT,                           -- same values as choice, or 'cancelled'
  result_label  TEXT,
  amount        INTEGER NOT NULL,
  payout        REAL NOT NULL DEFAULT 0,
  win           INTEGER,                        -- 1 won | 0 lost | NULL pending
  status        TEXT NOT NULL DEFAULT 'pending',-- pending | won | lost | cancelled
  balance_after INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  settled_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_bets_user ON bets(user_id);
CREATE INDEX IF NOT EXISTS idx_bets_match ON bets(match_id);

-- Real matches players can toss-bet on (the actual pre-match coin toss).
CREATE TABLE IF NOT EXISTS matches (
  id         TEXT PRIMARY KEY,
  team_a     TEXT NOT NULL,
  team_b     TEXT NOT NULL,
  toss_time  TEXT NOT NULL DEFAULT '',          -- free text / ISO date shown to players
  note       TEXT NOT NULL DEFAULT '',
  status     TEXT NOT NULL DEFAULT 'upcoming',  -- upcoming | finished | cancelled
  result     TEXT,                              -- toss winner: 'a' (team_a) | 'b' (team_b)
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  settled_at TEXT
);

-- Owner-uploaded team logos, shared by every match of that team
CREATE TABLE IF NOT EXISTS team_logos (
  team    TEXT PRIMARY KEY,   -- lower-case team name
  logo    TEXT NOT NULL,      -- small base64 data URL
  version TEXT NOT NULL
);

-- Manual owner balance adjustments (audit trail).
CREATE TABLE IF NOT EXISTS adjustments (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL,
  username      TEXT NOT NULL DEFAULT '',
  delta         INTEGER NOT NULL,
  balance_after INTEGER NOT NULL DEFAULT 0,
  note          TEXT NOT NULL DEFAULT '',
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ------------------------------------------------------------
-- Account security (separate table so `npm run db:init` stays re-runnable)
--   withdraw_pass : PBKDF2 record of the player's WITHDRAWAL password
--   rules_version : last version of the platform rules the player accepted
--   payout_key    : the single payout account (UPI / bank) locked to this player
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_security (
  user_id           TEXT PRIMARY KEY,
  withdraw_pass     TEXT NOT NULL DEFAULT '',
  rules_version     INTEGER NOT NULL DEFAULT 0,
  rules_accepted_at TEXT,
  rules_country     TEXT NOT NULL DEFAULT '',
  wd_fails          INTEGER NOT NULL DEFAULT 0,
  wd_locked_until   TEXT,
  payout_key        TEXT NOT NULL DEFAULT '',
  payout_label      TEXT NOT NULL DEFAULT ''
);
-- one payout account can belong to only ONE player (no account sharing)
CREATE UNIQUE INDEX IF NOT EXISTS idx_sec_payout ON user_security(payout_key) WHERE payout_key != '';

-- Safety limits a player sets for themselves (Account page)
CREATE TABLE IF NOT EXISTS player_limits (
  user_id       TEXT PRIMARY KEY,
  loss_limit    INTEGER NOT NULL DEFAULT 0,  -- max net loss per 24 h, 0 = none
  next_limit    INTEGER,                     -- a raised limit waiting out its 24 h delay
  next_limit_at TEXT,
  break_until   TEXT                         -- no bets or deposits before this time
);

-- The account the player says they PAID FROM (owner compares it with the payout account)
CREATE TABLE IF NOT EXISTS deposit_extra (
  deposit_id    TEXT PRIMARY KEY,
  payer_account TEXT NOT NULL DEFAULT ''
);

-- Generic fixed-window rate limiter (per IP / per user / per action)
CREATE TABLE IF NOT EXISTS rate_limits (
  key      TEXT PRIMARY KEY,
  count    INTEGER NOT NULL DEFAULT 0,
  reset_at INTEGER NOT NULL
);

-- Security audit trail (logins, resets, approvals, bans, settings changes)
CREATE TABLE IF NOT EXISTS audit_log (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  at     TEXT NOT NULL DEFAULT (datetime('now')),
  actor  TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  ip     TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at);

-- Platform settings as key/value (see defaults below).
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);

INSERT OR IGNORE INTO settings (key, value) VALUES
  ('siteName',    'TossKing'),
  ('upiId',       'tossking@ybl'),
  ('upiName',     'TossKing Games'),
  ('upiNumber',   '98765 43210'),
  ('supportNote', 'Pay the exact amount to the UPI ID above, then submit this form with the payment screenshot. The owner verifies every payment manually and credits coins to your wallet.'),
  ('minDeposit',  '100'),
  ('minWithdraw', '200'),
  ('maxWithdraw', '50000'),
  ('minBet',      '10'),
  ('maxBet',      '5000'),
  ('payoutRate',  '95'),
  ('blockedCountries', ''),
  ('allowedCountries', '');
