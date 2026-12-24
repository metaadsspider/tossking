# Fixes applied

## Security (server/)
- **Owner-only API routes did not require login.** `on(..., { owner: true })` never set `auth`, so anyone could call
  create-user, balance adjust, approve deposit, settle match, change settings, etc. Owner routes now always require a valid session.
- Added login brute-force lock (8 wrong passwords → 10-minute lock per User ID) + expired-session cleanup. New table `login_attempts` in `schema.sql`
  (**re-run `npm run db:init`** on an existing database).

## Money / correctness (server/)
- **Lucky Dice paid 1.95x** on the server while the app advertised 5.70x. Server now uses the same per-game multiplier as the client.
- Deposit approve and withdrawal reject credited coins *before* checking status → double-click/race could credit twice. Now atomic batches (credit only while still pending).
- Match settle/cancel were not idempotent and a bet placed while the owner settled could get stuck with its stake held. Match is closed first (guarded), credits are conditional per bet, and late bets are auto-refunded.
- Instant-game payout + bet record are now one atomic batch (a failure can no longer lose a payout); settled match bets now record `balance_after`.
- `/api/state` shipped every deposit screenshot (100-200 KB each) on every 12 s poll. Screenshots are now fetched on demand (`GET /api/deposits/:id/screenshot`).

## Frontend (app/)
- **Cloud mode logged the owner in as the wrong user** (`users[0]`; the owner isn't in the users list). The server's `me` is now used.
- Logout in cloud mode now clears the session immediately (it waited for the network call).
- Refunded/pending bets were counted as losses in player History, Admin Bets margin, Dashboard house P/L and per-user stats. Only settled bets count now; "Pending" filter no longer includes refunded bets.
- Switching games on the Play page could show a stale coin/die and a wrong result modal.
- Demo "Reset all data" left a stale session; it now logs out.
- Settings: reject min bet > max bet and min withdrawal > max withdrawal.
- Double-click guards on admin approve/reject buttons; unique SVG gradient ids for the logo; PNG screenshots no longer get a black background after JPEG compression.

## Docs
- `DEPLOY.md`: `wrangler secret put … --local` doesn't exist; local dev uses `server/.dev.vars`.

Verified: `npm run build` passes, and the Worker was run locally (wrangler + D1) to test auth, dice/toss payouts, match settle/cancel, deposits, withdrawals, double-approval and the login lock.


---

# Round 2 — account setup, withdrawal password, rules, security

## New player flow (`/welcome`)
1. Log in with the temporary password → **forced** to enter the old (temporary) password + a new one.
2. **Withdrawal password** (separate from the login password, must differ from it).
3. **Rules & Terms** (all rules listed, 3 confirmations: rules, 18+, legal country/no VPN).
Until all three are done the server refuses bets, deposits and withdrawals (not only the UI).

## Rules enforced by the system
- Withdrawal needs the withdrawal password; 5 wrong tries lock withdrawals for 30 min; owner can reset it.
- **One pending withdrawal at a time** (atomic — two parallel requests create only one).
- **Same-account rule:** deposit form asks which account you paid from; withdrawals are locked to ONE payout account per player and one payout account can't belong to two players. Owner panel flags "different from deposit account" and "shared account".
- No reused UTR; screenshots must be real PNG/JPG/WebP data; max 3 pending deposits.
- **Country rule:** blocked / allowed-only country lists (Settings), enforced on login, bets, deposits, withdrawals via Cloudflare's country lookup. Owner is exempt.
- Ban (suspend) signs the player out of every device immediately; owner can add a reason.

## Security hardening
- Login: generic error (no User-ID enumeration), equal timing, per-ID lock **and** per-IP limit.
- Sessions: 256-bit tokens, stored as SHA-256 hashes, 7 days, 5 devices, other devices signed out on password change/reset. (Server logout previously did nothing — fixed.)
- Password policy (8+, letter+number, not common, not containing the User ID); owner password 10+.
- Rate limits on bets, deposits, withdrawals, password changes, bootstrap.
- Strict input validation/length limits, body-size cap (2 MB), safe integer handling, generic error messages (no internals leaked).
- API: security headers, strict CORS with `Vary: Origin`, no-store caching. Public `/api/settings` no longer exposes the payment UPI details (only logged-in players get them).
- Website: CSP, X-Frame-Options, HSTS, Referrer-Policy, Permissions-Policy via `app/vercel.json`.
- Audit log table for all sensitive actions.
- Owner balance adjustments are now relative updates (a concurrent bet can't be overwritten); owner-only routes can't target the owner account.

**IMPORTANT when updating:** keep your own `server/wrangler.toml` (it holds your D1 database id); run `npm run db:init` then `npm run deploy` in `server`, push the `app` to Vercel.

---

# Round 3 — new look, site logo, safety limits

## Owner panel
- **Logo & Settings:** upload, preview, change or remove the site logo (PNG / JPG / WebP). It appears on the login page,
  headers, menus and browser tab. Only the owner can change it (`PUT /api/logo`). SVG is refused because it can carry scripts.
- Site name now shows everywhere (it was hardcoded as "TossKing" in the headers). New: login tagline, announcement banner, support contact.
- **Activity Log** page for the existing audit table; match create / settle / cancel are now logged too.
- CSV export for players, bets, deposits and withdrawals.
- Matches: move the toss time or close betting early.

## Fair play
- **Match betting now closes automatically at toss time.** Before this, players could bet after the real toss until the owner
  recorded the result. Closed betting cannot be reopened. Matches created before this update have no timezone saved,
  so close those by hand.

## Players
- Daily loss limit (lowering is instant, raising or removing waits 24 hours) and breaks of 1 day to 6 months. Both enforced by the server.
- Match countdown, wide-screen layout with side menu, new colours and type.

**IMPORTANT when updating:** run `npm run db:init` **before** `npm run deploy` in `server` (new table `player_limits`), then push `app` to Vercel.
