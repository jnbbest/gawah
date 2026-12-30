/**
 * What the two people may do, decided without a database. The live site runs this while holding
 * the history lock. The demo runs the same rules in the visitor's browser.
 */
import { z } from "zod";
import type { Person } from "../accounts";
import type { Actor, Details } from "../history";
import { positionOn, type Book } from "./book";
import { daysBetween, isDay, showDay, type Day } from "./dates";
import { couldClose, mostToPay } from "./engine";
import { showMoney } from "./money";
import type { Terms } from "./terms";

/** Used when the agreed rules, not a person, change the balance. */
export const RULES: Actor = { id: null, name: "Agreed rules" };

/** `ask` is a statement the person can tick to go ahead anyway. */
export type Outcome = { ok: true } | { ok: false; error: string; ask?: string };
export type Entry = { action: string; details?: Details };
export type Situation = { book: Book; books: Book[]; today: Day; person: Person; borrowerJoined: boolean };

export type Decide = (now: Situation) => Outcome | Entry;

export const no = (error: string): Outcome => ({ ok: false, error });
export const firstProblem = (error: z.ZodError) => error.issues[0]?.message ?? "Please check the form.";

/** The rules never move back a day, even if two requests arrive on either side of midnight. */
export const workingDay = (book: Book, today: Day): Day => (today > book.rulesUpTo ? today : book.rulesUpTo);

/** One entry with every charge the rules now add or take back, or null if the history is up to date. */
export function missingRules(book: Book, on: Day): Details | null {
  const position = positionOn(book, on);
  if (!position) return null;
  const wanted = new Map(position.charges.map((c) => [c.key, c.amount]));
  const reversed = [...book.charged]
    .filter(([key, amount]) => wanted.get(key) !== amount)
    .map(([key, amount]) => ({ key, amount, type: key.split(":")[1] ?? "" }));
  const added = position.charges.filter((c) => book.charged.get(c.key) !== c.amount).map((c) => ({ ...c }));
  return added.length + reversed.length > 0 ? { on, added, reversed } : null;
}

const paymentInput = z.object({
  amount: z.number("Enter the amount, for example 5000.").int().min(1, "Enter the amount, for example 5000."),
  paidOn: z.string().refine(isDay, "Enter the date it was paid."),
  kind: z.enum(["instalment", "prepayment"]),
  /** The due date of the instalment it is for. */
  month: z.string().refine(isDay, "Choose what the payment is for.").nullable().default(null),
  note: z.string().transform((note) => note.replaceAll("\0", "")).pipe(z.string().trim().max(200, "Keep the note under 200 characters.")),
});

export type PaymentInput = z.input<typeof paymentInput>;

/** The same money is easily marked by both people, sometimes a day or two apart. */
export const looksLikeSame = (a: { amount: number; paidOn: Day }, b: { amount: number; paidOn: Day }): boolean =>
  a.amount === b.amount && Math.abs(daysBetween(a.paidOn, b.paidOn)) <= 5;

/** Whether a payment can be marked, and the entry to write if so. */
export function decideMark(input: PaymentInput, sure = false): Decide {
  return ({ book, books, today }) => {
    const parsed = paymentInput.safeParse(input);
    if (!parsed.success) return no(firstProblem(parsed.error));
    const { amount, paidOn, kind, month } = parsed.data;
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
  };
}

export type Answer = "confirm" | "reject" | "withdraw" | "ask_cancel" | "agree_cancel" | "refuse_cancel";

/** Whether this person may give this answer to a payment. */
export function decideAnswer(seq: number, answer: Answer, reason = ""): Decide {
  const why = reason.trim().slice(0, 300);
  return ({ book, person }) => {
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
  };
}

/** New terms start today, or on the day the money is given if that is still ahead. */
export const startsOn = (today: Day, terms: Terms): Day => (terms.givenOn > today ? terms.givenOn : today);

/** Only a running loan without interest can be turned into one with interest. Others can change their terms. */
export const canConvert = (book: Book, today: Day): boolean => {
  const position = positionOn(book, today);
  return Boolean(position && !position.closed && !book.changeProposal && position.terms.yearlyRate === 0 && position.terms.givenOn <= today);
};
