# Tournée Boucle — Setup & Deployment Guide

Follow these steps in order to connect your **Master Google Sheet**, **6:00 PM Gmail Automation**, **`ntfy.sh` Push Alerts**, and **GitHub Pages Android PWA**.

---

## Step 1: Create the Master Google Sheet & Deploy Apps Script

1. Create a new Google Sheet named **`Tournée Boucle — Master`**.
2. Open **Extensions → Apps Script**.
3. Delete any default code in `Code.gs` and paste the full contents of [`gas/Code.gs`](./gas/Code.gs).
4. In `CONFIG.NTFY_TOPIC` (near the top of `Code.gs`), replace `'REPLACE_WITH_YOUR_PRIVATE_NTFY_TOPIC'` with your own private topic name (for example, `'touseef-boucle-8492'`).
5. Save (`Ctrl+S`), then select **`setupMasterSheet`** in the function dropdown and click **Run** (grant permissions when prompted).
   - This automatically creates all 4 tabs (`Clients`, `Messages_Log`, `Daily_Logs`, `Mag_Status`) with the exact headers and no merged cells.
6. Import your generated `Clients_Master_Import.csv` into the **`Clients`** tab (**File → Import → Upload → Replace current sheet**).
7. Deploy the Web App:
   - Click **Deploy → New deployment → Web app**.
   - **Execute as:** `Me`
   - **Who has access:** `Anyone`
   - Click **Deploy** and copy the **`https://script.google.com/macros/s/.../exec`** URL.

---

## Step 2: Enable `ntfy.sh` Push Notifications on Android

1. Install the free **ntfy** app from Google Play.
2. Tap **+** and subscribe to the exact private topic name you put in `CONFIG.NTFY_TOPIC`.

---

## Step 3: Enable the Daily 6:00 PM Gmail Trigger

In the Apps Script editor:
1. Select **`installDailyTrigger`** from the function dropdown and click **Run**.
   - This creates a daily **6:00 PM – 7:00 PM (`Europe/Paris`)** trigger for `parseDailyEmail()`.
2. To test email parsing anytime without waiting for 6:00 PM, paste a sample email body into `testParseEmailText(...)` and run it.

---

## Step 4: Turn On GitHub Pages & Install on Android

1. In GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch → `main` / `/ (root)` → Save**.
2. Open `https://touseefhassan28.github.io/tournee-boucle-app/` in **Chrome on Android**.
3. Tap the **⚙ Settings** icon in the app, paste your Apps Script Web App URL, and tap **Save & Sync**.
4. In Chrome, tap **⋮ → Add to Home screen / Install app**.
