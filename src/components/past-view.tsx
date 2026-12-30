import { showDay, type Day } from "@/lib/loan/dates";
import { unpaidOn, type Snapshot } from "@/lib/loan/engine";
import { showMoney } from "@/lib/loan/money";
import { checkPast, type PastPayment } from "@/lib/loan/past";
import type { Terms } from "@/lib/loan/terms";

const listed = (paid: PastPayment[]) => JSON.stringify(paid.map((p) => [p.paidOn, p.amount, p.kind]));
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Every missed month, with the sum that added its interest to the loan. */
export function MissedMonths({ position }: { position: Snapshot }) {
  const { terms, pastEnd } = position;
  const missed = position.dues.filter((d) => d.isLate && d.dueOn >= terms.firstDueOn && d.missedPrincipal + d.missedInterest > 0).toReversed();
  if (missed.length === 0) return null;
  const last = position.upcoming.at(-1);
  const added = position.charges.filter((c) => c.type === "extra_interest" && c.dueOn >= terms.firstDueOn).toReversed();
  return (
    <div className="mt-2 space-y-2">
      <ul className="max-h-72 space-y-2 overflow-y-auto" tabIndex={0} aria-label="Missed months">
        {added.map((c) => <li key={c.key}>{showDay(c.dueOn)}: {showMoney(c.amount)} interest was added for the month, on the {showMoney(c.before)} still unpaid.</li>)}
        {missed.map((d) => {
          const unpaid = d.missedPrincipal + d.missedInterest;
          return (
            <li key={d.dueOn}>
              <strong className="font-medium">{showDay(d.dueOn)} was missed.</strong> {showMoney(unpaid)} {unpaid < d.principal + d.interest ? `of ${showMoney(d.principal + d.interest)} ` : ""}was not paid.
              {d.missedInterest > 0 ? ` Its unpaid interest joined the loan: ${showMoney(d.loanBefore)} + ${showMoney(d.missedInterest)} = ${showMoney(d.loanBefore + d.missedInterest)}.` : ""}
            </li>
          );
        })}
      </ul>
      {!pastEnd && last && <p>{terms.style === "emi" ? "The instalment stays the same. " : ""}The last payment is now on {showDay(last.dueOn)}.</p>}
    </div>
  );
}

/** Where an older loan stands today, once its earlier payments are counted. */
export function PastPosition({ paid, position }: { paid: PastPayment[]; position: Snapshot }) {
  const unpaid = position.dues.filter((d) => !position.pastEnd && unpaidOn(d) > 0);
  return (
    <div className="mt-4 rounded-lg bg-leaf-soft px-4 py-3">
      <p>
        <strong>Paid so far:</strong> {showMoney(paid.reduce((sum, p) => sum + p.amount, 0))} in {count(paid.length, "payment", "payments")}.
      </p>
      <p className="mt-1">
        <strong>Owed today:</strong> {position.closed ? "nothing, the loan is fully paid" : showMoney(position.balance + position.fees)}
        {position.dueNow > 0 ? `, of which ${showMoney(position.dueNow)} is due now` : ""}.
        {position.credit > 0 ? ` ${showMoney(position.credit)} is paid ahead.` : ""}
      </p>
      <MissedMonths position={position} />
      {unpaid.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer font-medium text-alert">{count(unpaid.length, "month", "months")} with something due</summary>
          <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto" tabIndex={0} aria-label="Months not fully paid">
            {unpaid.map((d) => (
              <li key={d.dueOn} className="flex justify-between gap-4">
                <span>{showDay(d.dueOn)}{d.isLate ? ", late fee or interest" : ", still in the grace period"}</span>
                <span>{showMoney(unpaidOn(d))}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** The earlier payments that are agreed together with the terms. */
export function PastSummary({ terms, paid, today, before }: { terms: Terms; paid: PastPayment[]; today: Day; before?: PastPayment[] }) {
  if (terms.givenOn >= today) return null;
  const checked = checkPast(terms, paid, today);
  if (!checked.ok || (paid.length === 0 && checked.position.dues.length === 0)) return null;
  return (
    <section className="mt-6">
      <h2>Payments already made</h2>
      <p className="mt-1 text-muted">These are part of what you both agree. Check them against your own records.</p>
      {before && listed(before) !== listed(paid) && (
        <div className="mt-2 text-sm font-medium text-alert">
          <p>This list changed. Before: {before.length === 0 ? "no payments" : before.map((p) => `${showMoney(p.amount)} on ${showDay(p.paidOn)}`).join(", ")}.</p>
        </div>
      )}
      <PastPosition paid={paid} position={checked.position} />
      {paid.length > 0 && (
        <ul className="mt-3 divide-y divide-line border-y border-line">
          {paid.map((p, index) => (
            <li key={index} className="flex justify-between gap-4 py-2">
              <span>{showDay(p.paidOn)}{p.kind === "prepayment" ? "; anything beyond what was due lowered the loan" : ""}</span>
              <span>{showMoney(p.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
