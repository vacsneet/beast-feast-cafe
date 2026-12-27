# Beast Feast Café — Operations, Ledger & Inventory Platform

A mobile-first, Light Mode (Deep Purple & Warm Beige) web app built with **Next.js (App Router)** and **Neon PostgreSQL**, ready to push to **GitHub** and deploy on **Vercel**.

## Features

- **4-Digit PIN Login (Server-Verified RBAC):**
  - Default temporary PINs (change immediately inside **Settings** after first login):
    - **Owner:** `2026`
    - **Cafe Associate (Staff):** `1234`
  - PINs are hashed with salted `crypto.scryptSync` and validated server-side against `app_users`.
- **Owner ↔ Cafe Offset Ledger (Owner Only):**
  - Tracks `Personal → Cafe` vs `Cafe → Personal` with live Net Balance.
  - Pre-seeded with `Personal Account` and `Business Account`, plus inline **+ Add Account**.
- **Daily Petty Cash:**
  - Live autocomplete from past items with last-paid-price hint and IST date picker.
  - **Cafe Associate** sees today's entries only; **Owner** sees full history with search, date filters, edit, and delete.
- **Inventory & Audit Log:**
  - Both roles can log manual **Add Stock**, **Remove**, and **Wastage**.
  - Every change updates `inventory_master.current_stock` and appends to `stock_movements`.
  - **Owner** manages raw ingredients, units, reorder levels, low-stock alerts, and audit log.
- **POS & Zomato Sales Upload (Owner Only):**
  - Auto-detects filename prefixes: `item-report*` (POS `.xlsx`/`.csv`) and `Item Sales*` (Zomato `.csv`).
  - Handles POS refunds (`Items Sold − Items Returned/Refunded Qty`) and Zomato `"-" → 0` + `Metric == "Item quantity sold"`.
  - **Safety Guards:** Duplicate file/date warnings, mandatory negative-stock confirmation modal prior to committing, and post-commit 1-click recipe linking for unmapped items.
  - Includes the **Momos averaging rule** (default `6.5 pcs/plate` for Zomato momo items, editable in Recipes).

## Local Development

```bash
npm install
npm run db:init   # Creates tables & seeds default users/accounts (safe to re-run)
npm run dev       # Open http://localhost:3000
```

Make sure `.env.local` contains (never commit this file):

```env
DATABASE_URL="postgresql://USER:PASSWORD@HOST/neondb?sslmode=require"
SESSION_SECRET="your-random-hex-secret"
```

## Deploy to GitHub & Vercel

1. **Push to GitHub** (`.env.local` and `neon.env` are already ignored by `.gitignore`):
   ```bash
   git init
   git add .
   git commit -m "Initial Beast Feast Café app"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<your-repo>.git
   git push -u origin main
   ```
2. **Import into Vercel:**
   - Go to [vercel.com/new](https://vercel.com/new) and import your GitHub repository.
   - Framework Preset will auto-detect **Next.js**.
   - Under **Environment Variables**, add:
     - `DATABASE_URL` — your Neon PostgreSQL connection string ending with `?sslmode=require`
     - `SESSION_SECRET` — any long random string (e.g. from `openssl rand -hex 32`)
   - Click **Deploy**.
3. **First Login:**
   - Sign in with Owner PIN `2026`.
   - Go to **Settings** and change both the **Owner** and **Cafe Associate** PINs.

## Database Schema

Full SQL schema lives in [`sql/schema.sql`](./sql/schema.sql).
# beast-feast-cafe
