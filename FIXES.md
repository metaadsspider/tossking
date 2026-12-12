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
