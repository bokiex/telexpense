import assert from "node:assert/strict";
import test from "node:test";
import type { QueryResult, QueryResultRow } from "pg";
import { NextRequest } from "next/server";
import { GET, POST } from "../app/api/card-statements/route";
import { setQueryExecutorForTest } from "../lib/db";

const apiKey = "test-api-key";
const input = { accountId: 1, closingDate: "2024-02-29", dueDate: "2024-03-20", originalAmountCents: 12000, remainingAmountCents: 5000 };

function request(method: "GET" | "POST", userId?: number, body?: string) {
  if (userId !== undefined) process.env.OWNER_USER_ID = String(userId);
  return new NextRequest("https://example.test/api/card-statements", {
    method,
    headers: { ...(userId ? { "x-api-key": apiKey } : {}), "content-type": "application/json" },
    ...(body === undefined ? {} : { body })
  });
}

function qr<T extends QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: "SELECT", rowCount: rows.length, oid: 0, fields: [] };
}

test("card statement API authenticates, isolates cards and records snapshots without changing balances or transactions", async (t) => {
  const env = { ...process.env };
  process.env.API_KEY = apiKey;
  process.env.OWNER_USER_ID = "10";
  t.after(() => { setQueryExecutorForTest(null); process.env = env; });

  const accounts = [
    { id: 1, telegram_user_id: 10, account_type: "card", balance_cents: -15000 },
    { id: 2, telegram_user_id: 20, account_type: "card", balance_cents: -9000 },
    { id: 3, telegram_user_id: 10, account_type: "cash", balance_cents: 3000 },
    { id: 4, telegram_user_id: 10, account_type: "card", balance_cents: -3000 }
  ];
  const transactions = [{ id: 1, telegram_user_id: 10, account_id: 1, amount_cents: -15000 }];
  const beforeAccounts = structuredClone(accounts);
  const beforeTransactions = structuredClone(transactions);
  const statements: Record<string, unknown>[] = [{ id: 90, telegram_user_id: 20, account_id: 2, closing_date: "2024-02-29", due_date: "2024-03-20", original_amount_cents: 9000, remaining_amount_cents: 9000, payment_baseline: [] }];

  setQueryExecutorForTest(async (sql, params = []) => {
    if (sql.includes("read_card_statement_inputs")) {
      const targetUserId = Number(params[0]);
      return qr([{
        data: {
          statements: statements.filter((s) => s.telegram_user_id === targetUserId && accounts.some((a) => a.id === s.account_id && a.telegram_user_id === s.telegram_user_id && a.account_type === "card")),
          payments: []
        }
      }]) as never;
    }
    if (sql.includes("rebaseline_legacy_card_statement")) {
      const [targetUserId, targetAccountId, targetClosingDate, targetDueDate, targetOriginalCents, targetRemainingCents] = params;
      const statement = statements.find((s) => s.telegram_user_id === targetUserId && s.account_id === targetAccountId && s.closing_date === targetClosingDate && s.payment_baseline === null);
      if (!statement) return qr([{ id: null }]) as never;
      Object.assign(statement, { due_date: targetDueDate, original_amount_cents: targetOriginalCents, remaining_amount_cents: targetRemainingCents, payment_baseline: [] });
      return qr([{ id: statement.id }]) as never;
    }
    if (sql.includes("create_card_statement_snapshot")) {
      const [targetUserId, targetAccountId, targetClosingDate, targetDueDate, targetOriginalCents, targetRemainingCents] = params;
      if (!accounts.some((a) => a.telegram_user_id === targetUserId && a.id === targetAccountId && a.account_type === "card")) return qr([{ id: null }]) as never;
      if (statements.some((s) => s.telegram_user_id === targetUserId && s.account_id === targetAccountId && s.closing_date === targetClosingDate)) {
        const err = Object.assign(new Error("duplicate key"), { code: "23505" });
        throw err;
      }
      statements.push({ id: 91, telegram_user_id: targetUserId, account_id: targetAccountId, closing_date: targetClosingDate, due_date: targetDueDate, original_amount_cents: targetOriginalCents, remaining_amount_cents: targetRemainingCents, payment_baseline: [] });
      return qr([{ id: 91 }]) as never;
    }
    throw new Error(`Unexpected SQL: ${sql}`);
  });

  assert.equal((await GET(request("GET"))).status, 401);
  assert.equal((await POST(request("POST", undefined, JSON.stringify(input)))).status, 401);
  assert.equal((await POST(request("POST", 10, "{"))).status, 400);
  for (const patch of [{ closingDate: "2023-02-29" }, { accountId: 0 }, { remainingAmountCents: 12001 }, { originalAmountCents: -1 }]) {
    assert.equal((await POST(request("POST", 10, JSON.stringify({ ...input, ...patch })))).status, 400);
  }
  for (const accountId of [2, 3, 999]) {
    assert.equal((await POST(request("POST", 10, JSON.stringify({ ...input, accountId })))).status, 404);
  }
  assert.deepEqual(await (await GET(request("GET", 10))).json(), { statements: [] });
  const created = await POST(request("POST", 10, JSON.stringify(input)));
  assert.equal(created.status, 201);
  assert.deepEqual(await created.json(), { ok: true, id: 91 });
  assert.equal((await POST(request("POST", 10, JSON.stringify(input)))).status, 409);
  assert.deepEqual(await (await GET(request("GET", 10))).json(), { statements: [{ id: 91, ...input }] });
  assert.deepEqual(await (await GET(request("GET", 20))).json(), { statements: [{ id: 90, accountId: 2, closingDate: "2024-02-29", dueDate: "2024-03-20", originalAmountCents: 9000, remainingAmountCents: 9000 }] });
  assert.deepEqual(accounts, beforeAccounts);
  assert.deepEqual(transactions, beforeTransactions);
  statements[1].payment_baseline = null;
  statements.push({ id: 92, telegram_user_id: 10, account_id: 3, closing_date: "2023-12-31", due_date: "2024-01-20", original_amount_cents: 1000, remaining_amount_cents: 1000, payment_baseline: null });
  statements.push({ id: 93, telegram_user_id: 10, account_id: 4, closing_date: "2024-01-31", due_date: "2024-02-20", original_amount_cents: 3000, remaining_amount_cents: 3000, payment_baseline: [] });
  const legacy = await GET(request("GET", 10));
  assert.equal(legacy.status, 200);
  assert.deepEqual(await legacy.json(), { statements: [{ id: 93, accountId: 4, closingDate: "2024-01-31", dueDate: "2024-02-20", originalAmountCents: 3000, remainingAmountCents: 3000 }], legacyAccounts: [{ accountId: 1, closingDates: ["2024-02-29"] }] });
  assert.equal((await POST(request("POST", 20, JSON.stringify({ ...input, replaceLegacy: true })))).status, 404);
  assert.equal((await POST(request("POST", 10, JSON.stringify({ ...input, replaceLegacy: true })))).status, 201);
  assert.deepEqual(await (await GET(request("GET", 10))).json(), { statements: [{ id: 91, ...input }, { id: 93, accountId: 4, closingDate: "2024-01-31", dueDate: "2024-02-20", originalAmountCents: 3000, remainingAmountCents: 3000 }] });
  assert.equal((await POST(request("POST", 10, JSON.stringify({ ...input, replaceLegacy: true })))).status, 404);
});

test("authenticated reads reconcile grouped bank payments without modifying balances", async (t) => {
  const env = { ...process.env };
  process.env.API_KEY = apiKey;
  process.env.OWNER_USER_ID = "10";
  t.after(() => { setQueryExecutorForTest(null); process.env = env; });
  const accounts = [{ id: 1, telegram_user_id: 10, account_type: "card", balance_cents: -4000 },
    { id: 2, telegram_user_id: 10, account_type: "bank", balance_cents: 4000 }];
  const statements = [{ id: 1, telegram_user_id: 10, account_id: 1, closing_date: "2024-01-31", due_date: "2024-02-20", original_amount_cents: 10000, remaining_amount_cents: 8000, payment_baseline: [{ groupId: "payment", amountCents: 3000 }] }];
  let amount = 3000;
  setQueryExecutorForTest(async (sql, params = []) => {
    assert.match(sql, /read_card_statement_inputs/);
    const user = Number(params[0]);
    return qr([{
      data: {
        statements: user === 10 ? statements : [],
        payments: user === 10 && amount ? [{ groupId: "payment", accountId: 1, amountCents: amount }] : []
      }
    }]) as never;
  });
  const remaining = async (user: number) => (await (await GET(request("GET", user))).json()).statements;
  assert.equal((await remaining(10))[0].remainingAmountCents, 8000);
  assert.equal((await remaining(10))[0].remainingAmountCents, 8000);
  assert.deepEqual(await remaining(20), []);
  amount = 5000;
  assert.equal((await remaining(10))[0].remainingAmountCents, 6000);
  amount = 1000;
  assert.equal((await remaining(10))[0].remainingAmountCents, 8000);
  amount = 0;
  assert.equal((await remaining(10))[0].remainingAmountCents, 8000);
  assert.equal(accounts[0].balance_cents, -4000);
  assert.equal(accounts[1].balance_cents, 4000);
});

test("statement API passes persisted capture order to reconciliation", async (t) => {
  const env = { ...process.env };
  process.env.API_KEY = apiKey;
  process.env.OWNER_USER_ID = "10";
  t.after(() => { setQueryExecutorForTest(null); process.env = env; });
  const p = { groupId: "payment", accountId: 1, amountCents: 10000 };
  setQueryExecutorForTest(async () =>
    qr([{
      data: {
        statements: [
          { id: 1, capture_order: 2, account_id: 1, closing_date: "2024-01-31", due_date: "2024-02-20", original_amount_cents: 10000, remaining_amount_cents: 10000, payment_baseline: [p] },
          { id: 2, capture_order: 1, account_id: 1, closing_date: "2024-02-29", due_date: "2024-03-20", original_amount_cents: 10000, remaining_amount_cents: 10000, payment_baseline: [] }
        ],
        payments: [p]
      }
    }]) as never
  );
  const body = await (await GET(request("GET", 10))).json();
  assert.deepEqual(body.statements.map((s: { remainingAmountCents: number }) => s.remainingAmountCents), [10000, 0]);
});
