import { and, count, eq, gt, lt } from "drizzle-orm";
import type { Db } from "@/db/client";
import { attempts } from "@/db/schema";

const WINDOW_MS = 15 * 60_000;
const PER_VISITOR = 5;
// Much higher, so that a stranger cannot easily lock the real owner out.
const PER_ACTION = 50;

/**
 * Counts this try before the password is checked, so many tries sent at the
 * same moment cannot slip past the limit. Returns false when there were too many.
 */
export async function allowAttempt(db: Db, action: string, visitor: string, now = new Date()): Promise<boolean> {
  await db.delete(attempts).where(lt(attempts.at, new Date(now.getTime() - 24 * 60 * 60_000)));
  const [mine] = await db.insert(attempts).values({ action, visitor, at: now }).returning({ id: attempts.id });

  const recent = and(eq(attempts.action, action), gt(attempts.at, new Date(now.getTime() - WINDOW_MS)));
  const [total] = await db.select({ n: count() }).from(attempts).where(recent);
  const [own] = await db.select({ n: count() }).from(attempts).where(and(recent, eq(attempts.visitor, visitor)));
  if ((own?.n ?? 0) <= PER_VISITOR && (total?.n ?? 0) <= PER_ACTION) return true;

  // A refused try is not counted, so waiting 15 minutes is always enough.
  if (mine) await db.delete(attempts).where(eq(attempts.id, mine.id));
  return false;
}

export async function clearAttempts(db: Db, action: string, visitor: string): Promise<void> {
  await db.delete(attempts).where(and(eq(attempts.action, action), eq(attempts.visitor, visitor)));
}
