import assert from "node:assert/strict";
import test from "node:test";
import { setQueryExecutorForTest } from "../lib/db";
import { updateTransaction } from "../lib/repository";

const edit = () => updateTransaction(7, 12, {
  kind: "expense", category: "food", account: "cash", description: "Lunch", amountCents: -420
}, { category: "food", account: "cash", categoryId: 2, subcategoryId: null, accountId: 3 });

test("Telegram edits require an owned ungrouped transaction to be updated", async (t) => {
  t.after(() => setQueryExecutorForTest(null));
  setQueryExecutorForTest(async (sql, params) => {
    assert.match(sql, /where telegram_user_id = \$1 and id = \$2\s+and transfer_group_id is null/i);
    assert.deepEqual(params?.slice(0, 2), [7, 12]);
    return { command: "UPDATE", rowCount: 0, oid: 0, fields: [], rows: [] };
  });
  await assert.rejects(edit, /Transaction is not available to edit/);
});
