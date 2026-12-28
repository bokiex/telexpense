import assert from "node:assert/strict";
import test from "node:test";
import type { QueryResult, QueryResultRow } from "pg";
import { setQueryExecutorForTest } from "../lib/db";
import { materializeRecurringTransactions } from "../lib/repository";

function qr<T extends QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: "SELECT", rowCount: rows.length, oid: 0, fields: [] };
}

test("recurring materialization retries only aborted transactions, per batch", async (t) => {
  t.after(() => { setQueryExecutorForTest(null); });

  type Reply = { errorCode?: string; rows?: { users_processed: number; rules_materialized: number }[] };
  let replies: Reply[] = [];
  let calls: { fn: string; params: unknown[] }[] = [];

  setQueryExecutorForTest(async (sql, params = []) => {
    const match = /public\.(\w+)\(/.exec(sql);
    calls.push({ fn: match?.[1] || sql, params });
    const reply = replies.shift();
    assert.ok(reply, "unexpected query attempt");
    if (reply.errorCode) {
      throw Object.assign(new Error("database error"), { code: reply.errorCode });
    }
    return qr(reply.rows || []) as never;
  });

  const error = (code: string): Reply => ({ errorCode: code });
  const success = (users: number, rules: number): Reply => ({ rows: [{ users_processed: users, rules_materialized: rules }] });

  replies = [error("40P01"), success(1, 2), error("40001"), success(1, 1)];
  assert.deepEqual(await materializeRecurringTransactions("2024-03", 2, 4, 123), {
    usersProcessed: 2, rulesMaterialized: 3, batchesProcessed: 2
  });
  assert.deepEqual(calls, Array.from({ length: 4 }, () => ({
    fn: "materialize_recurring_transactions_for_user",
    params: [123, "2024-03", 2]
  })));

  calls = [];
  replies = [error("40P01"), success(1, 1)];
  assert.deepEqual(await materializeRecurringTransactions("2024-03", 2, 2), {
    usersProcessed: 1, rulesMaterialized: 1, batchesProcessed: 1
  });
  assert.equal(calls.length, 2);
  assert.ok(calls.every((call) => call.fn === "materialize_recurring_transactions"));

  calls = [];
  replies = [error("40001"), error("40P01"), error("40001")];
  await assert.rejects(materializeRecurringTransactions("2024-03", 1, 1), (e) => typeof e === "object" && e !== null && "code" in e && e.code === "40001");
  assert.equal(calls.length, 3);
  assert.ok(calls.every((call) => call.fn === "materialize_recurring_transactions"));
  assert.ok(calls.every((call) => JSON.stringify(call.params) === JSON.stringify(["2024-03", 1])));

  calls = [];
  replies = [error("23503")];
  await assert.rejects(materializeRecurringTransactions("2024-03", 1, 1), (e) => typeof e === "object" && e !== null && "code" in e && e.code === "23503");
  assert.equal(calls.length, 1);

  calls = [];
  replies = [error("42P01")];
  assert.deepEqual(await materializeRecurringTransactions("2024-03", 1, 1), {
    usersProcessed: 0, rulesMaterialized: 0, batchesProcessed: 0
  });
  assert.equal(calls.length, 1);
});
