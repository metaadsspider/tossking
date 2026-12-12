# TossKing — Toss Betting Platform

A complete toss-betting website with an **Owner panel** and a **User panel**:

- **Deposits:** players pay via UPI and submit a payment screenshot; the owner verifies and credits coins (1 coin = ₹1) manually.
- **Accounts:** the owner creates players with a **temporary ID + password**; players must change the password on first login.
- **Betting:** Coin Toss, Lucky Dice and **real-match toss betting** — every bet settles automatically at the **95% payout rate** (win = stake × 1.95, loss = stake deducted).
- **Withdrawals:** amount + UPI/bank details, validated against the wallet ("you don't have enough coins — enter an appropriate amount"), coins held until the owner pays out; rejection auto-refunds.
- **Owner visibility:** every wallet balance, every deposit, withdrawal and bet, plus house P/L stats.
- **Legal:** login-gated 18+ / jurisdiction declaration and full Terms & Conditions (legal jurisdictions only).

## Storage & deployment

- **Production:** all data lives in **Cloudflare D1** (users, wallets, bets, matches, settings). The API is a **Cloudflare Worker** (`server/`), the site is deployed on **Vercel** (`app/`).
- **Demo/preview:** with no `VITE_API_URL` set, the app runs standalone with browser localStorage (zero setup).

Full step-by-step deployment process (D1 → Worker → Vercel → domain): **[DEPLOY.md](DEPLOY.md)**

## Repository layout

```
app/      React 18 + Vite 5 frontend (user + owner panels)
server/   Cloudflare Worker API + D1 schema (schema.sql)
DEPLOY.md deployment guide (Cloudflare + Vercel)
```

## Quick start (demo mode)

```bash
cd app
npm install
npm run dev        # http://localhost:3000
```

Demo accounts: `owner / Owner@123` · `demo / demo123` (1,000 coins).

## Real matches workflow

Owner lists a real match (Owner → Real Matches) → players bet on **HEADS/TAILS**
of the actual pre-match coin toss → owner records the real result → all pending
bets settle automatically at stake × 1.95. Postponed match? **Cancel & refund**
returns every pending stake.
