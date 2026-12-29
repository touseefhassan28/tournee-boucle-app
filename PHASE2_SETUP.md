# Tournée Boucle — Phase 2 Setup Guide (Supabase + MapLibre + Gmail Relay)

Phase 2 lives on the **`phase2`** branch so your Phase 1 Google Sheets app on **`main`** stays 100% untouched during parallel testing.

---

## 1. Supabase Authentication Setup (One-Time)
In your Supabase Dashboard (**Authentication → Providers** and **Authentication → URL Configuration**):

1. **Site URL:** Set to your Phase 2 preview/production URL (e.g., `https://tournee-boucle-phase2.pages.dev` or your custom static host).
2. **Redirect URLs:** Add your Phase 2 URL (and `http://localhost:*` if testing locally).
3. **Email Provider:** Ensure **Email** (Magic Link / OTP) is enabled.
4. **Google Provider (Optional):** Enable Google in **Authentication → Providers → Google** and paste your Google Cloud OAuth Client ID & Secret.

> **Security check:** `config.js` contains ONLY your public `SUPABASE_URL` and `SUPABASE_ANON_KEY` (`sb_publishable_...`). Never commit a `service_role` / `sb_secret_...` key to Git.

---

## 2. Hosting `phase2` Alongside Phase 1 (1-Week Parallel Test)
GitHub Pages only deploys one branch at a time (`main`). To test Phase 2 on your phone for 1 week while keeping Phase 1 live:

- Connect this GitHub repo to **Cloudflare Pages** (free) or **Netlify** (free) and select branch **`phase2`** (build command: *none*, output directory: `.`).
- Add that HTTPS URL to Supabase **Authentication → URL Configuration → Redirect URLs**.
- Install the Phase 2 PWA on your phone alongside Phase 1.

---

## 3. Create Your Route & Import Your CSV
1. Open the Phase 2 PWA and sign in with **Google** or **Email Magic Link**.
2. Go to **Settings → Create New Route**:
   - Name: `Tournée Boucle`
   - Depot Tour Codes: `BESANCON CENTRE - BOUCLE, BESANCON BATTANT, BESANCON MAIRIE LISTE`
   - Tap **Create Route** — this creates your route and assigns you as `owner` automatically.
3. In **Settings → Active Route**, tap **Import CSV**:
   - Select your local `Clients_Master_Import.csv` (never pushed to GitHub).
   - Verify column mapping and check **Batch geocode addresses via Géoplateforme** so all stops appear immediately on the **Navigate** map.
   - Tap **Import Clients**.

---

## 4. Gmail Relay Setup (`gas/RelayToSupabase.gs`)
1. Sign into the relay Gmail account (`jack.thomson2801@gmail.com`) and open [script.google.com](https://script.google.com).
2. Create a new project and paste the contents of `gas/RelayToSupabase.gs`.
3. Open **Project Settings → Script Properties** and add:
   - `SUPABASE_URL` = `https://ogmeyfxjwqkrznvrhoik.supabase.co`
   - `SUPABASE_SERVICE_ROLE_KEY` = your Supabase **service_role / secret key** (from Supabase Dashboard → Project Settings → API Keys).
4. Run `installRelayTrigger()` once and approve Gmail + external request permissions.
5. In your personal Gmail, forward `Message coiffe` emails to the **Inbound Relay Email** shown in **Settings** (`jack.thomson2801+<your-slug>@gmail.com`). Gmail's forwarding confirmation email is safely ignored by the script so you can click the confirmation link normally.

---

## 5. Weekly Automated Backup (Optional)
Copy `docs/supabase-backup.yml` into `.github/workflows/supabase-backup.yml` on GitHub (requires workflow permission) and add these repository secrets in **Settings → Secrets and variables → Actions**:
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

The workflow runs every Sunday at 03:00 UTC and stores a private 30-day archive in GitHub Actions artifacts (never committed to the public repo).

---

## 6. 1-Week Parallel Testing Checklist
- [ ] Verify daily `Message coiffe` emails update both Phase 1 (Google Sheet) and Phase 2 (Supabase).
- [ ] Confirm **Le Monde** daily updates and **Mairie** baseline count match across both apps.
- [ ] Test **Navigate** map pins, same-building grouping (independent Delivered/Missed per client), GPS auto-advance, and offline compass mode (Airplane mode).
- [ ] Test **Leave / Assign Substitute** with a second email account to verify RLS isolation and date-window access.
- [ ] Once verified for 7 days, merge `phase2` into `main`!
