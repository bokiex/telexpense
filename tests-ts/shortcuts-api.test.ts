import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import type { QueryResult, QueryResultRow } from "pg";
import { GET } from "../app/api/shortcuts/options/route";
import { POST } from "../app/api/shortcuts/transactions/route";
import { setQueryExecutorForTest } from "../lib/db";

const owner = 111;
const apiKey = "shortcuts-test-key";

function request(method: "GET" | "POST", body?: object, key = apiKey) {
  const path = method === "GET" ? "options" : "transactions";
  return new NextRequest(`https://example.test/api/shortcuts/${path}`, {
    method,
    headers: { "x-api-key": key, "content-type": "application/json" },
    ...(body ? { body: JSON.stringify({ notify: false, ...body }) } : {})
  });
}

function result<T extends QueryResultRow>(rows: QueryResultRow[]): QueryResult<T> {
  return { rows: rows as T[], command: "", rowCount: rows.length, oid: 0, fields: [] };
}

test("shortcuts save SGD expenses to the chosen active account and never fall back from an explicit key", async (t) => {
  const env = { ...process.env };
  process.env.API_KEY = apiKey;
  process.env.OWNER_USER_ID = String(owner);
  t.after(() => { setQueryExecutorForTest(null); process.env = env; });

  const writes: unknown[][] = [];
  const account = { institution: null, opening_balance_cents: 0, color: "#000000", icon: "Wallet" };
  const accounts = [
    { ...account, id: 10, userId: owner, name: "Cash", account_key: "cash", account_type: "cash", active: true },
    { ...account, id: 11, userId: owner, name: "Daily Card", account_key: "daily-card", account_type: "card", active: true },
    { ...account, id: 12, userId: owner, name: "Closed Card", account_key: "closed", account_type: "card", active: false },
    { ...account, id: 13, userId: 222, name: "Other User Card", account_key: "other-card", account_type: "card", active: true }
  ];
  const uncategorised = {
    id: 20, source_key: "uncategorised", source_name: "uncategorised", name: "Uncategorised",
    budget_group: "Needs", color: "#000000", icon: "Tag", active: true
  };
  let queryCount = 0;
  setQueryExecutorForTest(async <T extends QueryResultRow>(sql: string, params: unknown[] = []) => {
    queryCount++;
    assert.equal(params[0], owner);
    if (sql.includes("from public.accounts")) {
      assert.match(sql, /where telegram_user_id = \$1/);
      return result<T>(accounts.filter((row) => row.userId === params[0]));
    }
    if (sql.includes("from public.categories")) return result<T>([uncategorised]);
    if (sql.includes("from public.subcategories") || sql.includes("insert into public.users")) return result<T>([]);
    if (sql.includes("insert into public.transactions")) {
      writes.push(params);
      return result<T>([{ id: 100 + writes.length }]);
    }
    throw new Error(`Unexpected SQL: ${sql}`);
  });

  assert.equal((await POST(request("POST", { accountKey: "daily-card", amount: "4.20" }, "wrong"))).status, 401);
  assert.equal((await GET(request("GET", undefined, "wrong"))).status, 401);
  assert.equal(queryCount, 0);

  const options = await (await GET(request("GET"))).json();
  assert.deepEqual(options.accounts.map((item: { key: string }) => item.key), ["cash", "daily-card"]);

  for (const accountKey of ["Daily", "closed", "other-card", " ", null]) {
    assert.equal((await POST(request("POST", { accountKey, amount: "4.20" }))).status, 400);
  }
  assert.equal((await POST(request("POST", { accountKey: "cash", amount: "4.20", occurredOn: "2025-02-29" }))).status, 400);
  assert.equal((await POST(request("POST", { accountKey: "cash", amount: "USD 4.20" }))).status, 400);
  assert.equal(writes.length, 0);

  for (const [input, expected] of [
    [{ accountKey: " DAILY-CARD ", amount: "$8.25", merchant: "Bakery" }, [11, "Bakery", -825]],
    [{ accountKey: "daily-card", amount: "SGD 1,024.50", merchant: "Shop" }, [11, "Shop", -102450]],
    [{ accountKey: "cash", amount: "3.00", merchant: "Cafe", occurredOn: "2024-02-29" }, [10, "Cafe", -300]]
  ] as const) {
    const response = await POST(request("POST", input));
    assert.equal(response.status, 200);
    const saved = await response.json();
    assert.equal(saved.ok, true);
    assert.equal(saved.uncategorised, true);
    assert.match(saved.summary, /^Logged -\$/);
    const date = "occurredOn" in input ? input.occurredOn : saved.occurredOn;
    assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
    assert.deepEqual(writes.at(-1), [owner, "expense", "uncategorised", 20, null, ...expected, date]);
  }
  assert.equal(writes.length, 3);
});
