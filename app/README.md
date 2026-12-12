# TossKing — Frontend (React + Vite)

React 18 + Vite 5 + React Router 6 user & owner panels for the TossKing
toss-betting platform.

## Modes

| Mode  | When                                 | Data storage                            |
| ----- | ------------------------------------ | --------------------------------------- |
| demo  | `npm run dev` (no `VITE_API_URL`)    | browser localStorage — zero setup       |
| cloud | `VITE_API_URL` set (prod / dev:cloud) | Cloudflare D1 via the Worker API       |

The data layer (`src/store/db.js`) is dual-mode: pages read one reactive
snapshot (`useDB()`) and call the same action functions in both modes.

## Commands

```bash
npm install
npm run dev         # demo mode, http://localhost:3000
npm run dev:cloud   # same UI, talks to `wrangler dev` on :8787 (see .env.cloud)
npm run build       # production build -> dist/ (used by Vercel/Pages)
```

## Demo accounts (demo mode only)

- Owner panel: `owner` / `Owner@123`
- Player (1,000 coins): `demo` / `demo123`

In cloud mode the very first owner account is created on the login page
("First-time owner setup") using the `BOOTSTRAP_SECRET` configured on the
Worker — see `../DEPLOY.md`.

## Pages

- User: Play (Coin Toss / Lucky Dice), **Matches (real-match toss betting)**,
  Deposit (pay + screenshot), Withdraw (validated amount), History, Account.
- Owner: Dashboard (all balances & P/L), Users & Balances (temp ID/pass),
  **Real Matches (list / settle / cancel)**, Deposits (screenshot approvals),
  Withdrawals (payout / refund), All Bets, Settings (UPI details, limits,
  payout rate).

Deployment (Vercel + Cloudflare Worker + D1): see `../DEPLOY.md`.
