import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { people } from "@/db/schema";
import type { Person } from "./accounts";
import { describe } from "./describe";
import type { HistoryEntry } from "./history";
import { liveBooks, positionOn, type Book } from "./loan/book";
import type { Day } from "./loan/dates";

const WORTH_SAVING = new Set(["loan.accepted", "payment.confirmed", "payment.cancelled", "change.accepted"]);

/** True when the two people agreed something after this person last saved a copy. */
export async function needsDownload(db: Db, person: Person, entries: HistoryEntry[]): Promise<boolean> {
  const [row] = await db.select({ last: people.lastDownload }).from(people).where(eq(people.id, person.id));
  return entries.some((e) => WORTH_SAVING.has(e.action) && e.seq > (row?.last ?? 0));
}

export async function noteDownload(db: Db, person: Person, entries: HistoryEntry[]): Promise<void> {
  await db.update(people).set({ lastDownload: entries.at(-1)?.seq ?? 0 }).where(eq(people.id, person.id));
}

/** Everything needed to check the record later without this site. Amounts are in paise. */
export function dataFile(people: Person[], entries: HistoryEntry[], books: Book[], today: Day) {
  return {
    app: "Gawah",
    format: 2,
    downloadedAt: new Date().toISOString(),
    amountsIn: "paise",
    people: people.map(({ id, name, role }) => ({ id, name, role })),
    loans: liveBooks(books).map((book) => {
      const position = positionOn(book, today);
      return {
        loan: book.number, name: book.name,
        position: position && {
          on: today, closed: position.closed, balance: position.balance, lateFees: position.fees, dueNow: position.dueNow,
          paidAhead: position.credit, terms: position.terms, upcoming: position.upcoming,
        },
        payments: book.payments,
      };
    }),
    history: entries.map((entry) => ({ ...entry, text: `${entry.actorName} ${describe(entry)}` })),
  };
}
