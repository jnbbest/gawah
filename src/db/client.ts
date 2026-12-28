import path from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";
import { wakeWithRetry } from "./wake";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

type Connection = { db: Db; ping: () => Promise<unknown>; lastSeen: number };

// Kept on globalThis so that hot reloading does not open a second connection.
const store = globalThis as unknown as { gawahConnection?: Promise<Connection> };

async function connect(): Promise<Connection> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { default: pg } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const pool = new pg.Pool({ connectionString: url, max: 3, connectionTimeoutMillis: 5_000, idleTimeoutMillis: 10_000 });
    // The database drops idle connections when it goes to sleep. The pool replaces them.
    pool.on("error", (error) => console.warn("Idle database connection closed:", error.message));
    return { db: drizzle(pool, { schema }), ping: () => pool.query("select 1"), lastSeen: 0 };
  }

  if (process.env.NODE_ENV === "production") throw new Error("DATABASE_URL is not set");

  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const { mkdir } = await import("node:fs/promises");
  const folder = path.join(process.cwd(), ".data", "postgres");
  await mkdir(folder, { recursive: true });
  const client = new PGlite(folder);
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  return { db, ping: () => client.query("select 1"), lastSeen: 0 };
}

/**
 * Returns the database once it is awake. Only a harmless "select 1" is ever
 * retried, so a slow wake-up can never record the same action twice.
 */
export async function getDb(): Promise<Db> {
  store.gawahConnection ??= connect().catch((error) => {
    store.gawahConnection = undefined;
    throw error;
  });
  const connection = await store.gawahConnection;
  if (Date.now() - connection.lastSeen > 60_000) {
    await wakeWithRetry(connection.ping);
    connection.lastSeen = Date.now();
  }
  return connection.db;
}
