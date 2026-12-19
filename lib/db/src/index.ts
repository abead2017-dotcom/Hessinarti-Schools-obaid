import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";
import { createMemoryDb } from "./memory";

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = (): Pool => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env["SQL_HOST"],
      user: process.env["SQL_USER"],
      password: process.env["SQL_PASSWORD"],
      database: process.env["SQL_DB_NAME"],
      max: 10,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on("error", (err) => {
      console.error("Unexpected error on idle SQL pool client:", err);
    });
  }
  return global._postgresPool;
};

export let pool: Pool | null = null;
export let db: ReturnType<typeof drizzle<typeof schema>>;

if (process.env["SQL_HOST"]) {
  pool = createPool();
  db = drizzle(pool, { schema });
} else {
  console.warn("[AI Studio] SQL_HOST not set — using in-memory database fallback");
  db = createMemoryDb();
}

export * from "./schema";
