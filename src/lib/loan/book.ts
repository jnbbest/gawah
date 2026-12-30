/**
 * Reads the history from the first entry to the last and works out where the loan stands.
 * There is no separate table of payments or terms that could disagree with the history.
 */
import type { HistoryEntry } from "../history";
import { addDays, addMonths, type Day } from "./dates";
import { runLoan, unpaidOn, type Change, type Due, type Payment, type Snapshot } from "./engine";
import { pastSeq, type PastPayment } from "./past";
import type { Terms } from "./terms";

export type PaymentStatus = "waiting" | "confirmed" | "rejected" | "withdrawn" | "cancelled";

export type BookPayment = {
  seq: number;
  amount: number;
  paidOn: Day;
  kind: "instalment" | "prepayment";
  note: string;
  byId: string;
  byName: string;
  markedAt: Date;
  status: PaymentStatus;
  reason: string;
  /** Who asked to cancel it after it was confirmed, while the other person has not answered. */
  cancelAskedBy: string | null;
  cancelReason: string;
};

export type Proposal = { seq: number; terms: Terms; byId: string; byName: string };
export type ChangeProposal = Proposal & {
  forgive: number;
  carriedOver: number;
  /** Turns an interest-free loan into one with interest, counted from the day both agree. */
  convert: boolean;
};

/** One loan. Two people can have several, each with its own terms, payments and charges. */
export type Book = {
  /** 1 for the first loan, 2 for the next, and so on. A number is never used again. */
  number: number;
  name: string;
  /** Terms waiting for an answer before the loan starts. */
  proposal: (Proposal & { paid: PastPayment[]; /** The version it replaced, to point out what changed. */ before: { terms: Terms; paid: PastPayment[] } | null }) | null;
  /** Terms both accepted at the start. */
  loan: { terms: Terms; acceptedAt: Date } | null;
  changeProposal: ChangeProposal | null;
  changes: Change[];
  payments: BookPayment[];
  /** Automatic charges already written to the history. */
  charged: Map<string, number>;
  /** The day those charges were last worked out for. */
  rulesUpTo: Day;
};

export const newBook = (number: number): Book => ({
  number, name: `Loan ${number}`, proposal: null, loan: null, changeProposal: null, changes: [], payments: [], charged: new Map(), rulesUpTo: "",
});

/** Which loan an entry is about, or null if it is about an account. Entries from before there could be several are about the first. */
export function loanOf({ action, details }: Pick<HistoryEntry, "action" | "details">): number | null {
  if (!/^(loan|payment|change|rules)\./.test(action)) return null;
  return typeof details.loan === "number" ? details.loan : 1;
}

/** Every loan in order, so that loan 1 is first. */
export function openBooks(entries: HistoryEntry[]): Book[] {
  const byLoan = new Map<number, HistoryEntry[]>();
  for (const entry of entries) {
    const number = loanOf(entry);
    if (number === null) continue;
    const own = byLoan.get(number);
    if (own) own.push(entry);
    else byLoan.set(number, [entry]);
  }
  return [...byLoan].sort(([a], [b]) => a - b).map(([number, own]) => openBook(number, own));
}

/** Loans that were suggested or started, without the ones cancelled before they began. */
export const liveBooks = (books: Book[]): Book[] => books.filter((b) => b.proposal || b.loan);

function openBook(number: number, entries: HistoryEntry[]): Book {
  const book = newBook(number);
  const update = (seq: unknown, change: Partial<BookPayment>) => {
    const payment = book.payments.find((p) => p.seq === seq);
    if (payment) Object.assign(payment, change);
  };

  for (const { seq, at, actorId, actorName, action, details } of entries) {
    // Every entry was checked before it was written, so its details can be trusted here.
    const d = details as Record<string, any>;
    const by = { byId: actorId ?? "", byName: actorName };
    switch (action) {
      case "loan.proposed":
        book.name = d.name || `Loan ${number}`;
        book.proposal = { seq, terms: d.terms, paid: d.paid ?? [], before: book.proposal && { terms: book.proposal.terms, paid: book.proposal.paid }, ...by };
        break;
      case "loan.accepted":
        if (book.proposal) {
          const { terms, paid, byId, byName } = book.proposal;
          book.loan = { terms, acceptedAt: at };
          // Accepting the terms confirms the payments listed with them.
          book.payments = paid.map((p, index) => ({
            seq: pastSeq(seq, index), amount: p.amount, paidOn: p.paidOn, kind: p.kind, note: "Paid before this record began", byId, byName,
            markedAt: at, status: "confirmed", reason: "", cancelAskedBy: null, cancelReason: "",
          }));
        }
        book.proposal = null;
        break;
      case "loan.dropped":
        book.proposal = null;
        break;
      case "change.proposed":
        book.changeProposal = { seq, terms: d.terms, forgive: d.forgive, carriedOver: d.carriedOver, convert: d.convert === true, ...by };
        break;
      case "change.accepted":
        book.changes.push({ seq, on: d.on ?? d.terms.givenOn, terms: d.terms, forgive: d.forgive });
        book.changeProposal = null;
        break;
      case "change.declined":
      case "change.withdrawn":
        book.changeProposal = null;
        break;
      case "payment.marked":
        book.payments.push({
          seq, amount: d.amount, paidOn: d.paidOn, kind: d.kind, note: d.note, ...by,
          markedAt: at, status: "waiting", reason: "", cancelAskedBy: null, cancelReason: "",
        });
        break;
      case "payment.confirmed":
        update(d.payment, { status: "confirmed" });
        break;
      case "payment.rejected":
        update(d.payment, { status: "rejected", reason: d.reason });
        break;
      case "payment.withdrawn":
        update(d.payment, { status: "withdrawn" });
        break;
      case "payment.cancel_asked":
        update(d.payment, { cancelAskedBy: actorId, cancelReason: d.reason });
        break;
      case "payment.cancel_refused":
        update(d.payment, { cancelAskedBy: null, cancelReason: "" });
        break;
      case "payment.cancelled":
        update(d.payment, { status: "cancelled", cancelAskedBy: null, reason: d.reason });
        break;
      case "rules.applied":
        for (const { key } of d.reversed) book.charged.delete(key);
        for (const { key, amount } of d.added) book.charged.set(key, amount);
        book.rulesUpTo = d.on;
        break;
    }
  }
  return book;
}

/** The new terms as they would be if accepted on this day. */
export const termsIfAccepted = (change: ChangeProposal, on: Day): Terms =>
  change.convert ? { ...change.terms, givenOn: on, firstDueOn: addMonths(on, 1) } : change.terms;

/** The loan's position on a day, or null before both people have agreed. */
export function positionOn(book: Book, day: Day, extra: Payment[] = []): Snapshot | null {
  if (!book.loan) return null;
  const confirmed = book.payments.filter((p) => p.status === "confirmed");
  return runLoan(book.loan.terms, [...confirmed, ...extra], book.changes, day);
}

const owed = (s: Snapshot | null) => (s ? s.balance + s.fees - s.credit : 0);

/** What letting a grace period end would cost, found by running the loan both ways. */
export function costOfWaiting(book: Book, position: Snapshot, due: Due): { pay: number; by: Day; extra: number } {
  // Instalments from before a change of terms are settled: their unpaid part moved into the new loan.
  const pay = position.dues.filter((d) => !d.settledOn && d.dueOn <= due.dueOn).reduce((sum, d) => sum + unpaidOn(d), 0);
  const by = addDays(due.lateFrom, -1);
  // Interest shows up on a monthly date, so look on the first one after the grace period if none has passed yet.
  let month = 0;
  while (addMonths(position.terms.firstDueOn, month) <= due.dueOn) month++;
  const nextMonth = addMonths(position.terms.firstDueOn, month);
  const day = nextMonth > due.lateFrom ? nextMonth : due.lateFrom;
  const paid = positionOn(book, day, [{ seq: Number.MAX_SAFE_INTEGER, paidOn: by, amount: pay, kind: "instalment" }]);
  return { pay, by, extra: Math.max(0, owed(positionOn(book, day)) - owed(paid) - pay) };
}
