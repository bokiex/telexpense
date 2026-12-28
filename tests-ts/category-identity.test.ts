import assert from "node:assert/strict";
import test from "node:test";
import type { QueryResult, QueryResultRow } from "pg";
import { NextRequest } from "next/server";
import { POST, DELETE } from "../app/api/categories/route";
import { setQueryExecutorForTest } from "../lib/db";

const apiKey = "category-test-api-key";
const values = { sourceKey: "food-drink", sourceName: "food drink", name: "Food drink", group: "Needs", color: "#abcdef", icon: "Wallet" };

function request(method: "POST" | "DELETE", user: number, body: typeof values & { action?: string; subcategoryName?: string } = values) {
  process.env.OWNER_USER_ID = String(user);
  const qs = method === "DELETE" ? `?${new URLSearchParams({ sourceKey: body.sourceKey, sourceName: body.sourceName, month: "2024-01" })}` : "";
  return new NextRequest(`https://example.test/api/categories${qs}`, {
    method,
    headers: { "x-api-key": apiKey, "content-type": "application/json" },
    ...(method === "POST" ? { body: JSON.stringify(body) } : {})
  });
}

function qr<T extends QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: "SELECT", rowCount: rows.length, oid: 0, fields: [] };
}

test("category key collisions cannot rename or alter an existing financial identity", async (t) => {
  const env = { ...process.env };
  process.env.API_KEY = apiKey;
  process.env.OWNER_USER_ID = "10";
  t.after(() => { setQueryExecutorForTest(null); process.env = env; });

  const rows = [{ id: 1, telegram_user_id: 10, source_key: "food-drink", source_name: "food-drink", name: "Food-drink", budget_group: "Savings", color: "#123456", icon: "Wallet", active: true }];
  const before = structuredClone(rows);
  let race = false;
  let renameBeforeUpdate = false;

  setQueryExecutorForTest(async (sql, params = []) => {
    if (sql.includes("select id, source_name from public.categories")) {
      const [userId, sourceKey] = params;
      return qr(rows.filter((r) => r.telegram_user_id === userId && r.source_key === sourceKey)) as never;
    }
    if (sql.includes("update public.categories")) {
      const [userId, id, sourceKey, sourceName, name, budgetGroup, color, icon, active] = params;
      if (renameBeforeUpdate) {
        renameBeforeUpdate = false;
        const row = rows.find((item) => item.telegram_user_id === 20);
        assert.ok(row);
        row.source_name = "concurrently changed";
      }
      const matching = rows.filter((r) => r.telegram_user_id === userId && r.id === id && r.source_key === sourceKey && r.source_name === sourceName);
      matching.forEach((row) => Object.assign(row, { name, budget_group: budgetGroup, color, icon, active }));
      return qr(matching.map((r) => ({ id: r.id }))) as never;
    }
    if (sql.includes("insert into public.categories")) {
      const [userId, sourceKey, sourceName, name, budgetGroup, color, icon, active] = params;
      if (race) { race = false; rows.push({ ...before[0], id: 3, telegram_user_id: 30 }); }
      const existing = rows.find((row) => row.telegram_user_id === userId && row.source_key === sourceKey);
      if (existing) {
        throw Object.assign(new Error("duplicate key"), { code: "23505" });
      }
      const row = { id: rows.length + 1, telegram_user_id: Number(userId), source_key: String(sourceKey), source_name: String(sourceName), name: String(name), budget_group: String(budgetGroup), color: String(color), icon: String(icon), active: Boolean(active) };
      rows.push(row);
      return qr([{ id: row.id }]) as never;
    }
    throw new Error(`Unexpected SQL: ${sql}`);
  });

  const collision = await POST(request("POST", 10));
  assert.equal(collision.status, 409);
  assert.match((await collision.json()).error, /category.*(key|identity)/i);
  assert.deepEqual(rows, before);
  const subcategory = await POST(request("POST", 10, { ...values, action: "add-subcategory", subcategoryName: "Coffee" }));
  assert.equal(subcategory.status, 409);
  assert.deepEqual(rows, before);
  const deleted = await DELETE(request("DELETE", 10));
  assert.equal(deleted.status, 409);
  assert.deepEqual(rows, before);

  // A normalized-equivalent identity updates metadata without changing source text.
  const equivalent = await POST(request("POST", 10, { ...values, sourceName: " FOOD-DRINK " }));
  assert.equal(equivalent.status, 200);
  assert.equal(rows[0].source_name, "food-drink");
  assert.equal(rows[0].budget_group, "Needs");
  assert.equal((await POST(request("POST", 20))).status, 200);
  assert.equal(rows.find((row) => row.telegram_user_id === 20)?.source_name, "food drink");

  // A conflicting insert between lookup and insert must not overwrite the winner.
  race = true;
  assert.equal((await POST(request("POST", 30))).status, 409);
  assert.deepEqual(rows.find((row) => row.telegram_user_id === 30), { ...before[0], id: 3, telegram_user_id: 30 });

  // Even on a pre-trigger database, an identity changed between read and
  // update cannot receive the stale request's metadata.
  const user20 = rows.find((row) => row.telegram_user_id === 20);
  assert.ok(user20);
  const previousName = user20.name;
  renameBeforeUpdate = true;
  assert.equal((await POST(request("POST", 20, { ...values, name: "Stale update" }))).status, 409);
  assert.equal(user20.name, previousName);
  assert.equal(user20.source_name, "concurrently changed");
});
