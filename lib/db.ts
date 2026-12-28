import { Pool, types, type QueryResult, type QueryResultRow } from "pg";
import { requireEnv } from "@/lib/env";

// Keep PostgreSQL DATE columns (OID 1082) as YYYY-MM-DD strings instead of local-timezone Date objects.
types.setTypeParser(1082, (value) => value);

type QueryExecutor = <T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
) => Promise<QueryResult<T>>;

const globalForDb = globalThis as unknown as {
  __telexpensePool?: Pool;
  __telexpenseQueryOverride?: QueryExecutor | null;
};

export function setQueryExecutorForTest(executor: QueryExecutor | null) {
  globalForDb.__telexpenseQueryOverride = executor;
}

function shouldUseSsl(connectionString: string) {
  if (process.env.PGSSLMODE === "disable") return false;
  if (
    connectionString.includes("localhost") ||
    connectionString.includes("127.0.0.1") ||
    connectionString.includes(".railway.internal")
  ) {
    return false;
  }
  return true;
}

export function getDbPool(): Pool {
  if (!globalForDb.__telexpensePool) {
    const connectionString = requireEnv("DATABASE_URL");
    globalForDb.__telexpensePool = new Pool({
      connectionString,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      ssl: shouldUseSsl(connectionString) ? { rejectUnauthorized: false } : undefined
    });
  }
  return globalForDb.__telexpensePool;
}

export function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  if (globalForDb.__telexpenseQueryOverride) {
    return globalForDb.__telexpenseQueryOverride<T>(text, params);
  }
  return getDbPool().query<T>(text, params);
}
