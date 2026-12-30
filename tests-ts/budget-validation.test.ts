import assert from "node:assert/strict";
import test from "node:test";
import { setQueryExecutorForTest } from "../lib/db";
import { setBudget } from "../lib/repository";

test("budget writes reject invalid months and amounts before touching the database", async (t) => {
  t.after(() => setQueryExecutorForTest(null));
  setQueryExecutorForTest(async () => assert.fail("invalid budgets must not reach storage"));
  await assert.rejects(setBudget(7, "food", "2026-13", 100), /Month must/);
  for (const cents of [-1, 2.5, 2_147_483_648]) {
    await assert.rejects(setBudget(7, "food", "2026-07", cents), /Budget amount/);
  }
});
