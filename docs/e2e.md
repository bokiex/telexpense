# Browser and API tests

GitHub Actions runs unit tests, type checking and a production build. It then starts that build on `127.0.0.1:3107` and runs Playwright against a disposable PostgreSQL service. The runner applies `db/schema.sql` twice through `npm run db:migrate` to check that the current schema installs and can be reapplied. It generates a synthetic API key and never needs repository secrets, a Telegram token or Supabase.

The suite covers API-key unlock and rejection, owner scoping, transaction edits and deletion, budget progress, grouped transfers, recurring materialization and card statement refreshes. The dashboard layout tests use mocked responses to exercise mobile and desktop behavior with predictable data. The historical Supabase migration fixtures in `tests-sql/` are not part of this workflow.

## Run locally

Use Node.js 22, a clean worktree without production `.env*` files, and an **empty, disposable** PostgreSQL database named `telexpense_e2e`. For example, with local Docker:

```sh
docker run --rm -d --name telexpense-e2e-db -p 127.0.0.1:55433:5432 \
  -e POSTGRES_DB=telexpense_e2e -e POSTGRES_USER=telexpense_test \
  -e POSTGRES_PASSWORD=disposable-local-only postgres:17
npm ci
npx playwright install --with-deps chromium
npm run build
E2E_DATABASE_URL=postgresql://telexpense_test:disposable-local-only@127.0.0.1:55433/telexpense_e2e \
  npm run test:e2e
docker stop telexpense-e2e-db
```

The runner rejects remote addresses, other database names and databases with existing objects in `public`. It does not reset or drop databases. Recreate the disposable database before a rerun. Port 3107 must be free. Use `npm run test:e2e -- --headed` to watch the browser.

The CI reporter prints failing journey names without request or assertion details. Do not enable traces, screenshots, videos or artifact upload in CI. Use a private machine and synthetic records for interactive debugging.

## Telegram smoke check

The browser suite does not contact Telegram. To verify bot delivery, use a dedicated test bot and an isolated database: send a supported transaction message, verify the bot response and any choice buttons, and check that the transaction appears in the dashboard. Verify the bot’s dashboard link opens the intended deployment and that the dashboard unlocks with its own API key.
