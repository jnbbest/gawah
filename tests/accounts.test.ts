import { eq } from "drizzle-orm";
import { beforeEach, expect, test } from "vitest";
import type { Db } from "@/db/client";
import { attempts, people, sessions } from "@/db/schema";
import { createLender, findPerson, needsSetup, signIn, signOut, type Result } from "@/lib/accounts";
import { allowAttempt, KNOWN_DEVICE } from "@/lib/attempts";
import { readHistory } from "@/lib/history";
import { CODE, freshDb, LENDER } from "./helpers";

let db: Db;
beforeEach(async () => { db = await freshDb(); });

const setup = () => createLender(db, LENDER, CODE, "home");
const tokenOf = (result: Result) => {
  if (!result.ok) throw new Error(result.error);
  return result.token;
};

test("the right setup code creates the lender and signs them in", async () => {
  expect(await needsSetup(db)).toBe(true);
  const token = tokenOf(await setup());
  expect(await findPerson(db, token)).toMatchObject({ name: "Asha", role: "lender" });
  expect(await needsSetup(db)).toBe(false);
});

test("a stranger without the code cannot claim the copy", async () => {
  expect((await createLender(db, { ...LENDER, setupCode: "guess" }, CODE, "x")).ok).toBe(false);
  expect(await db.select().from(people)).toHaveLength(0);
});

test("a missing or short setup code closes setup, even if it matches", async () => {
  expect((await createLender(db, { ...LENDER, setupCode: "" }, undefined, "x")).ok).toBe(false);
  expect((await createLender(db, { ...LENDER, setupCode: "short" }, "short", "x")).ok).toBe(false);
});

test("setup works only once, even when sent twice at the same moment", async () => {
  const results = await Promise.all([setup(), setup()]);
  expect(results.filter((r) => r.ok)).toHaveLength(1);
  expect((await setup()).ok).toBe(false);
  expect(await db.select().from(people)).toHaveLength(1);
});

test("weak passwords and blank names are refused", async () => {
  expect((await createLender(db, { ...LENDER, password: "short" }, CODE, "x")).ok).toBe(false);
  expect((await createLender(db, { ...LENDER, name: "   " }, CODE, "x")).ok).toBe(false);
});

test("neither the password nor the session cookie is stored readably", async () => {
  const token = tokenOf(await setup());
  const stored = JSON.stringify([await db.select().from(people), await db.select().from(sessions)]);
  expect(stored).not.toContain(LENDER.password);
  expect(stored).not.toContain(token);
  expect(stored).toContain("$argon2id$");
});

test("signing in needs the right password and an existing account", async () => {
  expect((await signIn(db, { role: "lender", password: LENDER.password }, "x")).ok).toBe(false);
  await setup();
  expect((await signIn(db, { role: "lender", password: "wrong password" }, "x")).ok).toBe(false);
  expect((await signIn(db, { role: "lender", password: LENDER.password }, "x")).ok).toBe(true);
  expect((await signIn(db, { role: "borrower", password: LENDER.password }, "x")).ok).toBe(false);
});

test("five wrong tries block that visitor but not the owner elsewhere", async () => {
  await setup();
  for (let i = 0; i < 5; i++) await signIn(db, { role: "lender", password: "wrong password" }, "stranger");
  const blocked = await signIn(db, { role: "lender", password: LENDER.password }, "stranger");
  expect(blocked).toMatchObject({ ok: false, error: expect.stringContaining("Too many") });
  expect((await signIn(db, { role: "lender", password: LENDER.password }, "home")).ok).toBe(true);
});

test("sending many tries at once does not get past the limit", async () => {
  const allowed = await Promise.all(Array.from({ length: 20 }, () => allowAttempt(db, "a", "x")));
  expect(allowed.filter(Boolean).length).toBeLessThanOrEqual(5);
});

test("the block ends after 15 minutes, even if tries continued", async () => {
  const start = Date.now();
  const at = (minutes: number) => new Date(start + minutes * 60_000);
  for (let i = 0; i < 5; i++) await allowAttempt(db, "a", "x", at(0));
  expect(await allowAttempt(db, "a", "x", at(14))).toBe(false);
  expect(await allowAttempt(db, "a", "x", at(15.1))).toBe(true);
});

test("many visitors together also reach a limit", async () => {
  const action = "sign-in:lender";
  await db.insert(attempts).values(Array.from({ length: 200 }, (_, i) => ({ action, visitor: `v${i}`, at: new Date() })));
  expect(await allowAttempt(db, action, "someone new")).toBe(false);
  // A device that has signed in before is not locked out by strangers.
  expect(await allowAttempt(db, action, `${KNOWN_DEVICE}abc`)).toBe(true);
});

test("signing out ends the session", async () => {
  const token = tokenOf(await setup());
  await signOut(db, token);
  await signOut(db, token);
  expect(await findPerson(db, token)).toBeNull();
  expect((await readHistory(db)).map((e) => e.action)).toEqual(["account.created", "account.signed_out"]);
});

test("an expired or made-up session is refused", async () => {
  const token = tokenOf(await setup());
  expect(await findPerson(db, "made-up")).toBeNull();
  const lender = await findPerson(db, token);
  await db.update(sessions).set({ expiresAt: new Date(Date.now() - 1) }).where(eq(sessions.personId, lender!.id));
  expect(await findPerson(db, token)).toBeNull();
});
