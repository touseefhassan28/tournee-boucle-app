# Tournée Boucle — Setup & Deployment Guide

Follow these steps in order to connect your **Master Google Sheet**, **6:00 PM Gmail Automation**, and **GitHub Pages Android PWA** (100% free, in-app messages only — no external push service required).

---

## Step 1: Create the Master Google Sheet & Deploy Apps Script

1. Create a new Google Sheet named **`Tournée Boucle — Master`**.
2. Open **Extensions → Apps Script**.
3. Delete any default code in `Code.gs` and paste the full contents of [`gas/Code.gs`](./gas/Code.gs).
4. Save (`Ctrl+S`), then select **`setupMasterSheet`** in the function dropdown and click **Run** (grant permissions when prompted).
   - This automatically creates all 5 tabs (`Clients`, `Messages_Log`, `Daily_Logs`, `Mag_Status`, and `Config`) with the exact headers and no merged cells.
5. Review the **`Config`** tab (created automatically):
   - `tour_names`: `BESANCON CENTRE - BOUCLE, BESANCON BATTANT, BESANCON MAIRIE LISTE`
   - `sender_email`: `noreply@estrepublicain.fr`
   - *To share this app with another delivery person later, they only need to change `tour_names` (and `sender_email` if different) in the `Config` tab—no code edits needed.*
6. Import your generated `Clients_Master_Import.csv` into the **`Clients`** tab (**File → Import → Upload → Replace current sheet**).
7. Deploy the Web App:
   - Click **Deploy → New deployment → Web app**.
   - **Execute as:** `Me`
   - **Who has access:** `Anyone`
   - Click **Deploy** and copy the **`https://script.google.com/macros/s/.../exec`** URL.

---

## Step 2: Enable the Daily 6:00 PM Gmail Trigger

In the Apps Script editor:
1. Select **`installDailyTrigger`** from the function dropdown and click **Run**.
   - This creates a daily **6:00 PM – 7:00 PM (`Europe/Paris`)** trigger for `parseDailyEmail()`.
   - Deduplicated `Messages libres` (both original French and English translation) are saved to `Messages_Log` and appear in-app with an unread badge on your next sync.
2. To test email parsing anytime without waiting for 6:00 PM, paste a sample email body into `testParseEmailText(...)` and run it.

---

## Step 3: Turn On GitHub Pages & Install on Android

1. In GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch → `main` / `/ (root)` → Save**.
2. Open `https://touseefhassan28.github.io/tournee-boucle-app/` in **Chrome on Android**.
3. Tap the **⚙ Settings** icon in the app, paste your Apps Script Web App URL, choose **English** (EN + FR messages) or **Français** (FR-only messages), and tap **Save & Sync**.
4. In Chrome, tap **⋮ → Add to Home screen / Install app**.
