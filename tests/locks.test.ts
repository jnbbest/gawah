import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, test } from "vitest";
import type { Db } from "@/db/client";
import * as schema from "@/db/schema";
import { bothPeople, createLender, signIn, signOut } from "@/lib/accounts";
import { acceptInvite, cancelReset, createInvite, createReset, recoverLender, useReset } from "@/lib/links";
import { acceptTerms, dropTerms, markPayment, openLoans, proposeTerms } from "@/lib/loan/actions";
import { CODE, LENDER, openLoan } from "./helpers";

test("every action takes the history lock before it reads or writes anything else", async () => {
  // This database runs one action at a time, so a missing lock would not show up as a wrong result here.
  const queries: string[] = [];
  const client = new PGlite();
  const db: Db = drizzle(client, { schema, logger: { logQuery: (query) => { queries.push(query); } } });
  await migrate(drizzle(client, { schema }), { migrationsFolder: "./drizzle" });
  const starts: number[] = [];
  const transaction = db.transaction.bind(db);
  db.transaction = ((...args: Parameters<typeof transaction>) => { starts.push(queries.length); return transaction(...args); }) as typeof db.transaction;
  const run = async <T,>(name: string, action: () => Promise<T>): Promise<T> => {
    queries.length = 0;
    starts.length = 0;
    const result = await action();
    expect(starts.length, `${name} uses a transaction`).toBeGreaterThan(0);
    for (const start of starts) expect(queries[start], name).toContain("pg_advisory_xact_lock");
    return result;
  };
  const token = (r: { ok: boolean; token?: string }) => r.token ?? "";

  const terms = {
    amount: 1_00_000_00, givenOn: "2026-01-01", firstDueOn: "2026-02-01", instalments: 12, yearlyRate: 1200, style: "emi" as const, holidayMonths: 0,
    holidayInterest: true, prepayEffect: "shorten" as const, prepayCharge: 0, graceDays: 30, compound: true, lateFee: 0, notes: "",
  };
  await run("set up", () => createLender(db, LENDER, ` ${CODE}\n`, "a"));
  const lender = (await bothPeople(db)).lender!;
  await run("propose", () => proposeTerms(db, lender, 1, terms, null, "2026-01-01"));
  const invite = await run("invite", () => createInvite(db, lender));
  await run("join", () => acceptInvite(db, token(invite), { name: "Ravi", password: "another long password" }));
  const borrower = (await bothPeople(db)).borrower!;
  const { book } = await openLoan(db, 1, "2026-01-01");
  await run("accept", () => acceptTerms(db, borrower, 1, book.proposal!.seq, "2026-01-01"));
  await run("mark", () => markPayment(db, borrower, 1, { amount: 100_00, paidOn: "2026-01-02", kind: "instalment", note: "" }, "2026-01-02"));
  await run("late charges", () => openLoans(db, "2026-06-01"));
  await proposeTerms(db, lender, 2, terms, null, "2026-06-01");
  const second = (await openLoan(db, 2, "2026-06-01")).book.proposal!.seq;
  await run("drop", () => dropTerms(db, lender, 2, second, "2026-06-01"));
  await run("reset link", () => createReset(db, lender));
  await run("cancel reset", () => cancelReset(db, borrower));
  const reset = await createReset(db, lender);
  await run("use reset", () => useReset(db, token(reset), "a brand new password"));
  await run("recover", () => recoverLender(db, { setupCode: CODE, password: "yet another password" }, CODE, "a"));
  const session = await run("sign in", () => signIn(db, { role: "lender", password: "yet another password" }, "a"));
  await run("sign out", () => signOut(db, token(session)));
});
