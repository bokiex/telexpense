import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL is not configured");
  process.exit(1);
}

const useSsl =
  process.env.PGSSLMODE !== "disable" &&
  !databaseUrl.includes("localhost") &&
  !databaseUrl.includes("127.0.0.1") &&
  !databaseUrl.includes(".railway.internal");

const pool = new Pool({
  connectionString: databaseUrl,
  ssl: useSsl ? { rejectUnauthorized: false } : undefined
});

const schemaPath = resolve(process.cwd(), "db/schema.sql");
const sql = readFileSync(schemaPath, "utf8");

try {
  await pool.query(sql);
  console.log("Applied db/schema.sql successfully.");
} finally {
  await pool.end();
}
