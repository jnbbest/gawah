import { showDay, type Day } from "@/lib/loan/dates";
import { unpaidOn, type Snapshot } from "@/lib/loan/engine";
import { showMoney } from "@/lib/loan/money";
import { checkPast, type PastPayment } from "@/lib/loan/past";
import type { Terms } from "@/lib/loan/terms";

const listed = (paid: PastPayment[]) => JSON.stringify(paid.map((p) => [p.paidOn, p.amount, p.kind]));
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Splits what is due into planned instalments and what paying late added, with the reason for each addition. */
export function DueBreakdown({ position }: { position: Snapshot }) {
  const extra = position.dues.filter((d) => !d.settledOn).reduce((sum, d) => sum + d.extra - d.paidExtra, 0);
  if (extra + position.fees === 0) return null;
  const reasons = position.charges.filter((c) => c.type === "extra_interest").toReversed();
  return (
    <div className="mt-2">
      <p>
        The {showMoney(position.dueNow)} due now is {showMoney(position.dueNow - extra - position.fees)} of instalments
        {extra > 0 ? ` + ${showMoney(extra)} interest for paying late` : ""}
        {position.fees > 0 ? ` + ${showMoney(position.fees)} in late fees` : ""}. The instalment itself has not changed.
      </p>
      {reasons.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer underline underline-offset-4">Why was interest added?</summary>
          <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto text-sm" tabIndex={0} aria-label="Interest added for paying late">
            {reasons.map((c) => (
              <li key={c.key}>{showMoney(c.amount)} for the month to {showDay(c.dueOn)}: one month's interest on {showMoney(c.before)} that stayed unpaid past its grace period.</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** Where an older loan stands today, once its earlier payments are counted. */
export function PastPosition({ paid, position }: { paid: PastPayment[]; position: Snapshot }) {
  const unpaid = position.dues.filter((d) => unpaidOn(d) > 0);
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
      <DueBreakdown position={position} />
      {unpaid.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer font-medium text-alert">{count(unpaid.length, "month is", "months are")} not fully paid</summary>
          <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto" tabIndex={0} aria-label="Months not fully paid">
            {unpaid.map((d) => (
              <li key={d.dueOn} className="flex justify-between gap-4">
                <span>{showDay(d.dueOn)}{d.extra > d.paidExtra ? `, with ${showMoney(d.extra - d.paidExtra)} for paying late` : ""}{d.isLate ? "" : ", still in the grace period"}</span>
                <span>{showMoney(unpaidOn(d))}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm">Each payment covers the oldest unpaid month first, so after a missed month every later payment settles the month before it.</p>
        </details>
      )}
    </div>
  );
}

/** The earlier payments that are agreed together with the terms. */
export function PastSummary({ terms, paid, today, before }: { terms: Terms; paid: PastPayment[]; today: Day; before?: PastPayment[] }) {
  if (terms.givenOn >= today) return null;
  const checked = checkPast(terms, paid, today);
  if (!checked.ok || (paid.length === 0 && checked.position.dueNow === 0)) return null;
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
