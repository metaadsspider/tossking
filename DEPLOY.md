# TossKing — Deployment Guide (Cloudflare D1 + Vercel)

This guide takes the site from this repo to a **live website on your own domain**.

## Architecture

```
 ┌─────────────────────────┐        ┌──────────────────────────────┐
 │  FRONTEND (React+Vite)  │  HTTPS │  API (Cloudflare Worker)     │
 │  deployed on VERCEL     │ ─────► │  deployed on CLOUDFLARE      │
 │  yourdomain.com         │        │  tossking-api.<you>.workers.dev│
 └─────────────────────────┘        └──────────────┬───────────────┘
                                                    │ binding
                                     ┌──────────────▼───────────────┐
                                     │  DATABASE (Cloudflare D1)    │
                                     │  users, wallets, bets, ...   │
                                     └──────────────────────────────┘
```

Why this split? **D1 (Cloudflare's database) can only be accessed from inside
Cloudflare Workers** — it cannot be reached from a Vercel server. So the API
runs as a tiny Worker next to the database, and the Vercel site talks to it over
HTTPS. Everything (users, wallets, deposits, withdrawals, bets, matches,
passwords) is stored in **Cloudflare D1**.

---

## Part 0 — What you need

- A **Cloudflare account** (free plan works) — dash.cloudflare.com
- A **Vercel account** (free) — vercel.com
- A **GitHub account** to hold the code (free)
- Node.js 18+ on your computer

## Part 1 — Push the project to GitHub

```bash
# inside the project root (the folder containing app/ and server/)
git init
git add -A
git commit -m "TossKing betting platform"
# create an empty repo on github.com, then:
git remote add origin https://github.com/YOUR-USERNAME/tossking.git
git push -u origin main
```

## Part 2 — Deploy the API on Cloudflare (Worker + D1)

Open a terminal in the `server/` folder.

**2.1 Install the Cloudflare tool**

```bash
cd server
npm install
npx wrangler login        # a browser opens — log in to Cloudflare
```

**2.2 Create the D1 database**

```bash
npx wrangler d1 create tossking-db
```

It prints something like:

```
database_id = "4a1b2c3d-....-....-....-............"
```

Copy that `database_id` and paste it into **`server/wrangler.toml`**
(replace `REPLACE_WITH_YOUR_D1_DATABASE_ID`).

**2.3 Create the tables in D1**

```bash
npm run db:init
```

This runs `schema.sql` against your remote D1 database (users, wallets,
deposits, withdrawals, bets, matches, settings tables + default settings).
Safe to re-run — **re-run it after updating the code** so any new tables
(e.g. `login_attempts`) are created on an existing database.

**2.4 Set the owner bootstrap secret**

```bash
npx wrangler secret put BOOTSTRAP_SECRET
# paste a long random string, e.g.:
#   tk-bootstrap-9f4c1d7e2a8b3f6e5c0d4a7b2e9f1c8d
# Save this string — you need it ONCE to create your owner account.
```

**2.5 Deploy the API**

```bash
npm run deploy
```

It prints your API URL, like:

```
https://tossking-api.YOUR-CF-SUBDOMAIN.workers.dev
```

**2.6 Test it**

Open `https://tossking-api.YOUR-CF-SUBDOMAIN.workers.dev/api/health`
— it should answer `{"ok":true,"database":"up",...}`. If `database` says
`"unavailable"`, re-check the `database_id` in `wrangler.toml` and re-run
`npm run db:init`.

**2.7 (Recommended) lock CORS to your site later**

After step 3.4 below, edit `[vars] ALLOWED_ORIGIN` in `wrangler.toml` to your
real site URL (e.g. `"https://yourdomain.com"`) and run `npm run deploy` again.

## Part 3 — Deploy the site on Vercel

**3.1 Import the repo**

1. Go to vercel.com → **Add New… → Project** → pick your GitHub repo.
2. Vercel auto-detects the project. Set:
   - **Root Directory**: `app`
   - **Framework Preset**: Vite (usually auto-selected)
   - **Build Command**: `npm run build` (default)
   - **Output Directory**: `dist` (default)
3. Under **Environment Variables** add:

   | Name           | Value                                        |
   | -------------- | -------------------------------------------- |
   | `VITE_API_URL` | `https://tossking-api.YOUR-CF-SUBDOMAIN.workers.dev` |

   (This is the API URL from step 2.5. It is baked into the build — if you
   change it later, trigger a **Redeploy**.)

4. Click **Deploy**. After ~1 minute your site is live at
   `https://YOUR-PROJECT.vercel.app`.

**3.2 First-time owner setup (one time only)**

1. Open your new site → on the Login page open **"First-time owner setup
   (create the owner account)"**.
2. Paste the **BOOTSTRAP_SECRET** from step 2.4, choose your **owner User ID**
   and a strong **password (8+ chars)** → *Create owner account*.
3. Login as that owner. You now have the full owner panel.

**3.3 Create player accounts**

Owner panel → **Users & Balances → Create user**. The system generates a
**temporary ID + password** — share it with the player (WhatsApp etc.). The
player must change the password on first login.

**3.4 Custom domain (optional)**

Vercel → your project → **Settings → Domains → Add** → enter your domain
(e.g. `bet.yourdomain.com`) → add the DNS records Vercel shows at your domain
registrar. HTTPS is automatic. Remember to update `ALLOWED_ORIGIN` in
`wrangler.toml` (step 2.7) to the final domain.

---

## Alternative: host the site on Cloudflare Pages instead of Vercel

If you prefer everything on Cloudflare:

1. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git**.
2. Pick the repo. Build settings:
   - **Root directory**: `app`
   - **Build command**: `npm run build`
   - **Output directory**: `dist`
   - **Environment variable**: `VITE_API_URL = https://tossking-api.<sub>.workers.dev`
3. Deploy → your site gets a `*.pages.dev` URL; custom domains work the same way
   (Pages project → Custom domains).

The Worker + D1 setup from Part 2 is required in either case.

---

## Adding real matches (the daily workflow)

1. Watch the real pre-match coin toss on TV/stream.
2. Owner panel → **Real Matches → Add a real match** (Team A, Team B, toss
   time). It is instantly open for betting.
3. Players open **Matches** in the app and pick the **team that wins the toss** with any
   amount (stake is held from their wallet immediately).
4. When the real toss lands, owner clicks **(team) won the toss** and
   confirms. Every pending bet on that match **settles automatically**:
   - winners: stake × 1.95 credited (the **95% payout rate**)
   - losers: the held stake is lost
   - if a match gets postponed/cancelled: **Cancel & refund** returns every
     pending stake to the wallets.

## Running locally (development)

**Demo mode (no backend, data in your browser):**

```bash
cd app
npm install
npm run dev           # http://localhost:3000
# demo accounts: owner / Owner@123  and  demo / demo123
```

**Real D1 mode locally:**

```bash
# terminal 1 — API on a local D1 copy:
cd server
npm install
npm run db:init:local                       # create tables in the local DB
echo 'BOOTSTRAP_SECRET=local-test-secret' > .dev.vars   # local-only secret (git-ignored)
npm run dev                                 # API on http://localhost:8787

# terminal 2 — frontend talking to it:
cd app
npm run dev:cloud                           # Vite proxies /api -> :8787
```

Then use the login page's "First-time owner setup" with your local secret.

## Security & operations notes

- Passwords are PBKDF2-hashed in D1; sessions are bearer tokens with 30-day
  expiry; all balance changes are guarded atomic SQL updates.
- Deposit screenshots are compressed client-side (~100-200 KB) and stored in D1.
- Back up the database anytime:
  `npx wrangler d1 export tossking-db --remote --output backup.sql`
- The Worker is the only thing that can touch D1 — never put database
  credentials in the frontend.
- **Legal reminder:** the app enforces an 18+ / "betting is legal where you
  live" gate and full Terms & Conditions, but as the operator you are still
  responsible for licensing and compliance in every jurisdiction you serve.


---

## Security checklist (do this before real players use the site)

1. **Re-run the database setup and redeploy** after every update (new tables are added safely):
   ```
   cd server
   npm run db:init
   npm run deploy
   ```
2. **Lock the API to your website.** In `server/wrangler.toml` change
   `ALLOWED_ORIGIN = "*"` to your real site, e.g. `ALLOWED_ORIGIN = "https://your-site.vercel.app"`, then `npm run deploy`.
3. **Use a long owner password** (10+ characters, letters + numbers). The owner login is the one account that can move money.
4. **Country rule:** Owner panel → Settings → *Country rule* (blocked countries / allowed-only countries, 2-letter codes). It is enforced on the server using Cloudflare's own country lookup.
5. **Cloudflare dashboard (recommended):** turn on *Bot Fight Mode* and, on your domain, add a WAF rate-limit rule for `/api/login`.
6. **Audit trail:** every login, password change, reset, approval, ban and settings change is stored in the `audit_log` table.
   View it with: `npx wrangler d1 execute tossking-db --remote --command "SELECT * FROM audit_log ORDER BY id DESC LIMIT 50"`
7. If you change the rules text, bump `RULES_VERSION` in **both** `server/src/index.js` and `app/src/store/db.js`; every player then has to accept the rules again.

### What the platform enforces
| Rule | Where it is enforced |
|---|---|
| New player must replace the temporary password, set a withdrawal password and accept the rules before playing / depositing / withdrawing | Server (`SETUP_REQUIRED`) + `/welcome` page |
| Withdrawal password on every withdrawal; 5 wrong tries = 30-minute lock | Server |
| Only ONE pending withdrawal at a time (atomic, race-safe) | Server |
| Withdrawals only to ONE locked payout account per player; one payout account per player | Server |
| Deposit must state the account paid from; same UTR can't be used twice; image-only proofs | Server |
| Owner sees "same account as deposit" and "account shared with another player" warnings | Owner panel |
| Brute-force: 8 wrong passwords lock an ID for 10 min; 30 logins / 10 min per IP; per-user limits on bets, deposits, withdrawals, password changes | Server |
| Sessions: 256-bit random tokens stored hashed, 7-day expiry, max 5 devices, all other devices signed out on password change, banned users signed out instantly | Server |
| Security headers (CSP, no framing, nosniff, HSTS…) on the website and the API | Vercel + Worker |
