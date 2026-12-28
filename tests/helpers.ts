import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Db } from "@/db/client";
import * as schema from "@/db/schema";

export const CODE = "a-long-private-setup-code";
export const LENDER = { setupCode: CODE, name: "Asha", password: "correct horse battery" };

/** A fresh, empty database in memory with the real tables. */
export async function freshDb(): Promise<Db> {
  const db = drizzle(new PGlite(), { schema });
  await migrate(db, { migrationsFolder: "./drizzle" });
  return db;
}
