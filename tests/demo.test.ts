import { expect, test } from "vitest";
import { DEMO_PEOPLE, newDemo, play, readDemo } from "@/lib/demo";
import { describe } from "@/lib/describe";
import { openBooks, positionOn } from "@/lib/loan/book";
import { addDays, type Day } from "@/lib/loan/dates";
import { decideAnswer, decideMark } from "@/lib/loan/decide";
import type { HistoryEntry } from "@/lib/history";

const { lender, borrower } = DEMO_PEOPLE;
const bookOf = (entries: HistoryEntry[]) => openBooks(entries)[0]!;

test("on any day, the made-up loan has confirmed payments, one waiting and one missed", () => {
  for (let day: Day = "2027-01-01"; day < "2028-04-01"; day = addDays(day, 1)) {
    const { entries } = newDemo(day);
    const book = bookOf(entries);
    const position = positionOn(book, day)!;
    expect(book.payments.map((p) => p.status), day).toEqual(["confirmed", "confirmed", "confirmed", "waiting"]);
    expect(position.dues.map((d) => d.missedPrincipal + d.missedInterest > 0), day).toEqual([false, false, true, false, false]);
    expect(position.dueNow, day).toBe(9_000_00);
    expect(entries.filter((e) => e.action === "rules.applied"), day).toHaveLength(1);
    expect(entries.every((e, i) => i === 0 || e.at >= entries[i - 1]!.at), day).toBe(true);
    for (const entry of entries) expect(describe(entry)).not.toMatch(/undefined|NaN/);
  }
});

test("a payment marked by one person counts only after the other confirms it", () => {
  const today = "2027-03-10";
  const start = newDemo(today).entries;
  const owed = (entries: HistoryEntry[]) => positionOn(bookOf(entries), today)!.balance;
  const waiting = bookOf(start).payments.at(-1)!.seq;
  expect(play(start, borrower, today, decideAnswer(waiting, "confirm")).outcome).toMatchObject({ ok: false, error: "The other person needs to confirm this payment." });
  const confirmed = play(start, lender, today, decideAnswer(waiting, "confirm")).entries;
  expect(owed(confirmed)).toBe(owed(start) - 9_000_00);

  const extra = { amount: 5_000_00, paidOn: today, kind: "prepayment" as const, month: null, note: "" };
  const marked = play(confirmed, lender, today, decideMark(extra));
  expect(marked.outcome).toEqual({ ok: true });
  expect(owed(marked.entries)).toBe(owed(confirmed));
  const done = play(marked.entries, borrower, today, decideAnswer(marked.entries.length, "confirm"));
  expect(owed(done.entries)).toBe(owed(confirmed) - 5_000_00);
  expect(play(done.entries, lender, today, decideMark(extra)).outcome).toMatchObject({ ok: false, ask: expect.any(String) });
});

test("a saved demo is read back, and anything unusable starts a fresh one", () => {
  const today = "2027-03-10";
  const demo = newDemo(today);
  const moved = { ...demo, entries: play(demo.entries, borrower, today, decideAnswer(bookOf(demo.entries).payments.at(-1)!.seq, "withdraw")).entries };
  expect(readDemo(JSON.stringify(moved), addDays(today, 2)).entries).toEqual(moved.entries);
  for (const bad of [null, "", "{", "null", "[]", '{"startedOn":"2027-03-10"}', '{"startedOn":"2027-03-10","entries":[]}', '{"startedOn":"2027-03-10","entries":[{"action":"payment.marked"}]}']) {
    expect(readDemo(bad, today)).toEqual(demo);
  }
  expect(readDemo(JSON.stringify(moved), addDays(today, 8)).startedOn).toBe(addDays(today, 8));
});
