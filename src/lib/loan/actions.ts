/** Everything the two people can do to the loan, with who may do it and when. */
import { z } from "zod";
import type { Db } from "@/db/client";
import { bothPeople, type Person } from "../accounts";
import { lockHistory, readHistory, record, RULES, type Details, type HistoryEntry } from "../history";
import { newBook, openBooks, positionOn, termsIfAccepted, type Book } from "./book";
import { addMonths, daysBetween, isDay, showDay, todayInIndia, type Day } from "./dates";
import { amountCarriedOver, couldClose, mostToPay } from "./engine";
import { showMoney } from "./money";
import { checkPast } from "./past";
import { newLoanProblem, termsSchema, type Terms } from "./terms";

/** `ask` is a statement the person can tick to go ahead anyway. */
export type Outcome = { ok: true } | { ok: false; error: string; ask?: string };
type Entry = { action: string; details?: Details };
type Situation = { book: Book; books: Book[]; today: Day; person: Person; borrowerJoined: boolean };

const no = (error: string): Outcome => ({ ok: false, error });
const firstProblem = (error: z.ZodError) => error.issues[0]?.message ?? "Please check the form.";

/** The rules never move back a day, even if two requests arrive on either side of midnight. */
const workingDay = (book: Book, today: Day): Day => (today > book.rulesUpTo ? today : book.rulesUpTo);

/** One entry with every charge the rules now add or take back, or null if the history is up to date. */
function missingRules(book: Book, on: Day): Details | null {
  const position = positionOn(book, on);
  if (!position) return null;
  const wanted = new Map(position.charges.map((c) => [c.key, c.amount]));
  const reversed = [...book.charged]
    .filter(([key, amount]) => wanted.get(key) !== amount)
    .map(([key, amount]) => ({ key, amount, type: key.split(":")[1] ?? "" }));
  const added = position.charges.filter((c) => book.charged.get(c.key) !== c.amount).map((c) => ({ ...c }));
  return added.length + reversed.length > 0 ? { on, added, reversed } : null;
}

/** Call only while holding the history lock. */
async function applyRules(tx: Db, today: Day): Promise<HistoryEntry[]> {
  const entries = await readHistory(tx);
  let wrote = false;
  for (const book of openBooks(entries)) {
    const missing = missingRules(book, workingDay(book, today));
    if (!missing) continue;
    await record(tx, RULES, "rules.applied", { ...missing, loan: book.number });
    wrote = true;
  }
  return wrote ? readHistory(tx) : entries;
}

/** Reads everything for a page, first writing down any automatic charge that is now due. */
export async function openLoans(db: Db, today = todayInIndia()): Promise<{ entries: HistoryEntry[]; books: Book[] }> {
  let entries = await readHistory(db);
  const books = openBooks(entries);
  if (books.some((book) => missingRules(book, workingDay(book, today)))) {
    entries = await db.transaction(async (tx) => {
      await lockHistory(tx);
      return applyRules(tx, today);
    });
    return { entries, books: openBooks(entries) };
  }
  return { entries, books };
}

/** Decides and writes under one lock, so nobody can act on a page that is out of date. */
async function act(db: Db, person: Person, loan: number, asked: Day | undefined, decide: (now: Situation) => Outcome | Entry): Promise<Outcome> {
  return db.transaction(async (tx) => {
    await lockHistory(tx);
    // Read after waiting for the lock, because the day may have changed meanwhile.
    const date = asked ?? todayInIndia();
    const books = openBooks(await applyRules(tx, date));
    // The next free number is a loan that is about to be written.
    const book = books.find((b) => b.number === loan) ?? (loan === books.length + 1 ? newBook(loan) : null);
    if (!book) return no("That loan was not found.");
    const today = workingDay(book, date);
    const borrowerJoined = Boolean((await bothPeople(tx)).borrower);
    const decision = decide({ book, books, today, person, borrowerJoined });
    if ("ok" in decision) return decision;
    await record(tx, person, decision.action, { ...decision.details, loan });
    await applyRules(tx, today);
    return { ok: true };
  });
}

const CHANGED = "This was changed in the meantime. Please look at the latest version.";

export const MAX_NAME = 60;

export async function proposeTerms(
  db: Db, person: Person, loan: number, input: Terms, seen: number | null, date?: Day, past: unknown = [], name = "",
): Promise<Outcome> {
  const called = name.replaceAll("\0", "").replace(/\s+/g, " ").trim();
  if (called.length > MAX_NAME) return no(`Keep the loan name under ${MAX_NAME} characters.`);
  const parsed = termsSchema.safeParse(input);
  if (!parsed.success) return no(firstProblem(parsed.error));
  return act(db, person, loan, date, ({ book, books, today }) => {
    const limit = newLoanProblem(parsed.data, today);
    if (limit) return no(limit);
    if (book.loan) return no("The loan has already started. Suggest a change of terms instead.");
    if (!book.proposal && person.role !== "lender") return no("The lender writes the first terms.");
    if ((book.proposal?.seq ?? null) !== seen) return no(CHANGED);
    if (!book.proposal && books.includes(book)) return no("This loan was cancelled before it started. Write a new one instead.");
    const checked = checkPast(parsed.data, past, today);
    if (!checked.ok) return checked;
    return { action: "loan.proposed", details: { ...(called ? { name: called } : {}), terms: parsed.data, paid: checked.paid } };
  });
}

/** Either person can call off a loan that has not started: one withdraws it, the other declines it. */
export async function dropTerms(db: Db, person: Person, loan: number, proposal: number, date?: Day): Promise<Outcome> {
  return act(db, person, loan, date, ({ book }) => {
    if (book.proposal?.seq !== proposal) return no(CHANGED);
    return { action: "loan.dropped", details: { proposal, amount: book.proposal.terms.amount, mine: book.proposal.byId === person.id } };
  });
}

export async function acceptTerms(db: Db, person: Person, loan: number, proposal: number, date?: Day): Promise<Outcome> {
  return act(db, person, loan, date, ({ book, borrowerJoined }) => {
    if (book.proposal?.seq !== proposal) return no(CHANGED);
    if (book.proposal.byId === person.id) return no("The other person needs to accept these terms.");
    if (!borrowerJoined) return no("The borrower has not joined yet.");
    return { action: "loan.accepted", details: { proposal, terms: book.proposal.terms, paid: book.proposal.paid } };
  });
}

const paymentInput = z.object({
  amount: z.number("Enter the amount, for example 5000.").int().min(1, "Enter the amount, for example 5000."),
  paidOn: z.string().refine(isDay, "Enter the date it was paid."),
  kind: z.enum(["instalment", "prepayment"]),
  /** The due date of the instalment it is for. */
  month: z.string().refine(isDay, "Choose what the payment is for.").nullable().default(null),
  note: z.string().transform((note) => note.replaceAll("\0", "")).pipe(z.string().trim().max(200, "Keep the note under 200 characters.")),
});

/** The same money is easily marked by both people, sometimes a day or two apart. */
export const looksLikeSame = (a: { amount: number; paidOn: Day }, b: { amount: number; paidOn: Day }): boolean =>
  a.amount === b.amount && Math.abs(daysBetween(a.paidOn, b.paidOn)) <= 5;

export async function markPayment(db: Db, person: Person, loan: number, input: z.input<typeof paymentInput>, date?: Day, sure = false): Promise<Outcome> {
  const parsed = paymentInput.safeParse(input);
  if (!parsed.success) return no(firstProblem(parsed.error));
  const { amount, paidOn, kind, month } = parsed.data;
  return act(db, person, loan, date, ({ book, books, today }) => {
    const position = positionOn(book, today);
    if (!book.loan || !position) return no("The loan has not started yet.");
    if (position.closed) return no("This loan is fully paid.");
    if (book.changeProposal) return no("Answer the suggested change of terms first.");
    if (paidOn > today) return no("The payment date cannot be in the future.");
    const changedOn = book.changes.at(-1)?.on;
    if (changedOn && paidOn < changedOn) return no("Use a date on or after the day the terms last changed.");
    if (paidOn < book.loan.terms.givenOn || (today < position.terms.givenOn)) return no("The payment date cannot be before the money was given.");
    if (month) {
      const due = position.dues.find((d) => d.dueOn === month && d.dueOn >= position.terms.firstDueOn);
      if (kind !== "instalment" || (!due && !position.upcoming.some((r) => r.dueOn === month))) return no("Choose what the payment is for.");
      if (due && paidOn >= due.lateFrom) {
        return no(`${showDay(month)} already counted as missed on ${showDay(paidOn)}, so its interest had joined the loan. To make up for it, choose “Lower or close the loan”.`);
      }
    }
    const then = positionOn(book, paidOn) ?? position;
    const most = Math.max(mostToPay(position, kind), mostToPay(then, kind));
    if (amount > most) {
      return no(kind === "prepayment"
        ? `That is more than the ${showMoney(most)} needed to close the loan.`
        : `That is more than the ${showMoney(most)} still to be paid in all instalments.`);
    }
    if (!sure) {
      const like = (b: Book) => b.payments.find((p) => (p.status === "waiting" || p.status === "confirmed") && looksLikeSame(p, parsed.data));
      // The same money could also have been marked on another loan by mistake.
      const where = like(book) ? book : books.find(like);
      const same = where && like(where);
      if (same) {
        return {
          ok: false,
          error: `A ${showMoney(same.amount)} payment dated ${showDay(same.paidOn)} is already recorded${where === book ? "" : ` on ${where.name}`}, marked by ${same.byName}.`,
          ask: "This is a different payment, not the same one again.",
        };
      }
      if (kind === "instalment" && couldClose(then, amount)) {
        return {
          ok: false,
          error: `This is enough to close the loan, which took ${showMoney(then.toClose)} on ${showDay(paidOn)}. To close it, choose “Lower or close the loan”.`,
          ask: "Keep the loan running and hold the money for later instalments.",
        };
      }
    }
    return { action: "payment.marked", details: parsed.data };
  });
}

type Answer = "confirm" | "reject" | "withdraw" | "ask_cancel" | "agree_cancel" | "refuse_cancel";

export async function answerPayment(db: Db, person: Person, loan: number, seq: number, answer: Answer, reason = "", date?: Day): Promise<Outcome> {
  const why = reason.trim().slice(0, 300);
  return act(db, person, loan, date, ({ book, today }) => {
    const payment = book.payments.find((p) => p.seq === seq);
    if (!payment) return no("That payment was not found.");
    const mine = payment.byId === person.id;
    const details: Details = { payment: seq, amount: payment.amount, paidOn: payment.paidOn };

    if (answer === "confirm" || answer === "reject" || answer === "withdraw") {
      if (payment.status !== "waiting") return no("This payment has already been answered.");
      if (answer === "withdraw") return mine ? { action: "payment.withdrawn", details } : no("Only the person who marked it can withdraw it.");
      if (mine) return no("The other person needs to confirm this payment.");
      if (answer === "confirm") return { action: "payment.confirmed", details };
      return why ? { action: "payment.rejected", details: { ...details, reason: why } } : no("Say why, so the other person understands.");
    }

    if (payment.status !== "confirmed") return no("Only a confirmed payment can be cancelled.");
    if (seq < (book.changes.at(-1)?.seq ?? 0)) return no("This payment is part of terms you both changed later, so it cannot be cancelled.");
    if (book.changeProposal) return no("Answer the suggested change of terms first.");
    if (answer === "ask_cancel") {
      if (payment.cancelAskedBy) return no("Cancelling this payment has already been suggested.");
      return why ? { action: "payment.cancel_asked", details: { ...details, reason: why } } : no("Say why the payment should be cancelled.");
    }
    if (!payment.cancelAskedBy) return no("Nobody has asked to cancel this payment.");
    if (answer === "agree_cancel") {
      if (payment.cancelAskedBy === person.id) return no("The other person needs to agree.");
      return { action: "payment.cancelled", details: { ...details, reason: payment.cancelReason } };
    }
    return { action: "payment.cancel_refused", details };
  });
}

/** New terms start today, or on the day the money is given if that is still ahead. */
export const startsOn = (today: Day, terms: Terms): Day => (terms.givenOn > today ? terms.givenOn : today);

/** Only a running loan without interest can be turned into one with interest. Others can change their terms. */
export const canConvert = (book: Book, today: Day): boolean => {
  const position = positionOn(book, today);
  return Boolean(position && !position.closed && !book.changeProposal && position.terms.yearlyRate === 0 && position.terms.givenOn <= today);
};

/**
 * New terms replace the unpaid amount from today. The amount itself is worked out, never typed in.
 * With `convert`, an interest-free loan gets interest, and its dates are set on the day the other person accepts.
 */
export async function proposeChange(
  db: Db, person: Person, loan: number, input: Omit<Terms, "amount" | "givenOn">, forgive: number, date?: Day, convert = false,
): Promise<Outcome> {
  return act(db, person, loan, date, ({ book, today }) => {
    const position = positionOn(book, today);
    if (!position) return no("The loan has not started yet.");
    if (position.closed) return no("This loan is fully paid.");
    if (book.changeProposal) return no("There is already a suggested change to answer.");
    if (book.payments.some((p) => p.status === "waiting" || p.cancelAskedBy)) return no("Answer the waiting payments first, so the balance is settled.");
    const carriedOver = amountCarriedOver(position);
    if (!Number.isInteger(forgive) || forgive < 0 || forgive > carriedOver) return no(`You can forgive up to ${showMoney(carriedOver)}.`);
    // A fully forgiven loan has no amount left, so check the other terms against the old amount.
    if (convert) {
      if (!canConvert(book, today)) return no("Only a loan without interest can be converted. Suggest a change of terms instead.");
      if (!(input.yearlyRate > 0)) return no("Enter the yearly interest rate for the new loan, for example 12.");
      if (forgive === carriedOver) return no("Leave some of the loan to convert.");
    }
    const parsed = termsSchema.safeParse({
      ...input, ...(convert ? { firstDueOn: addMonths(today, 1) } : {}),
      amount: Math.max(100_00, carriedOver - forgive), givenOn: startsOn(today, position.terms),
    });
    if (!parsed.success) return no(firstProblem(parsed.error));
    return { action: "change.proposed", details: { terms: { ...parsed.data, amount: carriedOver - forgive }, forgive, carriedOver, ...(convert ? { convert } : {}) } };
  });
}

export async function answerChange(db: Db, person: Person, loan: number, seq: number, answer: "accept" | "decline" | "withdraw", date?: Day): Promise<Outcome> {
  return act(db, person, loan, date, ({ book, today }): Outcome | Entry => {
    const change = book.changeProposal;
    if (change?.seq !== seq) return no(CHANGED);
    const mine = change.byId === person.id;
    if (answer === "withdraw") return mine ? { action: "change.withdrawn", details: { proposal: seq } } : no("Only the person who suggested it can withdraw it.");
    if (mine) return no("The other person needs to answer this.");
    if (answer === "decline") return { action: "change.declined", details: { proposal: seq } };
    // Both people must be agreeing to the same amount, so stop if a month or a charge came in between.
    const position = positionOn(book, today);
    const terms = termsIfAccepted(change, today);
    if (!position || amountCarriedOver(position) !== change.carriedOver || terms.firstDueOn <= today) {
      return no("The balance or dates have moved on since this was suggested. Decline it, then suggest it again.");
    }
    return { action: "change.accepted", details: { proposal: seq, on: today, terms: { ...terms, givenOn: startsOn(today, position.terms) }, forgive: change.forgive, ...(change.convert ? { convert: true } : {}) } };
  });
}
