import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { Pool } from "pg";
import { apiHeaders } from "./auth";

test("reapplying the active schema restores missing transfer roles without rewriting known roles", async ({ request }) => {
  const headers = apiHeaders();
  const post = async (path: string, data: object) => {
    const response = await request.post(path, { headers, data });
    expect(response.status(), path).toBe(200);
    return response.json();
  };
  const bank = { name: "Backfill bank", accountKey: "backfill-bank", accountType: "bank" };
  const { id: bankId } = await post("/api/accounts", bank);
  const { id: cardId } = await post("/api/accounts", { name: "Backfill card", accountKey: "backfill-card", accountType: "card" });
  await post("/api/transfers", { fromAccountId: bankId, toAccountId: cardId, amountCents: 500,
    description: "Legacy fixture transfer", occurredOn: "2024-01-05" });

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const ids = [bankId, cardId];
    await pool.query(`update public.transactions set transfer_account_type = null where account_id = any($1::bigint[])`, [ids]);
    const check = async () => {
      const { rows } = await pool.query(`select transfer_account_type from public.transactions where account_id = any($1::bigint[]) order by amount_cents`, [ids]);
      expect(rows.map((row) => row.transfer_account_type)).toEqual(["bank", "card"]);
    };
    const schema = readFileSync("db/schema.sql", "utf8");
    await pool.query(schema);
    await check();
    await post("/api/accounts", { ...bank, accountType: "cash" });
    await pool.query(schema);
    await check();
  } finally {
    await pool.end();
  }
});
