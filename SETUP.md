# Le Verre Inachevé — Setup Guide

Complete beginner-friendly setup instructions for the **Le Verre Inachevé** Café & Order Management dashboard and Telegram Bot ordering system.

Everything runs on **Supabase** (PostgreSQL, Auth, Edge Functions on Deno) and a **React + Vite** frontend. No Node.js/Express server or paid AI API is required.

---

## 1. Create a Supabase Project

1. Go to [https://supabase.com](https://supabase.com) and create a new free project.
2. Once the database finishes provisioning, open **Project Settings → API** and copy:
   - **Project URL** (`https://<project-ref>.supabase.co`)
   - **anon public key**

---

## 2. Configure the Database Schema & Seed Data

1. In your Supabase Dashboard, open **SQL Editor → New Query**.
2. Copy the entire contents of `supabase/migrations/001_init.sql` and paste it into the editor.
3. Click **Run**.

This creates:
- Tables: `admins`, `projects`, `products`, `stock_movements`, `customers`, `orders`, `order_items`, `shop_settings`, `bot_sessions`
- Sequential order code generator (`ORD-001`, `ORD-002`, ...)
- Helper function `is_admin()`
- Atomic RPCs:
  - `adjust_product_stock` (admin-only Stock In / Stock Out with audit log)
  - `place_telegram_order` (`service_role`-only atomic stock validation, deduction, server-side pricing, order creation)
  - `cancel_order_and_restore_stock` (admin-only atomic cancellation and stock restoration)
- Indexes and Row Level Security (RLS) policies on every table
- Seed data: 1 flagship café project, 8 signature café products (2 intentionally low-stock to demonstrate alerts), opening stock movements, and default `shop_settings`

---

## 3. Create Your First Admin User

Public sign-up is intentionally disabled in the web app.

1. In Supabase Dashboard, go to **Authentication → Users → Add User → Create new user**.
2. Enter your admin **email** and a strong **password**, check **Auto Confirm User**, and click **Create user**.
3. Copy the newly created user's **UUID** (`id`).
4. Open **SQL Editor → New Query** and run (replace the placeholders):

```sql
insert into public.admins (user_id, email)
values ('PASTE-USER-UUID-HERE', 'your-admin@example.com');
```

Only users present in `public.admins` can access the dashboard or invoke admin Edge Functions.

---

## 4. Create a Telegram Bot with BotFather

1. Open Telegram and search for **@BotFather**.
2. Send `/newbot` and follow the prompts to name your bot (for example: `Le Verre Inachevé`).
3. Copy the **HTTP API Bot Token** BotFather gives you.
4. Optional — register the bot command menu by sending `/setcommands` to @BotFather and pasting:

```text
menu - Browse drinks and add items to cart
cart - View your cart and place an order
orders - Check your recent order statuses
myid - Show your Telegram Chat ID for owner setup
help - Show ordering instructions
```

---

## 5. Deploy Supabase Edge Functions & Secrets

Install the Supabase CLI if you do not have it yet (`npm install -g supabase`), then run from the project root:

```bash
supabase login
supabase link --project-ref <your-project-ref>
```

Generate a random webhook secret string (for example using `openssl rand -hex 24`) and set your Edge Function secrets:

```bash
supabase secrets set TELEGRAM_BOT_TOKEN="<your-botfather-token>"
supabase secrets set TELEGRAM_WEBHOOK_SECRET="<your-random-secret>"
```

(`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided automatically by Supabase to Edge Functions.)

Deploy all three Edge Functions:

```bash
supabase functions deploy telegram-webhook --no-verify-jwt
supabase functions deploy admin-notify
supabase functions deploy order-status-notify
```

*(Note: `supabase/config.toml` already configures `verify_jwt = false` only for `telegram-webhook`, which verifies Telegram's `X-Telegram-Bot-Api-Secret-Token` header.)*

---

## 6. Register the Telegram Webhook

Run this command (replacing `<YOUR_BOT_TOKEN>`, `<your-project-ref>`, and `<YOUR_TELEGRAM_WEBHOOK_SECRET>`):

```bash
curl -X POST "https://api.telegram.org/bot<YOUR_BOT_TOKEN>/setWebhook" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://<your-project-ref>.supabase.co/functions/v1/telegram-webhook",
    "secret_token": "<YOUR_TELEGRAM_WEBHOOK_SECRET>"
  }'
```

Expected response: `{"ok":true,"result":true,"description":"Webhook was set"}`.

---

## 7. Run the Web Dashboard Locally

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Fill in your Supabase values:
   ```env
   VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<your-anon-public-key>
   ```
3. Install dependencies and start the app:
   ```bash
   npm install
   npm run dev
   ```
4. Open the local URL shown in your terminal and sign in at `/login` with the admin account from Step 3.

---

## 8. Connect Owner Notifications & Test End-to-End

1. Message your Telegram bot with `/myid` — it replies with your numeric Telegram Chat ID.
2. In the dashboard, open **Settings**, paste that number into **Owner Telegram Chat ID**, adjust currency / low-stock threshold if needed, and click **Save Settings**.
3. Click **Test Owner Notification** to confirm `admin-notify` delivers a message to your Telegram.
4. On Telegram, send `/menu` to your bot, add items to your cart, and place an order.
5. Verify:
   - You receive both the **customer confirmation** and **owner order alert** in Telegram.
   - Product stock decreases automatically in **Products & Stock** with an `Order Deduction` movement log.
   - Changing the order status in **Orders** triggers a Telegram update to the customer via `order-status-notify`.
   - Clicking **Cancel** on an order atomically restores stock via `cancel_order_and_restore_stock` and logs `Order Restored`.

---

## Troubleshooting

- **"Supabase is not configured" screen**: Confirm `.env` exists at the project root with non-empty `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, then restart `npm run dev`.
- **"Access Denied — Admin account required"**: Ensure the user's `id` from **Authentication → Users** is inserted into `public.admins`.
- **Telegram bot does not reply**: Verify `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET` match between `supabase secrets list` and your `setWebhook` call. Check logs via `supabase functions logs telegram-webhook`.
- **CORS or notification errors in dashboard**: Confirm `admin-notify` and `order-status-notify` are deployed and `TELEGRAM_BOT_TOKEN` is set in Edge Function secrets.
