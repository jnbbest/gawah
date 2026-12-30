import { answerPaymentAction, markPaymentAction } from "@/app/actions";
import type { BookPayment } from "@/lib/loan/book";
import { looksLikeSame } from "@/lib/loan/actions";
import { showDay } from "@/lib/loan/dates";
import { showMoney, showPercent } from "@/lib/loan/money";
import { ActionForm } from "./action-form";

type Answer = "confirm" | "reject" | "withdraw" | "ask_cancel" | "agree_cancel" | "refuse_cancel";

function AnswerForm(props: { loan: number; payment: number; answer: Answer; button: string; look?: "main" | "second" | "link"; why?: string }) {
  return (
    <ActionForm action={answerPaymentAction} button={props.button} look={props.look} className="mt-3 space-y-3">
      <input type="hidden" name="loan" value={props.loan} />
      <input type="hidden" name="payment" value={props.payment} />
      <input type="hidden" name="answer" value={props.answer} />
      {props.why && (
        <label className="block font-medium">
          {props.why}
          <input className="field" name="reason" required maxLength={300} />
        </label>
      )}
    </ActionForm>
  );
}

const title = (p: BookPayment) => `${showMoney(p.amount)} paid on ${showDay(p.paidOn)}`;

/** Payments that need an answer, with the buttons this person is allowed to use. */
export function OpenPayments({ loan, payments, all, me, other, prepayCharge }: { loan: number; payments: BookPayment[]; /** Payments of every loan. Those of another loan say which. */ all: (BookPayment & { loan?: string })[]; me: string; other: string; prepayCharge: number }) {
  return payments.map((p) => {
    const same = p.status === "waiting" && all.find((q) => q.seq !== p.seq && (q.status === "waiting" || q.status === "confirmed") && looksLikeSame(p, q));
    const mine = p.byId === me;
    return (
      <article key={p.seq} className="mt-4 rounded-lg border border-line bg-white px-4 py-4">
        <h3 className="font-semibold">{title(p)}</h3>
        {p.kind === "prepayment" && <p className="text-sm text-muted">Anything beyond what is due lowers the loan{prepayCharge > 0 ? `, less the agreed ${showPercent(prepayCharge)} charge for paying early` : ""}.</p>}
        {same && <p className="mt-2 font-medium text-alert">Check this is not the same money twice: {title(same)} is already recorded{same.loan ? ` on ${same.loan}` : ""}, marked by {same.byName}.</p>}
        {p.note && <p className="mt-1 break-words">“{p.note}”</p>}
        {p.cancelAskedBy ? (
          <>
            <p className="mt-2 text-muted">{p.cancelAskedBy === me ? `You asked ${other}` : `${other} asked`} to cancel this confirmed payment: “{p.cancelReason}”</p>
            {p.cancelAskedBy !== me && <AnswerForm loan={loan} payment={p.seq} answer="agree_cancel" button="Agree to cancel it" />}
            <AnswerForm loan={loan} payment={p.seq} answer="refuse_cancel" button="Keep the payment" look="second" />
          </>
        ) : mine ? (
          <>
            <p className="mt-2 text-muted">Waiting for {other} to confirm. The balance has not changed yet.</p>
            <AnswerForm loan={loan} payment={p.seq} answer="withdraw" button="Withdraw it" look="link" />
          </>
        ) : (
          <>
            <p className="mt-2 text-muted">{p.byName} marked this. Confirm only if it matches what really happened.</p>
            <AnswerForm loan={loan} payment={p.seq} answer="confirm" button="Confirm payment" />
            <details className="mt-3">
              <summary className="text-link">Something is wrong</summary>
              <AnswerForm loan={loan} payment={p.seq} answer="reject" button="Reject payment" look="second" why="What is wrong?" />
            </details>
          </>
        )}
      </article>
    );
  });
}

export function MarkPayment({ loan, today, suggested, toClose, closingCharge, prepayCharge, lender }: { loan: number; today: string; suggested: number; toClose: number; closingCharge: number; prepayCharge: number; lender: boolean }) {
  return (
    <ActionForm action={markPaymentAction} button="Mark payment">
      <input type="hidden" name="loan" value={loan} />
      <label className="block font-medium">
        Amount (₹)
        <input className="field" name="amount" inputMode="decimal" defaultValue={suggested ? String(suggested / 100) : ""} required />
        <span className="mt-1 block text-sm font-normal text-muted">Closing the whole loan today takes {showMoney(toClose)}{closingCharge > 0 ? `, including the agreed ${showMoney(closingCharge)} charge for paying early` : ""}.</span>
      </label>
      <label className="block font-medium">
        Date it was paid
        <input className="field" name="paidOn" type="date" defaultValue={today} max={today} required />
      </label>
      <label className="block font-medium">
        If it is more than what is due
        <select className="field" name="kind" defaultValue="instalment">
          <option value="instalment">Keep the rest for the next instalment</option>
          <option value="prepayment">Use the rest to lower or close the loan</option>
        </select>
        {prepayCharge > 0 && <span className="mt-1 block text-sm font-normal text-muted">Lowering the loan early costs the agreed {showPercent(prepayCharge)} of that part. Keeping money for later instalments costs nothing.</span>}
      </label>
      <label className="block font-medium">
        Note (optional)
        <input className="field" name="note" maxLength={200} placeholder="UPI reference or bank transfer" />
      </label>
      <p className="text-sm text-muted">
        {lender ? "The borrower" : "The lender"} must confirm it before the balance changes. Payments of ₹20,000 or more should not be made in cash.
      </p>
    </ActionForm>
  );
}

const STATUS: Record<BookPayment["status"], string> = {
  waiting: "Waiting", confirmed: "Confirmed", rejected: "Rejected", withdrawn: "Withdrawn", cancelled: "Cancelled",
};

export function PaymentList({ loan, payments, lastChange }: { loan: number; payments: BookPayment[]; lastChange: number }) {
  if (payments.length === 0) return <p className="mt-2 text-muted">No payments yet.</p>;
  return (
    <ul className="mt-3 divide-y divide-line border-y border-line">
      {payments.toReversed().map((p) => (
        <li key={p.seq} className="py-3">
          <div className="flex justify-between gap-4">
            <span>{title(p)}</span>
            <span className={p.status === "confirmed" ? "font-medium text-leaf" : "text-muted"}>{STATUS[p.status]}</span>
          </div>
          {p.reason && <p className="text-sm text-muted">“{p.reason}”</p>}
          {p.status === "confirmed" && !p.cancelAskedBy && p.seq > lastChange && (
            <details>
              <summary className="cursor-pointer text-sm text-muted underline underline-offset-4">Confirmed by mistake?</summary>
              <AnswerForm loan={loan} payment={p.seq} answer="ask_cancel" button="Ask to cancel it" look="second" why="Why should it be cancelled?" />
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}
