import { expect, test } from "@playwright/test";
import { Pool } from "pg";
import { apiHeaders } from "./auth";

test("archiving a category preserves savings history and skips its recurring rules", async ({ request }) => {
  const headers = apiHeaders();
  const key = "archive savings fixture";
  const month = "2024-02";
  const owner = Number(process.env.OWNER_USER_ID);
  const category = await request.post("/api/categories", { headers, data: {
    sourceKey: key, sourceName: key, name: "Archive savings fixture", group: "Savings", color: "#4ade80", icon: "Wallet"
  } });
  expect(category.status()).toBe(200);
  const { id: categoryId } = await category.json();
  const account = await request.post("/api/accounts", { headers, data: {
    accountKey: "archive-savings-wallet", name: "Archive savings wallet", accountType: "cash"
  } });
  expect(account.status()).toBe(200);
  const { id: accountId } = await account.json();
  const transaction = await request.post("/api/transactions", { headers, data: {
    accountId, category: key, description: "Saved before archive", kind: "expense", amountCents: -5000, occurredOn: `${month}-15`
  } });
  expect(transaction.status()).toBe(200);

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const { rows: [rule] } = await pool.query<{ id: string }>(`
      insert into public.recurring_rules (telegram_user_id, name, rule_type, amount_cents, category, category_id, from_account_id)
      values ($1, 'Archived savings rule', 'subscription', 3000, $2, $3, $4) returning id
    `, [owner, key, categoryId, accountId]);
    const query = new URLSearchParams({ month, sourceKey: key, sourceName: key });
    expect((await request.delete(`/api/categories?${query}`, { headers })).status()).toBe(200);
    const summary = await request.get(`/api/summary?month=${month}`, { headers });
    expect(summary.status()).toBe(200);
    const data = await summary.json();
    expect(data.health.ordinarySpentCents).toBe(0);
    expect(data.health.savingsAllocatedCents).toBe(5000);
    expect(data.storedCategories).toEqual(expect.arrayContaining([expect.objectContaining({ id: categoryId, group: "Savings", active: false })]));
    await pool.query("select public.materialize_recurring_transactions($1, 500)", [month]);
    const runs = await pool.query("select 1 from public.recurring_rule_runs where recurring_rule_id = $1", [rule.id]);
    expect(runs.rowCount).toBe(0);
  } finally {
    await pool.end();
  }
});
