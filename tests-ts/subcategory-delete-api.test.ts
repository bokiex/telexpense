import assert from "node:assert/strict";
import test from "node:test";
import type { QueryResult, QueryResultRow } from "pg";
import { NextRequest } from "next/server";
import { DELETE } from "../app/api/subcategories/route";
import { setQueryExecutorForTest } from "../lib/db";

const apiKey = "subcat-test-key";

function request(id: string, user?: number) {
  if (user !== undefined) process.env.OWNER_USER_ID = String(user);
  return new NextRequest(`https://example.test/api/subcategories?id=${id}`, {
    method: "DELETE",
    headers: user ? { "x-api-key": apiKey } : {}
  });
}

function qr<T extends QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: "SELECT", rowCount: rows.length, oid: 0, fields: [] };
}

test("subcategory deletion authenticates, validates and scopes the atomic RPC", async (t) => {
  const env = { ...process.env };
  process.env.API_KEY = apiKey;
  process.env.OWNER_USER_ID = "10";
  t.after(() => { setQueryExecutorForTest(null); process.env = env; });

  let result = "in_use";
  let calls = 0;
  setQueryExecutorForTest(async (sql, params = []) => {
    calls++;
    assert.match(sql, /delete_unused_subcategory/);
    assert.deepEqual(params, [10, 4]);
    return qr([{ status: result }]) as never;
  });

  assert.equal((await DELETE(request("4"))).status, 401);
  for (const id of ["0", "-1", "1.5", "9007199254740992"]) assert.equal((await DELETE(request(id, 10))).status, 400);
  assert.equal(calls, 0);
  const conflict = await DELETE(request("4", 10));
  assert.equal(conflict.status, 409);
  assert.match((await conflict.json()).error, /transactions.*recurring rules.*budgets.*pending selections/);
  result = "not_found";
  assert.equal((await DELETE(request("4", 10))).status, 404);
  result = "deleted";
  assert.deepEqual(await (await DELETE(request("4", 10))).json(), { ok: true });
});
