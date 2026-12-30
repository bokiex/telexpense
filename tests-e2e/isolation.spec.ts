import { expect, test } from "@playwright/test";
import { Pool } from "pg";
import { apiHeaders } from "./auth";

test("dashboard endpoints require the configured API key", async ({ request }) => {
  const url = "/api/summary?month=2026-01";
  expect((await request.get(url)).status()).toBe(401);
  expect((await request.get(url, { headers: { "X-API-Key": "wrong-key" } })).status()).toBe(401);
  expect((await request.get(url, { headers: apiHeaders() })).status()).toBe(200);
});

test("the owner's API key cannot read or mutate another user's transaction", async ({ request }) => {
  const headers = apiHeaders();
  const foreignOwner = 900000000003;
  const month = "2026-01";
  const description = "Other user's synthetic expense";
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await pool.query("insert into public.users (telegram_user_id) values ($1)", [foreignOwner]);
    const { rows: [foreign] } = await pool.query<{ id: string }>(`
      insert into public.transactions (telegram_user_id, kind, category, description, amount_cents, occurred_on)
      values ($1, 'expense', 'food', $2, -1234, '2026-01-15') returning id
    `, [foreignOwner, description]);

    const account = await request.post("/api/accounts", { headers, data: {
      accountKey: "isolation-wallet", name: "Isolation Wallet", accountType: "cash"
    } });
    expect(account.status()).toBe(200);
    const { id: accountId } = await account.json();
    const history = await request.get(`/api/transactions/history?month=${month}&userId=${foreignOwner}`, { headers });
    expect(history.status()).toBe(200);
    expect((await history.json()).items).not.toEqual(expect.arrayContaining([expect.objectContaining({ description })]));

    const url = `/api/transactions/${foreign.id}`;
    const change = await request.patch(url, { headers, data: {
      kind: "expense", category: "food", accountId, description: "Unauthorized edit", amountCents: -1400, occurredOn: `${month}-15`
    } });
    expect(change.status()).toBe(400);
    expect((await request.delete(url, { headers })).status()).toBe(400);
    const { rows } = await pool.query("select description, amount_cents from public.transactions where id = $1", [foreign.id]);
    expect(rows).toEqual([{ description, amount_cents: -1234 }]);
  } finally {
    await pool.end();
  }
});
