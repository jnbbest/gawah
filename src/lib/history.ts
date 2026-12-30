import { createHash } from "node:crypto";
import { asc, desc, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { history } from "@/db/schema";

export type HistoryEntry = typeof history.$inferSelect;
export type Actor = { id: string | null; name: string };
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
export type Details = { [key: string]: Json };

/** Used when the agreed rules, not a person, change the balance. */
export const RULES: Actor = { id: null, name: "Agreed rules" };

const FIRST = "0".repeat(64);
const HISTORY_LOCK = 471_001;

/** Same data always gives the same text, whatever order the keys are in. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const pairs = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${pairs.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function hashEntry(entry: Omit<HistoryEntry, "hash">): string {
  const { seq, at, actorId, actorName, action, details, previousHash } = entry;
  return createHash("sha256")
    .update(canonical({ seq, at: at.toISOString(), actorId, actorName, action, details, previousHash }))
    .digest("hex");
}

/** Held until the transaction ends, so two people can never act on the same old state. */
export async function lockHistory(tx: Db): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(${HISTORY_LOCK})`);
}

/**
 * Adds one entry, linked to the entry before it. Call it inside the same
 * transaction as the change it describes, so neither is saved without the other.
 */
export async function record(
  tx: Db,
  actor: Actor,
  action: string,
  details: Details = {},
): Promise<void> {
  await lockHistory(tx);
  const [last] = await tx.select().from(history).orderBy(desc(history.seq)).limit(1);
  const entry = {
    seq: (last?.seq ?? 0) + 1,
    at: new Date(),
    actorId: actor.id,
    actorName: actor.name,
    action,
    details,
    previousHash: last?.hash ?? FIRST,
  };
  await tx.insert(history).values({ ...entry, hash: hashEntry(entry) });
}

export async function readHistory(db: Db): Promise<HistoryEntry[]> {
  return db.select().from(history).orderBy(asc(history.seq));
}

/** Returns the number of the first entry that does not fit, or null if all is well. */
export function findBrokenEntry(entries: HistoryEntry[]): number | null {
  let previousHash = FIRST;
  for (const [i, entry] of entries.entries()) {
    if (entry.seq !== i + 1 || entry.previousHash !== previousHash || entry.hash !== hashEntry(entry)) return i + 1;
    previousHash = entry.hash;
  }
  return null;
}
