import Link from "next/link";
import type { Person } from "@/lib/accounts";
import { positionOn, type Book } from "@/lib/loan/book";
import { showDay } from "@/lib/loan/dates";
import type { Snapshot } from "@/lib/loan/engine";
import { showMoney } from "@/lib/loan/money";

type Item = { book: Book; position: Snapshot | null };

const needsMe = (book: Book, me: Person) =>
  Boolean((book.proposal && book.proposal.byId !== me.id) || (book.changeProposal && book.changeProposal.byId !== me.id)
    || book.payments.some((p) => (p.status === "waiting" && p.byId !== me.id) || (p.cancelAskedBy && p.cancelAskedBy !== me.id)));

function status({ book, position }: Item, me: Person, other: Person | undefined, today: string): string {
  if (!position) {
    const amount = showMoney(book.proposal?.terms.amount ?? 0);
    if (book.proposal?.byId !== me.id) return `${amount} suggested, not started`;
    return other ? `${amount} suggested, waiting for ${other.name}` : `${amount} suggested, invite the borrower`;
  }
  if (position.closed) return `${showMoney(book.loan?.terms.amount ?? 0)} loan, nothing more owed`;
  if (position.terms.givenOn > today) return `${showMoney(position.balance)} starts on ${showDay(position.terms.givenOn)}`;
  const next = position.upcoming.find((r) => r.total > 0);
  const due = position.dueNow > 0
    ? `${showMoney(position.dueNow)} due now${position.late > 0 ? ", part of it late" : ""}`
    : next ? `next payment on ${showDay(next.dueOn)}` : "nothing due";
  return `${showMoney(position.balance + position.fees)} owed, ${due}`;
}

/** The front page when there is more than one loan. */
export function LoanList({ me, other, books, today }: { me: Person; other?: Person; books: Book[]; today: string }) {
  const items = books.map((book): Item => ({ book, position: positionOn(book, today) }));
  const running = items.flatMap(({ position: p }) => (p && !p.closed && p.terms.givenOn <= today ? [p] : []));
  const owed = running.reduce((sum, p) => sum + p.balance + p.fees, 0);
  const due = running.reduce((sum, p) => sum + p.dueNow, 0);
  const open = items.filter((i) => !i.position?.closed);
  const closed = items.filter((i) => i.position?.closed);
  const who = me.role === "borrower" ? "You owe" : `${other?.name ?? "The borrower"} owes`;

  const list = (shown: Item[]) => (
    <ul className="mt-3 divide-y divide-line border-y border-line">
      {shown.map((item) => (
        <li key={item.book.number} className="py-3">
          <Link className="text-link break-words" href={`/loan/${item.book.number}`}>{item.book.name}</Link>
          <p className="mt-0.5 text-muted">{status(item, me, other, today)}</p>
          {needsMe(item.book, me) && <p className="mt-0.5 font-medium text-alert">Needs your answer</p>}
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <h1>{running.length > 0 ? `${who} ${showMoney(owed)}` : "Your loans"}</h1>
      {running.length > 0 && (
        <p className="mt-2 text-muted">
          {running.length === 1 ? "On 1 running loan" : `In total, on ${running.length} running loans`}, counting confirmed payments only. {due > 0 ? <><strong className="text-alert">{showMoney(due)}</strong> is due now.</> : "Nothing is due today."}
        </p>
      )}
      {open.length > 0 && <section className="mt-8"><h2>Loans</h2>{list(open)}</section>}
      {closed.length > 0 && <section className="mt-8"><h2>Fully paid</h2>{list(closed)}</section>}
    </>
  );
}
