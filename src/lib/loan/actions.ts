/** Everything the two people can do to the loan, with who may do it and when. */
import type { Db } from "@/db/client";
import { bothPeople, type Person } from "../accounts";
import { lockHistory, readHistory, record, type HistoryEntry } from "../history";
import { newBook, openBooks, positionOn, termsIfAccepted, type Book } from "./book";
import { addMonths, todayInIndia, type Day } from "./dates";
import { canConvert, decideAnswer, decideMark, firstProblem, missingRules, no, RULES, startsOn, workingDay, type Answer, type Decide, type Entry, type Outcome, type PaymentInput } from "./decide";
import { amountCarriedOver } from "./engine";
import { showMoney } from "./money";
import { checkPast } from "./past";
import { newLoanProblem, termsSchema, type Terms } from "./terms";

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
async function act(db: Db, person: Person, loan: number, asked: Day | undefined, decide: Decide): Promise<Outcome> {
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

export async function markPayment(db: Db, person: Person, loan: number, input: PaymentInput, date?: Day, sure = false): Promise<Outcome> {
  return act(db, person, loan, date, decideMark(input, sure));
}

export async function answerPayment(db: Db, person: Person, loan: number, seq: number, answer: Answer, reason = "", date?: Day): Promise<Outcome> {
  return act(db, person, loan, date, decideAnswer(seq, answer, reason));
}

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
