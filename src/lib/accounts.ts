import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import { and, eq, gt, lt } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { people, sessions } from "@/db/schema";
import { allowAttempt, clearAttempts } from "./attempts";
import { lockHistory, record } from "./history";

export const SESSION_DAYS = 14;
const MIN_SETUP_CODE = 16;

export type Role = "lender" | "borrower";
export type Person = { id: string; name: string; role: Role };
export type Result = { ok: true; token: string; expiresAt: Date; role: Role } | { ok: false; error: string };

export const TOO_MANY = "Too many tries. Please wait 15 minutes, then try again.";
export const sha256 = (text: string) => createHash("sha256").update(text).digest();

export const newAccount = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(80, "Use a shorter name."),
  password: z.string().min(10, "Use at least 10 characters for the password.").max(200, "Use a shorter password."),
});

export async function needsSetup(db: Db): Promise<boolean> {
  const [lender] = await db.select({ id: people.id }).from(people).where(eq(people.role, "lender"));
  return !lender;
}

export async function startSession(db: Db, person: { id: string; role: Role }): Promise<{ token: string; expiresAt: Date; role: Role }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60_000);
  await db.insert(sessions).values({ tokenHash: sha256(token).toString("hex"), personId: person.id, expiresAt });
  return { token, expiresAt, role: person.role };
}

/** Spaces around either code are ignored, because they are easily pasted by mistake. */
export function isSetupCode(typed: string, expected = ""): boolean {
  const code = expected.trim();
  return code.length >= MIN_SETUP_CODE && timingSafeEqual(sha256(typed.trim()), sha256(code));
}

export async function createLender(
  db: Db,
  input: { setupCode: string; name: string; password: string },
  expectedCode: string | undefined,
  visitor: string,
): Promise<Result> {
  if ((expectedCode ?? "").trim().length < MIN_SETUP_CODE) {
    return { ok: false, error: `This copy has no setup code yet. Set SETUP_CODE to at least ${MIN_SETUP_CODE} characters, then restart or redeploy.` };
  }
  const parsed = newAccount.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  if (!(await allowAttempt(db, "setup", visitor))) return { ok: false, error: TOO_MANY };
  if (!isSetupCode(input.setupCode, expectedCode)) {
    return { ok: false, error: "That setup code is not right." };
  }

  const passwordHash = await hash(parsed.data.password);
  return db.transaction(async (tx) => {
    await lockHistory(tx);
    const [lender] = await tx
      .insert(people)
      .values({ role: "lender", name: parsed.data.name, passwordHash })
      .onConflictDoNothing()
      .returning();
    if (!lender) return { ok: false, error: "This copy already has a lender. Sign in instead." };
    await record(tx, lender, "account.created", { role: "lender" });
    await clearAttempts(tx, "setup", visitor);
    return { ok: true, ...(await startSession(tx, lender)) };
  });
}

// Checked when no account exists, so the reply takes as long as a wrong password.
let decoy: Promise<string> | undefined;

export async function signIn(db: Db, input: { role: Role; password: string }, visitor: string): Promise<Result> {
  const action = `sign-in:${input.role}`;
  if (!(await allowAttempt(db, action, visitor))) return { ok: false, error: TOO_MANY };

  const [person] = await db.select().from(people).where(eq(people.role, input.role));
  const storedHash = person?.passwordHash ?? (await (decoy ??= hash(randomBytes(16))));
  const matches = input.password.length <= 200 && (await verify(storedHash, input.password));
  if (!person || !matches) return { ok: false, error: "That password is not right." };

  return db.transaction(async (tx) => {
    // Always the first lock, so two actions can never wait for each other.
    await lockHistory(tx);
    await clearAttempts(tx, action, visitor);
    await tx.delete(sessions).where(lt(sessions.expiresAt, new Date()));
    await record(tx, person, "account.signed_in");
    return { ok: true, ...(await startSession(tx, person)) };
  });
}

export async function bothPeople(db: Db): Promise<{ lender?: Person; borrower?: Person }> {
  const rows = await db.select({ id: people.id, name: people.name, role: people.role }).from(people);
  return { lender: rows.find((p) => p.role === "lender"), borrower: rows.find((p) => p.role === "borrower") };
}

export async function findPerson(db: Db, token: string): Promise<Person | null> {
  const [found] = await db
    .select({ id: people.id, name: people.name, role: people.role })
    .from(sessions)
    .innerJoin(people, eq(people.id, sessions.personId))
    .where(and(eq(sessions.tokenHash, sha256(token).toString("hex")), gt(sessions.expiresAt, new Date())));
  return found ?? null;
}

export async function signOut(db: Db, token: string): Promise<void> {
  const person = await findPerson(db, token);
  if (!person) return;
  await db.transaction(async (tx) => {
    await lockHistory(tx);
    const ended = await tx.delete(sessions).where(eq(sessions.tokenHash, sha256(token).toString("hex"))).returning();
    if (ended.length > 0) await record(tx, person, "account.signed_out");
  });
}
