# Migrating Telexpense from Vercel + Supabase to Railway

## 1. Provision Railway services

1. Create a Railway project and add a **PostgreSQL** service.
2. Add a web service pointing to this repository (Railway auto-detects `Dockerfile` and `railway.toml`).
3. Set environment variables on the web service:
   - `DATABASE_URL`: reference `${{Postgres.DATABASE_URL}}`
   - `API_KEY`: generate a random secret (`openssl rand -hex 32`)
   - `OWNER_USER_ID`: your numeric Telegram user ID (from your `users` table)
   - `TELEGRAM_BOT_TOKEN`: existing bot token
   - `APP_BASE_URL`: `https://<your-service>.up.railway.app`
   - `CRON_SECRET`: random secret if you schedule `/api/jobs/recurring`
   - `BUDGET_WARNING_RATIO`: `0.8` (optional)

## 2. Migrate existing data from Supabase

Grab the direct Postgres connection string from Supabase (**Project Settings -> Database -> Connection string -> URI**) and the public connection string from Railway Postgres (**Postgres -> Variables -> `DATABASE_PUBLIC_URL`**).

1. Apply the clean schema to Railway Postgres:
   ```bash
   DATABASE_URL="$RAILWAY_DATABASE_PUBLIC_URL" npm run db:migrate
   ```

2. Dump only the `public` schema data from Supabase:
   ```bash
   pg_dump "$SUPABASE_DB_URL" \
     --schema=public \
     --data-only \
     --no-owner \
     --no-privileges \
     --disable-triggers \
     > telexpense-data.sql
   ```

3. Restore into Railway Postgres:
   ```bash
   psql "$RAILWAY_DATABASE_PUBLIC_URL" -v ON_ERROR_STOP=1 -f telexpense-data.sql
   ```

4. Advance identity sequences so new inserts do not collide with restored IDs:
   ```bash
   psql "$RAILWAY_DATABASE_PUBLIC_URL" -c "
   select setval(pg_get_serial_sequence('public.accounts', 'id'), coalesce(max(id), 1)) from public.accounts;
   select setval(pg_get_serial_sequence('public.categories', 'id'), coalesce(max(id), 1)) from public.categories;
   select setval(pg_get_serial_sequence('public.subcategories', 'id'), coalesce(max(id), 1)) from public.subcategories;
   select setval(pg_get_serial_sequence('public.transactions', 'id'), coalesce(max(id), 1)) from public.transactions;
   select setval(pg_get_serial_sequence('public.budgets', 'id'), coalesce(max(id), 1)) from public.budgets;
   select setval(pg_get_serial_sequence('public.portfolio_snapshots', 'id'), coalesce(max(id), 1)) from public.portfolio_snapshots;
   select setval(pg_get_serial_sequence('public.recurring_rules', 'id'), coalesce(max(id), 1)) from public.recurring_rules;
   select setval(pg_get_serial_sequence('public.recurring_rule_runs', 'id'), coalesce(max(id), 1)) from public.recurring_rule_runs;
   "
   ```

5. Delete `telexpense-data.sql` after verifying balances in the Railway PWA.

## 3. Re-point the Telegram webhook

```bash
curl -X POST "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/setWebhook" \
  -H "Content-Type: application/json" \
  -d "{\"url\":\"https://<your-service>.up.railway.app/api/telegram/webhook\"}"
```

## 4. Install the PWA on iOS

1. Open `https://<your-service>.up.railway.app` in Safari on iPhone.
2. Tap **Share -> Add to Home Screen**.
3. Open the installed app and paste your `API_KEY` once to unlock.
4. Set up Apple Pay and Quick Log shortcuts using `docs/ios-shortcuts.md`.
