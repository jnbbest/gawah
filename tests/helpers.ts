import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Db } from "@/db/client";
import * as schema from "@/db/schema";
import { openLoans } from "@/lib/loan/actions";
import { newBook } from "@/lib/loan/book";

export const CODE = "a-long-private-setup-code";
export const LENDER = { setupCode: CODE, name: "Asha", password: "correct horse battery" };

// Starting Postgres is slow, so the tables are made once per file and then copied.
let template: Promise<Blob | File> | undefined;

async function makeTemplate() {
  const client = new PGlite();
  await migrate(drizzle(client, { schema }), { migrationsFolder: "./drizzle" });
  const copy = await client.dumpDataDir("none");
  await client.close();
  return copy;
}

/** A fresh, empty database in memory with the real tables. */
export async function freshDb(): Promise<Db> {
  const loadDataDir = await (template ??= makeTemplate());
  return drizzle(new PGlite({ loadDataDir }), { schema });
}

/** One loan and the whole history, as its page would show them. */
export async function openLoan(db: Db, number: number, today: string) {
  const { entries, books } = await openLoans(db, today);
  return { entries, book: books.find((b) => b.number === number) ?? newBook(number) };
}
