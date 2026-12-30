import { eq } from "drizzle-orm";
import { beforeEach, describe as group, expect, test } from "vitest";
import type { Db } from "@/db/client";
import { links, sessions } from "@/db/schema";
import { bothPeople, createLender, findPerson, signIn, type Person } from "@/lib/accounts";
import { describe } from "@/lib/describe";
import { findBrokenEntry, readHistory, record } from "@/lib/history";
import { acceptInvite, cancelReset, createInvite, createReset, hasWaitingReset, peekLink, recoverLender, useReset } from "@/lib/links";
import { acceptTerms, answerChange, answerPayment, dropTerms, markPayment, openLoans, proposeChange, proposeTerms } from "@/lib/loan/actions";
import { costOfWaiting, liveBooks, positionOn } from "@/lib/loan/book";
import type { Terms } from "@/lib/loan/terms";
import { dataFile } from "@/lib/download";
import { historyPdf } from "@/lib/pdf";
import { CODE, freshDb, LENDER, openLoan } from "./helpers";

const terms: Terms = {
  amount: 6_00_000_00, givenOn: "2026-01-01", firstDueOn: "2026-02-01", instalments: 12, yearlyRate: 1200,
  style: "interest_only", holidayMonths: 0, holidayInterest: true, prepayEffect: "shorten", prepayCharge: 0,
  graceDays: 30, compound: true, lateFee: 0, notes: "For the shop",
};
const BORROWER = { name: "Ravi", password: "another long password" };
let db: Db;
let lender: Person;
let borrower: Person;

const tokenOf = (r: { ok: boolean; token?: string; error?: string }) => { if (!r.token) throw new Error(r.error); return r.token; };
const latest = async () => (await openLoan(db, 1, "2026-01-01")).book;
const problem = (text: string) => ({ ok: false, error: expect.stringContaining(text) });
const actions = async () => (await readHistory(db)).map((e) => e.action);

async function invite() {
  await proposeTerms(db, lender, 1, terms, null, "2026-01-01");
  return tokenOf(await createInvite(db, lender));
}
async function join() {
  tokenOf(await acceptInvite(db, await invite(), BORROWER));
  borrower = (await bothPeople(db)).borrower!;
}
async function start() {
  await join();
  expect(await acceptTerms(db, borrower, 1, (await latest()).proposal!.seq, "2026-01-01")).toEqual({ ok: true });
}
async function mark(person: Person, rupees: number, paidOn: string, today = paidOn, kind: "instalment" | "prepayment" = "instalment") {
  expect(await markPayment(db, person, 1, { amount: rupees * 100, paidOn, kind, note: "" }, today)).toEqual({ ok: true });
  return (await readHistory(db)).findLast((e) => e.action === "payment.marked")!.seq;
}

beforeEach(async () => {
  db = await freshDb();
  await createLender(db, LENDER, CODE, "a");
  lender = (await bothPeople(db)).lender!;
});

group("invites", () => {
  test("the borrower joins with their own password, and the link stops working", async () => {
    const token = await invite();
    expect(await peekLink(db, "invite", token)).toEqual({ role: "borrower", madeBy: "Asha" });
    expect(await peekLink(db, "reset", token)).toBeNull();
    const joined = await acceptInvite(db, token, BORROWER);
    expect(await findPerson(db, tokenOf(joined))).toMatchObject({ role: "borrower", name: "Ravi" });
    expect((await acceptInvite(db, token, BORROWER)).ok).toBe(false);
    expect((await signIn(db, { role: "borrower", password: BORROWER.password }, "b")).ok).toBe(true);
    expect((await signIn(db, { role: "borrower", password: LENDER.password }, "b")).ok).toBe(false);
  });
  test("two people using the same link at once cannot both join", async () => {
    const token = await invite();
    const both = await Promise.all([acceptInvite(db, token, BORROWER), acceptInvite(db, token, { ...BORROWER, name: "Other" })]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
  });
  test("a new link replaces the old one, and old links expire", async () => {
    const first = await invite();
    const second = tokenOf(await createInvite(db, lender));
    expect(await peekLink(db, "invite", first)).toBeNull();
    await db.update(links).set({ expiresAt: new Date(Date.now() - 1) });
    expect(await peekLink(db, "invite", second)).toBeNull();
    expect((await acceptInvite(db, second, BORROWER)).ok).toBe(false);
  });
  test("there is nothing to invite to before the terms are written, or after joining", async () => {
    expect(await createInvite(db, lender)).toMatchObject(problem("terms first"));
    await join();
    expect(await createInvite(db, lender)).toMatchObject(problem("already joined"));
    expect(await createInvite(db, borrower)).toMatchObject(problem("Only the lender"));
  });
});

group("agreeing", () => {
  test("the loan starts only when the other person accepts the latest version", async () => {
    await join();
    const first = (await latest()).proposal!.seq;
    expect(await acceptTerms(db, lender, 1, first)).toMatchObject(problem("other person"));
    expect(await proposeTerms(db, borrower, 1, { ...terms, yearlyRate: 900 }, first)).toEqual({ ok: true });
    expect(await acceptTerms(db, borrower, 1, first)).toMatchObject(problem("changed in the meantime"));
    const second = (await latest()).proposal!.seq;
    expect(await acceptTerms(db, borrower, 1, second)).toMatchObject(problem("other person"));
    expect((await latest()).loan).toBeNull();
    expect(await acceptTerms(db, lender, 1, second, "2026-01-01")).toEqual({ ok: true });
    expect((await latest()).loan!.terms.yearlyRate).toBe(900);
    expect(await proposeTerms(db, lender, 1, terms, null)).toMatchObject(problem("already started"));
  });
  test("wrong terms are refused on the server", async () => {
    expect(await proposeTerms(db, lender, 1, { ...terms, amount: -5 }, null)).toMatchObject({ ok: false });
    expect(await proposeTerms(db, lender, 1, { ...terms, amount: 100.5 }, null)).toMatchObject({ ok: false });
    expect(await proposeTerms(db, lender, 1, { ...terms, style: "free" as never }, null)).toMatchObject({ ok: false });
  });
});

group("payments", () => {
  beforeEach(start);

  test("only a payment confirmed by the other person changes the balance", async () => {
    const seq = await mark(borrower, 6000, "2026-02-01");
    const owed = async () => positionOn((await openLoan(db, 1, "2026-02-01")).book, "2026-02-01")!.dueNow;
    expect(await owed()).toBe(6_000_00);
    expect(await answerPayment(db, borrower, 1, seq, "confirm")).toMatchObject(problem("other person"));
    expect(await answerPayment(db, lender, 1, seq, "confirm", "", "2026-02-01")).toEqual({ ok: true });
    expect(await owed()).toBe(0);
    expect(await answerPayment(db, lender, 1, seq, "reject", "no", "2026-02-01")).toMatchObject(problem("already been answered"));
  });
  test("either person can mark, and the other one confirms", async () => {
    const seq = await mark(lender, 6000, "2026-02-01");
    expect(await answerPayment(db, lender, 1, seq, "confirm")).toMatchObject(problem("other person"));
    expect(await answerPayment(db, borrower, 1, seq, "confirm", "", "2026-02-01")).toEqual({ ok: true });
  });
  test("confirming twice at the same moment counts once", async () => {
    const seq = await mark(borrower, 6000, "2026-02-01");
    const both = await Promise.all([1, 2].map(() => answerPayment(db, lender, 1, seq, "confirm", "", "2026-02-01")));
    expect(both.filter((r) => r.ok)).toHaveLength(1);
  });
  test("a rejection needs a reason, and a waiting payment can be withdrawn only by its maker", async () => {
    const seq = await mark(borrower, 6000, "2026-02-01");
    expect(await answerPayment(db, lender, 1, seq, "reject", "  ")).toMatchObject(problem("Say why"));
    expect(await answerPayment(db, lender, 1, seq, "withdraw")).toMatchObject(problem("Only the person"));
    expect(await answerPayment(db, borrower, 1, seq, "withdraw", "", "2026-02-01")).toEqual({ ok: true });
  });
  test("impossible payments are refused", async () => {
    const attempt = (amount: number, paidOn: string) => markPayment(db, borrower, 1, { amount, paidOn, kind: "instalment", note: "" }, "2026-02-01");
    expect(await attempt(0, "2026-02-01")).toMatchObject({ ok: false });
    expect(await attempt(10.5, "2026-02-01")).toMatchObject({ ok: false });
    expect(await attempt(100, "2026-02-02")).toMatchObject(problem("future"));
    expect(await attempt(100, "2025-12-31")).toMatchObject(problem("before the money"));
    expect(await attempt(7_00_000_00, "2026-02-01")).toMatchObject(problem("more than"));
  });
  test("the same money marked by both people is questioned, a second payment is allowed", async () => {
    await answerPayment(db, lender, 1, await mark(borrower, 6000, "2026-02-01"), "confirm", "", "2026-02-01");
    const again = { amount: 6_000_00, paidOn: "2026-02-03", kind: "instalment" as const, note: "" };
    expect(await markPayment(db, lender, 1, again, "2026-02-03")).toMatchObject({ ...problem("already recorded, marked by Ravi"), ask: expect.any(String) });
    expect(await markPayment(db, lender, 1, again, "2026-02-03", true)).toEqual({ ok: true });
  });
  test("enough to close is questioned before it is kept for later instalments", async () => {
    const kept = { amount: 6_10_000_00, paidOn: "2026-01-15", kind: "instalment" as const, note: "" };
    expect(await markPayment(db, borrower, 1, kept, "2026-01-15")).toMatchObject({ ...problem("enough to close the loan, which took ₹6,06,000"), ask: expect.any(String) });
    expect(await markPayment(db, borrower, 1, { ...kept, kind: "prepayment" }, "2026-01-15")).toMatchObject(problem("more than the ₹6,06,000"));
    expect(await markPayment(db, borrower, 1, kept, "2026-01-15", true)).toEqual({ ok: true });
  });
  test("both must agree to cancel a confirmed payment", async () => {
    const seq = await mark(borrower, 6000, "2026-02-01");
    await answerPayment(db, lender, 1, seq, "confirm", "", "2026-02-01");
    expect(await answerPayment(db, lender, 1, seq, "ask_cancel", "It bounced", "2026-02-02")).toEqual({ ok: true });
    expect(await answerPayment(db, lender, 1, seq, "agree_cancel", "", "2026-02-02")).toMatchObject(problem("other person"));
    expect(await answerPayment(db, borrower, 1, seq, "agree_cancel", "", "2026-02-02")).toEqual({ ok: true });
    expect(positionOn((await openLoan(db, 1, "2026-02-02")).book, "2026-02-02")!.dueNow).toBe(6_000_00);
  });
  test("closing early finishes the loan and stops new payments", async () => {
    const { toClose } = positionOn(await latest(), "2026-01-15")!;
    const seq = await mark(borrower, toClose / 100, "2026-01-15", "2026-01-15", "prepayment");
    await answerPayment(db, lender, 1, seq, "confirm", "", "2026-01-15");
    expect(await markPayment(db, borrower, 1, { amount: 100, paidOn: "2026-01-16", kind: "instalment", note: "" }, "2026-01-16")).toMatchObject(problem("fully paid"));
  });
});

group("automatic charges", () => {
  beforeEach(start);

  test("are written once, however often the page is opened", async () => {
    await Promise.all([1, 2, 3].map(() => openLoan(db, 1, "2026-03-04")));
    const { entries } = await openLoan(db, 1, "2026-03-04");
    const applied = entries.filter((e) => e.action === "rules.applied");
    expect(applied).toHaveLength(1);
    expect(applied[0]).toMatchObject({ actorId: null, actorName: "Agreed rules" });
    expect(describe(applied[0]!)).toBe(
      "counted 1 Feb 2026 as missed and joined its ₹6,000 of unpaid interest to the loan: ₹6,00,000 + ₹6,000 = ₹6,06,000",
    );
    expect(findBrokenEntry(entries)).toBeNull();
  });
  test("are taken back when a payment made in time is confirmed late", async () => {
    const seq = await mark(borrower, 6000, "2026-02-20");
    await openLoan(db, 1, "2026-03-10");
    await answerPayment(db, lender, 1, seq, "confirm", "", "2026-03-10");
    const { entries, book } = await openLoan(db, 1, "2026-03-10");
    expect(describe(entries.at(-1)!)).toBe("took ₹6,000 of unpaid interest back out of the loan; worked the charges out again from the confirmed payments");
    expect(book.charged.size).toBe(0);
    expect(positionOn(book, "2026-03-10")!.dueNow).toBe(6_000_00);
  });
});

test("a loan written down two years late adds one rules entry for each answer", async () => {
  await proposeTerms(db, lender, 1, terms, null, "2028-01-01");
  await acceptInvite(db, tokenOf(await createInvite(db, lender)), BORROWER);
  borrower = (await bothPeople(db)).borrower!;
  await acceptTerms(db, borrower, 1, (await latest()).proposal!.seq, "2028-01-01");
  const before = (await readHistory(db)).length;
  await answerPayment(db, lender, 1, await mark(borrower, 6000, "2026-02-01", "2028-01-01"), "confirm", "", "2028-01-01");
  expect((await readHistory(db)).length - before).toBe(3);
});

test("a payment can be for any month that was still open when it was paid", async () => {
  await start();
  const give = (month: string | null, paidOn: string, kind: "instalment" | "prepayment" = "instalment") =>
    markPayment(db, borrower, 1, { amount: 6_000_00, paidOn, kind, month, note: "" }, "2026-03-20", true);
  expect(await give("2026-02-01", "2026-03-04")).toMatchObject(problem("already counted as missed"));
  expect(await give("2026-02-15", "2026-02-15")).toMatchObject(problem("Choose what the payment is for"));
  expect(await give("2026-04-01", "2026-03-20", "prepayment")).toMatchObject(problem("Choose what the payment is for"));
  expect(await give("2026-04-01", "2026-03-20")).toEqual({ ok: true });
  // Paid in time, but written down only after the month had counted as missed.
  expect(await give("2026-02-01", "2026-03-03")).toEqual({ ok: true });
  const { book } = await openLoan(db, 1, "2026-03-20");
  for (const { seq } of book.payments) await answerPayment(db, lender, 1, seq, "confirm", "", "2026-03-20");
  const after = await openLoan(db, 1, "2026-03-20");
  expect(positionOn(after.book, "2026-03-20")).toMatchObject({ dueNow: 6_000_00, credit: 6_000_00, balance: 6_06_000_00 });
  expect(after.entries.map(describe)).toContain("marked a ₹6,000 payment dated 20 Mar 2026 for the 1 Apr 2026 instalment");
});

test("the rules never step back a day around midnight", async () => {
  await start();
  await openLoan(db, 1, "2026-03-04");
  const { length } = await readHistory(db);
  await openLoan(db, 1, "2026-03-03");
  await openLoan(db, 1, "2026-03-04");
  expect(await readHistory(db)).toHaveLength(length);
});

test("a mistyped year is refused", async () => {
  const old = { ...terms, givenOn: "0206-01-01", firstDueOn: "0206-02-01" };
  expect(await proposeTerms(db, lender, 1, old, null, "2026-01-01")).toMatchObject(problem("last 10 years"));
});

group("a loan that began earlier", () => {
  const paid = (paidOn: string, rupees: number, month: number | null = null, kind = "instalment") => ({ month, paidOn, amount: rupees * 100, kind });
  const agree = async (past: unknown, today: string, changes: Partial<Terms> = {}) => {
    expect(await proposeTerms(db, lender, 1, { ...terms, ...changes }, null, today, past)).toEqual({ ok: true });
    await acceptInvite(db, tokenOf(await createInvite(db, lender)), BORROWER);
    borrower = (await bothPeople(db)).borrower!;
    expect(await acceptTerms(db, borrower, 1, (await openLoan(db, 1, today)).book.proposal!.seq, today)).toEqual({ ok: true });
    return (await openLoan(db, 1, today)).book;
  };

  test("paid months are confirmed by accepting, and missed ones follow the agreed rules", async () => {
    // February and March paid on time, April and May missed. April's grace period ends on 1 May.
    const book = await agree([paid("2026-03-01", 6000, 2), paid("2026-02-01", 6000, 1)], "2026-05-02");
    expect(book.payments.map((p) => [p.paidOn, p.status])).toEqual([["2026-02-01", "confirmed"], ["2026-03-01", "confirmed"]]);
    // 6,00,000 + April's 6,000 joined the loan. May's interest of 6,060 is open.
    expect(positionOn(book, "2026-05-02")).toMatchObject({ balance: 6_12_060_00, dueNow: 6_060_00, late: 0 });
    const entries = await readHistory(db);
    expect(describe(entries.find((e) => e.action === "loan.accepted")!)).toContain("₹12,000 already paid: ₹6,000 on 1 Feb 2026, ₹6,000 on 1 Mar 2026");
    expect(findBrokenEntry(entries)).toBeNull();
  });
  test("a missed month in between stays missed, and later payments keep the months they were entered for", async () => {
    const emi = { style: "emi" as const, givenOn: "2026-07-17", firstDueOn: "2026-08-17", instalments: 80, emi: 11_000_00 };
    const book = await agree([paid("2026-08-17", 11_000, 1), paid("2026-10-13", 11_000, 3), paid("2026-11-20", 11_000, 4), paid("2026-12-16", 11_000, 5)], "2026-12-30", emi);
    expect(positionOn(book, "2026-12-30")).toMatchObject({ balance: 5_85_828_29, dueNow: 0 });
    expect(book.payments.map((p) => p.month)).toEqual(["2026-08-17", "2026-10-17", "2026-11-17", "2026-12-17"]);
  });
  test("it ends the same as marking and confirming each payment", async () => {
    const book = await agree([paid("2026-02-20", 5000, 1), paid("2026-03-10", 1_00_000, null, "prepayment")], "2026-06-15");
    const listed = positionOn(book, "2026-06-15");
    db = await freshDb();
    await createLender(db, LENDER, CODE, "a");
    lender = (await bothPeople(db)).lender!;
    await start();
    await answerPayment(db, lender, 1, await mark(borrower, 5000, "2026-02-20", "2026-06-15"), "confirm", "", "2026-06-15");
    await answerPayment(db, lender, 1, await mark(borrower, 1_00_000, "2026-03-10", "2026-06-15", "prepayment"), "confirm", "", "2026-06-15");
    expect(listed).toEqual(positionOn((await openLoan(db, 1, "2026-06-15")).book, "2026-06-15"));
  });
  test("an earlier payment can be cancelled by both, like any other", async () => {
    const book = await agree([paid("2026-02-01", 6000, 1)], "2026-02-10");
    const { seq } = book.payments[0]!;
    expect(await answerPayment(db, lender, 1, seq, "ask_cancel", "It bounced", "2026-02-10")).toEqual({ ok: true });
    expect(await answerPayment(db, borrower, 1, seq, "agree_cancel", "", "2026-02-10")).toEqual({ ok: true });
    expect(positionOn((await openLoan(db, 1, "2026-02-10")).book, "2026-02-10")!.dueNow).toBe(6_000_00);
  });
  test("impossible payments are refused on the server", async () => {
    const tryWith = (past: unknown) => proposeTerms(db, lender, 1, terms, null, "2026-05-02", past);
    expect(await tryWith([paid("2025-12-31", 6000)])).toMatchObject(problem("before the money was given"));
    expect(await tryWith([paid("2026-05-03", 6000)])).toMatchObject(problem("in the future"));
    expect(await tryWith([paid("2026-02-01", 9_00_000)])).toMatchObject(problem("more than the ₹6,72,000"));
    expect(await tryWith([paid("2026-02-01", 0)])).toMatchObject(problem("Enter the amount"));
    expect(await tryWith([paid("", 100)])).toMatchObject(problem("Enter the date"));
    expect((await tryWith(null)).ok).toBe(false);
  });
});

test("terms changed before the money is given do not start interest early", async () => {
  const later = { ...terms, givenOn: "2026-06-01", firstDueOn: "2026-07-01" };
  await proposeTerms(db, lender, 1, later, null, "2026-01-01");
  await acceptInvite(db, tokenOf(await createInvite(db, lender)), BORROWER);
  borrower = (await bothPeople(db)).borrower!;
  await acceptTerms(db, borrower, 1, (await latest()).proposal!.seq, "2026-01-01");
  expect(await proposeChange(db, lender, 1, { ...later, yearlyRate: 600 }, 0, "2026-01-02")).toEqual({ ok: true });
  const { seq } = (await openLoan(db, 1, "2026-01-03")).book.changeProposal!;
  expect(await answerChange(db, borrower, 1, seq, "accept", "2026-01-03")).toEqual({ ok: true });
  const { book } = await openLoan(db, 1, "2026-05-31");
  expect(positionOn(book, "2026-05-31")).toMatchObject({ dueNow: 0, balance: 6_00_000_00, terms: { givenOn: "2026-06-01" } });
  expect(positionOn(book, "2026-07-01")).toMatchObject({ dueNow: 3_000_00 });
  expect(await markPayment(db, borrower, 1, { amount: 100, paidOn: "2026-05-01", kind: "instalment", note: "" }, "2026-05-31")).toMatchObject(problem("before the money"));
});

test("after a change of terms, the warning asks only for what the new terms make due", async () => {
  await start();
  await proposeChange(db, lender, 1, { ...terms, firstDueOn: "2026-03-01" }, 0, "2026-02-10");
  await answerChange(db, borrower, 1, (await openLoan(db, 1, "2026-02-10")).book.changeProposal!.seq, "accept", "2026-02-10");
  const { book } = await openLoan(db, 1, "2026-03-10");
  const position = positionOn(book, "2026-03-10")!;
  const due = position.dues.find((d) => !d.settledOn)!;
  expect(position.dueNow).toBe(6_060_00);
  expect(costOfWaiting(book, position, due)).toEqual({ pay: 6_060_00, by: "2026-03-31", extra: 60_60 });
});

test("a proposal remembers the version it replaced", async () => {
  await join();
  await proposeTerms(db, borrower, 1, { ...terms, compound: false }, (await latest()).proposal!.seq, "2026-01-01");
  expect((await latest()).proposal).toMatchObject({ terms: { compound: false }, before: { terms: { compound: true } } });
});

group("changing terms later", () => {
  const next = { ...terms, firstDueOn: "2026-03-10", instalments: 6, yearlyRate: 0, style: "emi" as const };
  beforeEach(start);

  test("needs both people and moves the unpaid amount", async () => {
    expect(await proposeChange(db, lender, 1, next, 6_000_00, "2026-02-10")).toEqual({ ok: true });
    const { changeProposal } = (await openLoan(db, 1, "2026-02-10")).book;
    expect(changeProposal).toMatchObject({ carriedOver: 6_06_000_00, forgive: 6_000_00 });
    expect(await answerChange(db, lender, 1, changeProposal!.seq, "accept", "2026-02-10")).toMatchObject(problem("other person"));
    expect(await answerChange(db, borrower, 1, changeProposal!.seq, "accept", "2026-02-12")).toEqual({ ok: true });
    const position = positionOn((await openLoan(db, 1, "2026-02-12")).book, "2026-02-12")!;
    expect(position).toMatchObject({ balance: 6_00_000_00, dueNow: 0 });
    expect(position.upcoming.map((r) => r.total)).toEqual(Array(6).fill(1_00_000_00));
    expect(await markPayment(db, borrower, 1, { amount: 100, paidOn: "2026-02-11", kind: "instalment", note: "" }, "2026-02-12")).toMatchObject(problem("terms last changed"));
  });
  test("cannot be accepted after the balance has moved on", async () => {
    await proposeChange(db, lender, 1, { ...next, firstDueOn: "2026-03-20" }, 0, "2026-02-10");
    const { seq } = (await openLoan(db, 1, "2026-03-05")).book.changeProposal!;
    expect(await answerChange(db, borrower, 1, seq, "accept", "2026-03-05")).toMatchObject(problem("moved on"));
    expect(await answerChange(db, borrower, 1, seq, "decline", "2026-03-05")).toEqual({ ok: true });
  });
  test("waits until payments are answered, and cannot forgive more than is owed", async () => {
    expect(await proposeChange(db, lender, 1, next, 7_00_000_00, "2026-02-10")).toMatchObject(problem("forgive up to"));
    await mark(borrower, 6000, "2026-02-10");
    expect(await proposeChange(db, lender, 1, next, 0, "2026-02-10")).toMatchObject(problem("waiting payments"));
  });
  test("forgiving everything closes the loan", async () => {
    await proposeChange(db, lender, 1, next, 6_06_000_00, "2026-02-10");
    const { seq } = (await openLoan(db, 1, "2026-02-10")).book.changeProposal!;
    expect(await answerChange(db, borrower, 1, seq, "accept", "2026-02-10")).toEqual({ ok: true });
    expect(positionOn((await openLoan(db, 1, "2026-02-11")).book, "2026-02-11")!.closed).toBe(true);
  });
});

group("passwords", () => {
  test("a reset works once, signs out old devices and is in the history", async () => {
    await join();
    const old = tokenOf(await signIn(db, { role: "borrower", password: BORROWER.password }, "b"));
    const token = tokenOf(await createReset(db, lender));
    expect((await useReset(db, token, "short")).ok).toBe(false);
    expect((await useReset(db, token, "a brand new password")).ok).toBe(true);
    expect(await findPerson(db, old)).toBeNull();
    expect((await useReset(db, token, "yet another password")).ok).toBe(false);
    expect((await signIn(db, { role: "borrower", password: "a brand new password" }, "b")).ok).toBe(true);
    expect((await signIn(db, { role: "lender", password: LENDER.password }, "a")).ok).toBe(true);
    expect(await actions()).toEqual(expect.arrayContaining(["reset.link_created", "account.password_reset"]));
    expect((await readHistory(db)).find((e) => e.action === "account.password_reset")!.details).toEqual({ linkMadeBy: "Asha" });
  });
  test("recovering the account stops a waiting reset link", async () => {
    await join();
    const token = tokenOf(await createReset(db, borrower));
    expect((await recoverLender(db, { setupCode: CODE, password: "a brand new password" }, CODE, "a")).ok).toBe(true);
    expect((await useReset(db, token, "taken over by ravi")).ok).toBe(false);
  });
  test("a person can cancel a reset link they did not ask for", async () => {
    await join();
    const token = tokenOf(await createReset(db, borrower));
    expect([await hasWaitingReset(db, lender), await hasWaitingReset(db, borrower)]).toEqual([true, false]);
    await cancelReset(db, lender);
    expect((await useReset(db, token, "taken over by ravi")).ok).toBe(false);
    expect(await actions()).toContain("reset.cancelled");
  });
  test("an expired reset link does nothing", async () => {
    await join();
    const token = tokenOf(await createReset(db, borrower));
    await db.update(links).set({ expiresAt: new Date(Date.now() - 1) }).where(eq(links.kind, "reset"));
    expect((await useReset(db, token, "a brand new password")).ok).toBe(false);
    expect((await signIn(db, { role: "lender", password: LENDER.password }, "a")).ok).toBe(true);
  });
  test("a lender alone can recover with the setup code", async () => {
    expect((await recoverLender(db, { setupCode: "wrong", password: "a brand new password" }, CODE, "a")).ok).toBe(false);
    expect((await recoverLender(db, { setupCode: "", password: "a brand new password" }, undefined, "a")).ok).toBe(false);
    expect((await recoverLender(db, { setupCode: CODE, password: "a brand new password" }, CODE, "a")).ok).toBe(true);
    expect(await db.select().from(sessions)).toHaveLength(1);
    expect(await actions()).toContain("account.recovered");
  });
});

group("several loans", () => {
  const small: Terms = { ...terms, amount: 40_000_00, yearlyRate: 0, style: "one_payment", instalments: 1, firstDueOn: "2026-01-11", notes: "" };
  const second = async (input: Terms = small, name = "Car loan", today = "2026-01-01") => {
    expect(await proposeTerms(db, lender, 2, input, null, today, [], name)).toEqual({ ok: true });
    expect(await acceptTerms(db, borrower, 2, (await openLoan(db, 2, today)).book.proposal!.seq, today)).toEqual({ ok: true });
  };
  beforeEach(start);

  test("each has its own name, payments, charges and changes", async () => {
    const before = positionOn((await openLoan(db, 1, "2026-04-20")).book, "2026-04-20");
    await second({ ...terms, amount: 1_00_000_00, lateFee: 100_00 }, "  Car   loan ", "2026-04-20");
    const { entries, books } = await openLoans(db, "2026-04-20");
    expect(books.map((b) => b.name)).toEqual(["Loan 1", "Car loan"]);
    expect(positionOn(books[0]!, "2026-04-20")).toEqual(before);
    expect(positionOn(books[1]!, "2026-04-20")!.fees).toBe(200_00);
    // Late charges of both loans are written down once each, and never again.
    expect((await openLoans(db, "2026-04-20")).entries).toHaveLength(entries.length);
    expect(findBrokenEntry(entries)).toBeNull();

    expect(await markPayment(db, borrower, 2, { amount: 1_000_00, paidOn: "2026-04-20", kind: "instalment", note: "" }, "2026-04-20")).toEqual({ ok: true });
    const { seq } = (await openLoan(db, 2, "2026-04-20")).book.payments[0]!;
    expect(await answerPayment(db, lender, 1, seq, "confirm", "", "2026-04-20")).toMatchObject(problem("not found"));
    expect(await answerPayment(db, lender, 2, seq, "confirm", "", "2026-04-20")).toEqual({ ok: true });
    const after = (await openLoans(db, "2026-04-20")).books;
    expect(positionOn(after[0]!, "2026-04-20")).toEqual(before);
    expect(after[0]!.payments).toHaveLength(0);
    expect(positionOn(after[1]!, "2026-04-20")!.dueNow).toBe(positionOn(books[1]!, "2026-04-20")!.dueNow - 1_000_00);
  });
  test("the same money marked on another loan is questioned", async () => {
    await second();
    await mark(borrower, 5000, "2026-01-05");
    const again = { amount: 5000_00, paidOn: "2026-01-06", kind: "instalment" as const, note: "" };
    expect(await markPayment(db, lender, 2, again, "2026-01-06")).toMatchObject({ ...problem("already recorded on Loan 1"), ask: expect.any(String) });
    expect(await markPayment(db, lender, 2, again, "2026-01-06", true)).toEqual({ ok: true });
  });
  test("only the lender writes a new one, with the next number", async () => {
    expect(await proposeTerms(db, borrower, 2, small, null, "2026-01-01")).toMatchObject(problem("lender writes"));
    for (const number of [0, -1, 3, NaN]) expect(await proposeTerms(db, lender, number, small, null, "2026-01-01")).toMatchObject(problem("not found"));
    expect(await proposeTerms(db, lender, 2, small, null, "2026-01-01")).toEqual({ ok: true });
    // Sending the same form twice does not make two loans.
    expect((await proposeTerms(db, lender, 2, small, null, "2026-01-01")).ok).toBe(false);
  });
  test("either person can call off a loan before it starts, but not after", async () => {
    await proposeTerms(db, lender, 2, small, null, "2026-01-01");
    const { seq } = (await openLoan(db, 2, "2026-01-01")).book.proposal!;
    expect(await dropTerms(db, borrower, 2, seq, "2026-01-01")).toEqual({ ok: true });
    expect(await acceptTerms(db, borrower, 2, seq, "2026-01-01")).toMatchObject({ ok: false });
    expect(await proposeTerms(db, lender, 2, small, null, "2026-01-01")).toMatchObject(problem("cancelled before it started"));
    expect(liveBooks((await openLoans(db, "2026-01-01")).books).map((b) => b.number)).toEqual([1]);
    expect(await proposeTerms(db, lender, 3, small, null, "2026-01-01")).toEqual({ ok: true });
    expect(await dropTerms(db, lender, 1, seq, "2026-01-01")).toMatchObject({ ok: false });
  });
  test("records from before there could be several loans still belong to the first", async () => {
    const other = await freshDb();
    const plain = { terms, paid: [] };
    await other.transaction(async (tx) => {
      await record(tx, { id: null, name: "Asha" }, "loan.proposed", plain);
      await record(tx, { id: null, name: "Ravi" }, "loan.accepted", { proposal: 1, ...plain });
      await record(tx, { id: null, name: "Ravi" }, "payment.marked", { amount: 6_000_00, paidOn: "2026-02-01", kind: "instalment", note: "" });
      await record(tx, { id: null, name: "Asha" }, "payment.confirmed", { payment: 3, amount: 6_000_00, paidOn: "2026-02-01" });
    });
    const { books } = await openLoans(other, "2026-02-10");
    expect(books).toHaveLength(1);
    expect(books[0]).toMatchObject({ number: 1, name: "Loan 1" });
    expect(positionOn(books[0]!, "2026-02-10")).toMatchObject({ balance: 6_00_000_00, dueNow: 0 });
  });
  test("an unpaid interest-free loan can be converted, with interest from the day both agree", async () => {
    await second();
    const wanted = { ...small, yearlyRate: 1200, style: "emi" as const, instalments: 12 };
    const day = "2026-07-11";
    expect(positionOn((await openLoan(db, 2, day)).book, day)).toMatchObject({ balance: 40_000_00, dueNow: 40_000_00, late: 40_000_00 });
    expect(await proposeChange(db, lender, 1, { ...terms }, 0, day, true)).toMatchObject(problem("without interest"));
    expect(await proposeChange(db, lender, 2, { ...wanted, yearlyRate: 0 }, 0, day, true)).toMatchObject(problem("yearly interest rate"));
    expect(await proposeChange(db, lender, 2, wanted, 40_000_00, day, true)).toMatchObject(problem("Leave some"));
    expect(await proposeChange(db, lender, 2, wanted, 0, day, true)).toEqual({ ok: true });
    // Ravi takes six weeks to answer. No interest is counted for that time.
    const agreed = "2026-08-25";
    const change = (await openLoan(db, 2, agreed)).book.changeProposal!;
    expect(await answerChange(db, lender, 2, change.seq, "accept", agreed)).toMatchObject(problem("other person"));
    expect(await answerChange(db, borrower, 2, change.seq, "accept", agreed)).toEqual({ ok: true });
    const { book } = await openLoan(db, 2, "2026-09-24");
    expect(positionOn(book, "2026-09-24")).toMatchObject({ balance: 40_000_00, dueNow: 0, late: 0, terms: { givenOn: agreed, firstDueOn: "2026-09-25", yearlyRate: 1200 } });
    expect(positionOn(book, "2026-09-24")!.upcoming[0]).toMatchObject({ dueOn: "2026-09-25", interest: 400_00, total: 3_553_95 });
    expect(positionOn(book, "2026-09-24")!.upcoming).toHaveLength(12);
    // It is a loan with interest now, so there is nothing left to convert.
    expect(await proposeChange(db, lender, 2, wanted, 0, "2026-09-24", true)).toMatchObject(problem("without interest"));
  });
  test("downloads cover every loan, and every entry reads plainly", async () => {
    await second();
    await proposeChange(db, borrower, 2, { ...small, yearlyRate: 1200, style: "emi", instalments: 6 }, 1_000_00, "2026-03-01", true);
    await answerChange(db, lender, 2, (await openLoan(db, 2, "2026-03-01")).book.changeProposal!.seq, "accept", "2026-03-01");
    await proposeTerms(db, lender, 3, small, null, "2026-03-01");
    await dropTerms(db, lender, 3, (await openLoan(db, 3, "2026-03-01")).book.proposal!.seq, "2026-03-01");
    const { entries, books } = await openLoans(db, "2026-05-20");
    const file = dataFile([lender, borrower], entries, books, "2026-05-20");
    expect(file.loans.map((l) => [l.loan, l.name])).toEqual([[1, "Loan 1"], [2, "Car loan"]]);
    const texts = file.history.map((e) => e.text);
    for (const text of texts) expect(text).not.toMatch(/undefined|NaN|\w\.\w+_/);
    expect(texts).toContain("Asha agreed to the conversion, so the ₹39,000 left to pay has interest of 12% a year from 1 Mar 2026, after forgiving ₹1,000");
    expect(texts).toContain("Asha withdrew the suggested ₹40,000 loan before it started");
    expect((await historyPdf([lender, borrower], entries, books, "2026-05-20")).subarray(0, 5).toString()).toBe("%PDF-");
  });
});

test("every kind of entry has a plain description", async () => {
  await start();
  const seq = await mark(borrower, 6000, "2026-02-01");
  await answerPayment(db, lender, 1, seq, "confirm", "", "2026-02-01");
  const texts = (await openLoan(db, 1, "2026-04-20")).entries.map(describe);
  for (const text of texts) expect(text).not.toMatch(/undefined|NaN|\w\.\w+_/);
});
