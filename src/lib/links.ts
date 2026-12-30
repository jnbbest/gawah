import { randomBytes } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { Db } from "@/db/client";
import { attempts, links, people, sessions } from "@/db/schema";
import { bothPeople, isSetupCode, newAccount, sha256, startSession, TOO_MANY, type Person, type Result, type Role } from "./accounts";
import { allowAttempt, clearAttempts } from "./attempts";
import { lockHistory, readHistory, record } from "./history";
import { openBooks } from "./loan/book";

export const INVITE_DAYS = 7;
export const RESET_HOURS = 24;

type Kind = "invite" | "reset";
export type LinkResult = { ok: true; token: string } | { ok: false; error: string };
const EXPIRED = "This link has expired or was already used. Ask for a new one.";

async function newLink(tx: Db, kind: Kind, role: Role, by: Person, hours: number): Promise<string> {
  // A new link always replaces the older one.
  await tx.delete(links).where(and(eq(links.kind, kind), eq(links.role, role), isNull(links.usedAt)));
  const token = randomBytes(32).toString("base64url");
  await tx.insert(links).values({
    tokenHash: sha256(token).toString("hex"), kind, role, createdBy: by.id, expiresAt: new Date(Date.now() + hours * 60 * 60_000),
  });
  return token;
}

const usable = (token: string, kind: Kind) =>
  and(eq(links.tokenHash, sha256(token).toString("hex")), eq(links.kind, kind), isNull(links.usedAt), gt(links.expiresAt, new Date()));

/** Looks without using the link up, so message previews cannot break it. */
export async function peekLink(db: Db, kind: Kind, token: string): Promise<{ role: Role; madeBy: string } | null> {
  const [found] = await db
    .select({ role: links.role, madeBy: people.name })
    .from(links)
    .innerJoin(people, eq(people.id, links.createdBy))
    .where(usable(token, kind));
  return found ?? null;
}

/** Marks the link as used. Of two people using it at the same moment, only one succeeds. */
async function useLink(tx: Db, kind: Kind, token: string) {
  const [used] = await tx.update(links).set({ usedAt: new Date() }).where(usable(token, kind)).returning();
  return used;
}

export async function createInvite(db: Db, by: Person): Promise<LinkResult> {
  if (by.role !== "lender") return { ok: false, error: "Only the lender can invite the borrower." };
  return db.transaction(async (tx) => {
    await lockHistory(tx);
    if ((await bothPeople(tx)).borrower) return { ok: false, error: "The borrower has already joined." };
    if (!openBooks(await readHistory(tx)).some((book) => book.proposal)) return { ok: false, error: "Write the loan terms first." };
    const token = await newLink(tx, "invite", "borrower", by, INVITE_DAYS * 24);
    await record(tx, by, "invite.created", { days: INVITE_DAYS });
    return { ok: true, token };
  });
}

export async function acceptInvite(db: Db, token: string, input: { name: string; password: string }): Promise<Result> {
  const parsed = newAccount.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  // Links are far too long to guess, so tries are not limited. That would let a stranger block the real person.
  if (!(await peekLink(db, "invite", token))) return { ok: false, error: EXPIRED };

  const passwordHash = await hash(parsed.data.password);
  return db.transaction(async (tx) => {
    await lockHistory(tx);
    if (!(await useLink(tx, "invite", token))) return { ok: false, error: EXPIRED };
    const [borrower] = await tx
      .insert(people)
      .values({ role: "borrower", name: parsed.data.name, passwordHash })
      .onConflictDoNothing()
      .returning();
    if (!borrower) return { ok: false, error: "The borrower has already joined. Sign in instead." };
    await record(tx, borrower, "account.created", { role: "borrower" });
    return { ok: true, ...(await startSession(tx, borrower)) };
  });
}

/** Each person makes the reset link for the other one, so no email service is needed. */
export async function createReset(db: Db, by: Person): Promise<LinkResult> {
  return db.transaction(async (tx) => {
    await lockHistory(tx);
    const both = await bothPeople(tx);
    const other = by.role === "lender" ? both.borrower : both.lender;
    if (!other) return { ok: false, error: "The borrower has not joined yet." };
    const token = await newLink(tx, "reset", other.role, by, RESET_HOURS);
    await record(tx, by, "reset.link_created", { for: other.name, hours: RESET_HOURS });
    return { ok: true, token };
  });
}

const waitingReset = (role: Role) => and(eq(links.kind, "reset"), eq(links.role, role), isNull(links.usedAt));

/** Whether someone made a reset link for this person that still works. */
export async function hasWaitingReset(db: Db, person: Person): Promise<boolean> {
  const found = await db.select({ role: links.role }).from(links).where(and(waitingReset(person.role), gt(links.expiresAt, new Date())));
  return found.length > 0;
}

export async function cancelReset(db: Db, person: Person): Promise<void> {
  await db.transaction(async (tx) => {
    await lockHistory(tx);
    const removed = await tx.delete(links).where(waitingReset(person.role)).returning();
    if (removed.length > 0) await record(tx, person, "reset.cancelled");
  });
}

/** Changes the password, signs out every device and stops any other reset link. */
async function replacePassword(tx: Db, role: Role, passwordHash: string) {
  const [person] = await tx.update(people).set({ passwordHash }).where(eq(people.role, role)).returning();
  if (!person) return undefined;
  await tx.delete(sessions).where(eq(sessions.personId, person.id));
  await tx.delete(links).where(waitingReset(role));
  await tx.delete(attempts).where(eq(attempts.action, `sign-in:${role}`));
  return person;
}

export async function useReset(db: Db, token: string, password: string): Promise<Result> {
  const parsed = newAccount.shape.password.safeParse(password);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the password." };
  const link = await peekLink(db, "reset", token);
  if (!link) return { ok: false, error: EXPIRED };

  const passwordHash = await hash(parsed.data);
  return db.transaction(async (tx) => {
    await lockHistory(tx);
    const used = await useLink(tx, "reset", token);
    const person = used && (await replacePassword(tx, used.role, passwordHash));
    if (!person) return { ok: false, error: EXPIRED };
    await record(tx, person, "account.password_reset", { linkMadeBy: link.madeBy });
    return { ok: true, ...(await startSession(tx, person)) };
  });
}

/**
 * For a lender nobody can help, for example before the borrower joins. It needs the
 * setup code, which only the person hosting this copy has.
 */
export async function recoverLender(
  db: Db,
  input: { setupCode: string; password: string },
  expectedCode: string | undefined,
  visitor: string,
): Promise<Result> {
  const parsed = newAccount.shape.password.safeParse(input.password);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the password." };
  if (!(await allowAttempt(db, "setup", visitor))) return { ok: false, error: TOO_MANY };
  if (!isSetupCode(input.setupCode, expectedCode)) {
    return { ok: false, error: "That setup code is not right." };
  }
  const passwordHash = await hash(parsed.data);
  return db.transaction(async (tx) => {
    await lockHistory(tx);
    const lender = await replacePassword(tx, "lender", passwordHash);
    if (!lender) return { ok: false, error: "This copy has not been set up yet." };
    await record(tx, lender, "account.recovered");
    await clearAttempts(tx, "setup", visitor);
    return { ok: true, ...(await startSession(tx, lender)) };
  });
}
