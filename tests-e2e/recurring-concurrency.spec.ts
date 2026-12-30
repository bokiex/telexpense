import { expect, test } from "@playwright/test";
import { Pool, type QueryResult } from "pg";
import { apiHeaders } from "./auth";

test("overlapping scoped and global recurring batches move past a claimed first rule", async () => {
  apiHeaders(); // Require the isolated E2E runner before contacting its database.
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const first = await pool.connect();
  const second = await pool.connect();
  const owner = 100;
  const month = "2020-04";
  let pending: Promise<QueryResult<{ rules_materialized: string }>> | undefined;
  try {
    await pool.query("insert into public.users (telegram_user_id) values ($1)", [owner]);
    const { rows: [account] } = await pool.query<{ id: string }>(`
      insert into public.accounts (telegram_user_id, account_key, name) values ($1, 'fixture', 'Fixture') returning id
    `, [owner]);
    const { rows: [category] } = await pool.query<{ id: string }>(`
      insert into public.categories (telegram_user_id, source_key, source_name, name)
      values ($1, 'recurring-fixture', 'recurring-fixture', 'Recurring fixture') returning id
    `, [owner]);
    await pool.query(`insert into public.recurring_rules
      (telegram_user_id, name, rule_type, amount_cents, category, category_id, from_account_id)
      select $1, name, 'subscription', 100, 'recurring-fixture', $2, $3
      from unnest(array['First recurring fixture', 'Second recurring fixture']) name`, [owner, category.id, account.id]);
    const { rows: [backend] } = await second.query<{ pid: number }>("select pg_backend_pid() as pid");
    await first.query("begin");
    const firstBatch = await first.query("select * from public.materialize_recurring_transactions_for_user($1, $2, 1)", [owner, month]);
    expect(Number(firstBatch.rows[0].rules_materialized)).toBe(1);
    pending = second.query("select * from public.materialize_recurring_transactions($1, 1)", [month]);
    void pending.catch(() => {});
    await expect.poll(async () => {
      const { rows: [activity] } = await pool.query<{ wait_event_type: string }>("select wait_event_type from pg_stat_activity where pid = $1", [backend.pid]);
      return activity?.wait_event_type;
    }).toBe("Lock");
    await first.query("commit");
    const batch = await pending;
    expect(Number(batch.rows[0].rules_materialized)).toBe(1);
    const { rows } = await pool.query("select name from public.recurring_rules r join public.recurring_rule_runs run on run.recurring_rule_id = r.id where r.telegram_user_id = $1 and run.month = $2 order by name", [owner, month]);
    expect(rows.map((row) => row.name)).toEqual(["First recurring fixture", "Second recurring fixture"]);
  } finally {
    await first.query("rollback");
    await pending?.catch(() => {});
    first.release();
    second.release();
    await pool.query("delete from public.users where telegram_user_id = $1", [owner]);
    await pool.end();
  }
});
