import { sql } from "drizzle-orm";
import { beforeEach, expect, test } from "vitest";
import type { Db } from "@/db/client";
import { history } from "@/db/schema";
import { createLender } from "@/lib/accounts";
import { findBrokenEntry, readHistory, record } from "@/lib/history";
import { CODE, freshDb, LENDER } from "./helpers";

let db: Db;
let actor: { id: string; name: string };
const add = (details = {}) => db.transaction((tx) => record(tx, actor, "test", details));

beforeEach(async () => {
  db = await freshDb();
  await createLender(db, LENDER, CODE, "home");
  const [first] = await readHistory(db);
  actor = { id: first!.actorId!, name: first!.actorName };
});

test("entries record who, what and when, and survive being read back", async () => {
  await add({ zebra: 1, apple: "₹6,00,000", nested: null });
  const entries = await readHistory(db);
  expect(entries[1]).toMatchObject({ seq: 2, actorName: "Asha", action: "test" });
  expect(Math.abs(Date.now() - entries[1]!.at.getTime())).toBeLessThan(20_000);
  expect(findBrokenEntry(entries)).toBeNull();
});

test("entries added at the same moment stay in one unbroken line", async () => {
  await Promise.all(Array.from({ length: 10 }, (_, i) => add({ i })));
  const entries = await readHistory(db);
  expect(entries.map((e) => e.seq)).toEqual(Array.from({ length: 11 }, (_, i) => i + 1));
  expect(findBrokenEntry(entries)).toBeNull();
});

test("a failed change leaves no history entry", async () => {
  await expect(db.transaction(async (tx) => { await record(tx, actor, "test"); throw new Error("stop"); })).rejects.toThrow("stop");
  expect(await readHistory(db)).toHaveLength(1);
});

test("the database refuses to change, delete or empty the history", async () => {
  const refused = async (run: Promise<unknown>) => {
    const error = await run.then(() => null, (e: Error) => e);
    expect(String((error?.cause as Error | undefined)?.message ?? error?.message)).toContain("cannot be changed");
  };
  await refused(db.update(history).set({ actorName: "Someone else" }).execute());
  await refused(db.delete(history).execute());
  await refused(db.execute(sql`truncate history`).then(() => undefined));
  expect(await readHistory(db)).toHaveLength(1);
});

test("tampering is found when the owner bypasses the protection", async () => {
  await add({ amount: 5000 });
  await add();
  await db.execute(sql`alter table history disable trigger all`);
  await db.execute(sql`update history set details = '{"amount": 1}' where seq = 2`);
  expect(findBrokenEntry(await readHistory(db))).toBe(2);
  await db.execute(sql`delete from history where seq = 2`);
  expect(findBrokenEntry(await readHistory(db))).toBe(2);
});
