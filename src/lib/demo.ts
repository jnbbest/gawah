/** The made-up loan behind /demo. It lives only in the visitor's browser and uses the same rules as a real one. */
import type { Person, Role } from "./accounts";
import type { Actor, Details, HistoryEntry } from "./history";
import { openBooks } from "./loan/book";
import { addDays, addMonths, isDay, type Day } from "./loan/dates";
import { missingRules, RULES, workingDay, type Decide, type Outcome } from "./loan/decide";
import { monthsForEmi } from "./loan/engine";
import type { Terms } from "./loan/terms";

export const DEMO_PEOPLE: Record<Role, Person> = {
  lender: { id: "demo-lender", name: "Asha", role: "lender" },
  borrower: { id: "demo-borrower", name: "Ravi", role: "borrower" },
};
/** An old demo would show many more missed months, so it starts again after a week. */
const KEEP_DAYS = 7;

export type Demo = { startedOn: Day; entries: HistoryEntry[] };

/** Demo entries are not linked to each other. Only the live site can promise that nobody changed them. */
const add = (entries: HistoryEntry[], actor: Actor, action: string, details: Details, at: Date): HistoryEntry[] => [
  ...entries,
  { seq: entries.length + 1, at, actorId: actor.id, actorName: actor.name, action, details, previousHash: "", hash: "" },
];

function applyRules(entries: HistoryEntry[], today: Day, at: Date): HistoryEntry[] {
  for (const book of openBooks(entries)) {
    const missing = missingRules(book, workingDay(book, today));
    if (missing) entries = add(entries, RULES, "rules.applied", { ...missing, loan: book.number }, at);
  }
  return entries;
}

/** Asha lent Ravi ₹1,00,000. Two months are paid, one was missed, the next is paid and the latest waits for Asha. */
export function newDemo(today: Day): Demo {
  const { lender, borrower } = DEMO_PEOPLE;
  const firstDueOn = addMonths(addDays(today, -4), -4);
  const due = (month: number) => addMonths(firstDueOn, month);
  const evening = (day: Day, hour = 19) => new Date(`${day}T${hour}:30:00+05:30`);
  const givenOn = addMonths(firstDueOn, -1);
  const draft: Terms = {
    amount: 1_00_000_00, givenOn, firstDueOn, instalments: 12, yearlyRate: 1200, style: "emi", holidayMonths: 0, holidayInterest: true,
    prepayEffect: "shorten", prepayCharge: 0, graceDays: 30, compound: true, lateFee: 0, notes: "For Ravi’s shop",
  };
  const terms = { ...draft, emi: 9_000_00, instalments: monthsForEmi(draft, 9_000_00) ?? 12 };

  let entries: HistoryEntry[] = [];
  const mark = (month: number, paidOn: Day) => {
    const payment = { amount: 9_000_00, paidOn, kind: "instalment", month: due(month), note: "UPI", loan: 1 };
    entries = add(entries, borrower, "payment.marked", payment, evening(paidOn));
    return { payment: entries.length, amount: payment.amount, paidOn, loan: 1 };
  };
  const paid = (month: number, paidOn: Day) => {
    const details = mark(month, paidOn);
    entries = add(entries, lender, "payment.confirmed", details, evening(paidOn, 21));
  };
  entries = add(entries, lender, "loan.proposed", { terms, paid: [], loan: 1 }, evening(givenOn, 18));
  entries = add(entries, borrower, "loan.accepted", { proposal: 1, terms, paid: [], loan: 1 }, evening(givenOn));
  paid(0, due(0));
  paid(1, addDays(due(1), 3));
  // Nothing is paid for the third month, so it counts as missed when its grace days are over.
  const missedOn = addDays(due(2), 31);
  entries = applyRules(entries, missedOn, evening(missedOn, 10));
  paid(3, addDays(due(3), 3));
  mark(4, due(4));
  return { startedOn: today, entries: applyRules(entries, today, evening(today, 10)) };
}

/** Does something as one of the two people, by the same rules as the live site. */
export function play(entries: HistoryEntry[], person: Person, today: Day, decide: Decide, at = new Date()): { outcome: Outcome; entries: HistoryEntry[] } {
  const current = applyRules(entries, today, at);
  const books = openBooks(current);
  const book = books[0]!;
  const decision = decide({ book, books, today: workingDay(book, today), person, borrowerJoined: true });
  if ("ok" in decision) return { outcome: decision, entries: current };
  return { outcome: { ok: true }, entries: applyRules(add(current, person, decision.action, { ...decision.details, loan: 1 }, at), today, at) };
}

/** Reads a demo saved in the browser. Anything unreadable, unfinished or old gives a fresh one. */
export function readDemo(saved: string | null, today: Day): Demo {
  try {
    const demo = JSON.parse(saved ?? "") as Demo;
    if (!isDay(demo.startedOn) || demo.startedOn > today || addDays(demo.startedOn, KEEP_DAYS) < today) return newDemo(today);
    const entries = applyRules(demo.entries.map((e) => ({ ...e, at: new Date(e.at) })), today, new Date());
    if (!openBooks(entries)[0]?.loan || entries.some((e) => Number.isNaN(e.at.getTime()))) return newDemo(today);
    return { startedOn: demo.startedOn, entries };
  } catch {
    return newDemo(today);
  }
}
