# Telexpense agent guide

## What is deployed

The active product is a Next.js 15/React 19 PWA deployed as a Docker container
on Railway with a Railway PostgreSQL database:

- `app/page.tsx` renders the PWA dashboard through `components/Dashboard.tsx`.
- `app/manifest.ts` and `public/sw.js` provide the PWA manifest and service
  worker.
- `components/PendingButton.tsx` provides the shared in-place loading state and
  duplicate-submission guard for user-triggered asynchronous dashboard actions.
- `app/api/telegram/webhook/route.ts` is the Telegram bot webhook (commands and
  notifications).
- `app/api/shortcuts/transactions/route.ts` and `app/api/shortcuts/options/route.ts`
  serve Apple Shortcuts (Apple Pay Wallet automations and quick-log shortcuts).
- The other `app/api/**/route.ts` handlers are the dashboard's JSON API.
- `lib/parser.ts`, `lib/budget.ts`, and `lib/shortcuts.ts` contain domain rules;
  `lib/db.ts` manages the `pg` connection pool; `lib/repository.ts` owns
  PostgreSQL queries and summary calculations.
- `db/schema.sql` is the idempotent PostgreSQL schema applied automatically on
  container startup via `db/migrate.mjs` (`npm run db:migrate`).

## Local setup

Use Node.js with the committed `package-lock.json`:

```bash
npm ci
cp .env.example .env.local
npm run db:migrate
npm run dev
```

The dashboard is available at `http://localhost:3000`. Enter `API_KEY` on the
unlock screen to authenticate requests.

## Environment and deployment

Variables expected by the active application:

- `DATABASE_URL`: PostgreSQL connection string (Railway Postgres plugin).
- `API_KEY`: shared secret validated via `X-API-Key` for all dashboard and
  Apple Shortcuts API requests. Server-only; stored in browser `localStorage`
  after the user enters it.
- `OWNER_USER_ID`: positive integer `telegram_user_id` that scopes API-key
  requests to the owner's financial data.
- `TELEGRAM_BOT_TOKEN`: sends Telegram bot replies/notifications and handles
  webhook callbacks. Server-only.
- `APP_BASE_URL`: public HTTPS origin used in Telegram dashboard buttons and
  webhook setup. `dashboardKeyboard` falls back to `RAILWAY_PUBLIC_DOMAIN`.
- `BUDGET_WARNING_RATIO`: optional warning threshold; defaults to `0.8`.
- `CRON_SECRET`: bearer secret authorizing `/api/jobs/recurring`.

After deploying to Railway (via `Dockerfile` and `railway.toml`), point
Telegram's webhook at `$APP_BASE_URL/api/telegram/webhook`. `/api/health` is
the Railway healthcheck and verifies PostgreSQL connectivity. See
`docs/railway-migration.md` and `docs/ios-shortcuts.md` for setup details.

## Data and API conventions

- Monetary values are integer cents throughout the TypeScript API and
  database. Expenses and ordinary investment transactions are negative;
  income is positive. Investment-transfer destination rows may be positive.
  Transfers write two category-less rows sharing `transfer_group_id`; create
  and edit them through the grouped transfer endpoints, and delete both legs
  through the grouped delete endpoint. Expense and income transactions require
  a category.
- Transactions may reference `subcategory_id`; it must belong to the selected
  user-owned category. Bot selection state is stored in
  `pending_transaction_captures`, keyed by a short callback token and always
  queried with `telegram_user_id`, so it survives serverless invocations.
- Budgets may reference `subcategory_id` for child-subcategory targets; it must
  belong to the selected user-owned parent category. Needs, Wants, and Savings
  theme targets are stored as synthetic parent budget rows using the
  `__budget_group__:` category prefix and no `subcategory_id`. A
  parent-category budget takes precedence over child budgets; dashboard totals
  count a theme target when one exists for that group, otherwise child budgets
  roll up only when no parent budget exists for that category. Summary budget
  health distinguishes ordinary Needs/Wants spending from Savings allocation:
  Savings-category expenses and investment transactions count toward budget
  progress and Savings progress, but not ordinary `spentCents` or projected
  ordinary spend.
- User isolation is by `telegram_user_id`. Every dashboard and shortcut API
  must validate the `X-API-Key` header with `authenticateRequest` (`lib/auth.ts`),
  then scope every repository query/mutation to the resulting `userId`.
- The browser calls the Next.js API only. Server routes connect to PostgreSQL
  via `lib/db.ts` (`pg` pool with `DATE` OID 1082 kept as `YYYY-MM-DD` strings).
  Correct repository scoping by `telegram_user_id` is a security boundary.
- Normalize categories/account keys to lowercase. All monetary values are SGD
  cents and no currency fields exist. Preserve newly added subcategory display casing while
  continuing to match subcategory identities case-insensitively after whitespace
  normalization. Dates must be real calendar dates in `YYYY-MM-DD`, and months
  must be valid calendar months in `YYYY-MM`.
- Preserve the `@/` import alias, strict TypeScript, and `runtime = "nodejs"` on
  handlers that use Node APIs such as `crypto` or `pg`.
- Keep `db/schema.sql` safe to re-run when evolving the schema, and update
  repository types/queries and dashboard API payloads together.
- Recurring materialization accepts a valid target month and includes rules whose
  scheduled day has passed; the daily job still requests the current UTC month.
  Non-transfer recurring rules store owned category and optional subcategory
  identities, while account transfers remain categoryless.
- Summary GET triggers due recurring materialization only for the authenticated
  user; `/api/jobs/recurring` remains the global fallback. Keep app-trigger
  materialization idempotent and user-scoped.
- Account balance signs are invariant: assets are positive, loan/card
  liabilities are negative, and debt-only UI converts liabilities to absolute
  positive display values.
- Use `PendingButton` or `usePendingAction` for new user-triggered asynchronous
  dashboard actions so the initiating control is disabled and exposes an
  accessible in-place status until completion.

## Security sharp edges

- `X-API-Key` (validated with `crypto.timingSafeEqual` against `API_KEY`) is
  the authentication boundary for dashboard and shortcut routes. Do not add
  development bypasses or accept a user ID from request JSON/query parameters.
- The active webhook receives public Telegram POST requests. User IDs from
  webhook payloads must be used only to scope the corresponding repository
  operation; do not trust them as proof of caller identity elsewhere.
- All API handlers run directly against PostgreSQL. A missing
  `telegram_user_id` predicate in SQL can expose or mutate another user's
  financial data.
- Do not log bot tokens, `API_KEY`, `DATABASE_URL`, or financial payloads.
  Keep secret-bearing `.env*` files, `.next/`, and `node_modules/` untracked;
  keep the sanitized `.env.example` template tracked.

## Validation

For changes to the active application:

```bash
npm test
npm run typecheck
npm run build
```

`npm run lint` currently delegates to deprecated `next lint` and opens an interactive setup
prompt because the repository has no ESLint configuration; it is not a usable
non-interactive gate until lint configuration is committed. For
documentation-only changes, review the diff, check Markdown formatting, and
verify the alias is a tracked symlink:

```bash
git diff --check
test -L CLAUDE.md
test "$(readlink CLAUDE.md)" = AGENTS.md
git ls-files -s AGENTS.md CLAUDE.md
```

Keep `CLAUDE.md` as a relative symlink to this file so agent guidance cannot
diverge.

## Maintaining this file

Keep this file for knowledge useful to almost every future agent session in this project.
Do not repeat what the codebase already shows; point to the authoritative file or command instead.
Prefer rewriting or pruning existing entries over appending new ones.
When updating this file, preserve this bar for all agents and keep entries concise.
