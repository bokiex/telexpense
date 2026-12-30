# Telexpense

Telexpense is a personal finance tracker for SGD. Use the installable web dashboard to review transactions, set budgets, and manage accounts. Log transactions in the dashboard, message the Telegram bot, or use iOS Shortcuts to capture Apple Pay transactions and quick entries.

The dashboard, JSON API, and Telegram webhook run in one Next.js 15 and React 19 app. Railway runs the app in a Docker container and hosts its PostgreSQL database. The dashboard opens in a regular browser and no longer requires Telegram Mini App sign-in.

## Run locally

1. Install Node.js 22 and start a PostgreSQL instance. Create a database for Telexpense, such as `telexpense`.
2. Install dependencies and copy the environment template:

   ```bash
   npm ci
   cp .env.example .env.local
   ```

3. Set `DATABASE_URL`, `API_KEY`, and `OWNER_USER_ID` in `.env.local`. Apply the schema, then start Next.js:

   ```bash
   node --env-file=.env.local db/migrate.mjs
   npm run dev
   ```

4. Open [http://localhost:3000](http://localhost:3000), enter `API_KEY`, and add an account in **Accounts** and categories in **Budget** before logging transactions.

The migration script reads `DATABASE_URL` from its process environment. If the variable is already exported, use `npm run db:migrate` instead of passing an env file.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string. Use the Railway Postgres service reference in production. |
| `API_KEY` | Shared secret for the dashboard and Shortcuts. Generate a long, random value. |
| `OWNER_USER_ID` | Positive numeric Telegram user ID that owns the data accessed with `API_KEY`. |
| `TELEGRAM_BOT_TOKEN` | BotFather token for bot replies and Shortcut notifications. Only needed for Telegram integration. |
| `APP_BASE_URL` | Public HTTPS origin for webhook setup and dashboard links in bot replies. The bot falls back to `RAILWAY_PUBLIC_DOMAIN` for dashboard links. |
| `BUDGET_WARNING_RATIO` | Optional budget warning threshold. Defaults to `0.8`. |
| `CRON_SECRET` | Separate bearer secret for the recurring job. Set it if you schedule the job. |

Dashboard and Shortcut requests send `X-API-Key`. The server scopes them to `OWNER_USER_ID`; callers do not choose a user ID. The dashboard remembers the key in that browser's local storage. Keep `.env.local` and real credentials out of Git.

## Deploy on Railway

1. Create a Railway project with a PostgreSQL service and a web service connected to this repository.
2. Set the web service variables. If the database service is named `Postgres`, set `DATABASE_URL` to `${{Postgres.DATABASE_URL}}`. Set `APP_BASE_URL` to the web service's public HTTPS origin.
3. Deploy. [`railway.toml`](railway.toml) selects the [`Dockerfile`](Dockerfile), which applies the re-runnable [`db/schema.sql`](db/schema.sql) before starting the app. Railway checks `/api/health`, which returns `{"ok":true}` when the app can reach PostgreSQL.
4. Open the deployed dashboard and unlock it with `API_KEY`. On iOS, open it in Safari, choose **Share > Add to Home Screen**, then open and unlock the installed app.

For an existing Supabase database, see the [Railway migration guide](docs/railway-migration.md) for data transfer and webhook cutover. Use `db/schema.sql` for the active app, not the old Supabase schema.

Opening the current month's dashboard processes due recurring rules for the owner without creating duplicates. To process them even when nobody opens the dashboard, configure a scheduler to call `GET /api/jobs/recurring` daily with `Authorization: Bearer $CRON_SECRET`. The job processes the current UTC month across users. The web service does not schedule it automatically.

## Connect Telegram

Create a bot with BotFather and set `TELEGRAM_BOT_TOKEN` on the web service. Once `/api/health` succeeds, export `TELEGRAM_BOT_TOKEN` and `APP_BASE_URL` in your shell and register the webhook:

```bash
curl -fsS -X POST "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/setWebhook" \
  --data-urlencode "url=${APP_BASE_URL}/api/telegram/webhook"
```

Send `/start` in a private chat with the bot. It initializes your Telegram user and replies with an **Open dashboard** link. No Mini App registration is required. If updates do not arrive, check `result.url` in Telegram's `getWebhookInfo` response and review the Railway web service logs.

### Message formats

```text
4.20 lunch
4.20 lunch @debit card
/income 5000 salary
food, debit card, lunch, 4.20
income, salary, debit card, paycheck, 5000
/budget food 300
/budget transport 120 2026-06
```

The short expense form is `amount subcategory`. It infers the parent category and reuses your last-used active account unless you specify `@account`. The bot offers choices when a match is missing or ambiguous. Selections expire after 15 minutes. Confirmations include **Edit** and **Undo** actions. `/budget` sets a monthly parent-category budget; use the dashboard for theme and subcategory targets. Use the dashboard for investment transfers too.

To add the command menu, send `/setcommands` to BotFather and paste:

```text
start - Show usage instructions
income - Record income
budget - Set a monthly budget
```

## Connect iOS Shortcuts

Follow the [iOS Shortcuts setup guide](docs/ios-shortcuts.md) to log Apple Pay transactions or create a quick-log shortcut. Both send transactions to `POST /api/shortcuts/transactions` with `X-API-Key`. Interactive shortcuts can fetch active accounts and categories from `GET /api/shortcuts/options`. When Telegram notifications are enabled, the bot sends a confirmation with **Edit** and **Undo**. Set `"notify": false` in the request body to skip it.

## Dashboard behavior

- **Home** shows monthly spending, budget progress, and recent transactions.
- **History** shows transactions for the selected month. API clients can call `GET /api/transactions/history?month=2026-06&limit=50` with `X-API-Key` and pass `nextCursor.beforeDate` and `nextCursor.beforeId` as `beforeDate` and `beforeId` on the next request. Transfers have two linked, categoryless entries that the app edits or deletes together.
- **Accounts** shows balances, card statements, recurring rules, and net worth. Net worth uses the latest portfolio valuation for an investment account when available. Assets are positive and card and loan liabilities are negative. Debt-only views show the amount owed as a positive number. If a migrated card statement predates payment baseline tracking, re-enter it with its original details and current remaining amount before the app can calculate that card's statement status.
- **Budget** manages Needs, Wants, and Savings targets at theme, category, and subcategory level. For totals, a theme target takes precedence over category targets, and a category target takes precedence over its subcategory targets. Savings allocations count toward budget progress but are separate from ordinary spending. You can delete a subcategory only when no transactions, budgets, recurring rules, or pending bot selections reference it.

The API and database store money as integer SGD cents. Transaction dates use `YYYY-MM-DD`, and reporting months use `YYYY-MM`.

## Verification

```bash
npm test
npm run typecheck
npm run build
```

GitHub Actions runs Playwright against the production build and a disposable PostgreSQL database. See [Browser and API tests](docs/e2e.md) to run the same suite locally.
