import { showDay, type Day } from "@/lib/loan/dates";
import { unpaidOn, type Snapshot } from "@/lib/loan/engine";
import { showMoney } from "@/lib/loan/money";
import { checkPast, type PastPayment } from "@/lib/loan/past";
import type { Terms } from "@/lib/loan/terms";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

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
      {unpaid.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer font-medium text-alert">{count(unpaid.length, "month is", "months are")} not fully paid</summary>
          <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto" tabIndex={0} aria-label="Months not fully paid">
            {unpaid.map((d) => (
              <li key={d.dueOn} className="flex justify-between gap-4">
                <span>{showDay(d.dueOn)}{d.isLate ? "" : ", still in the grace period"}</span>
                <span>{showMoney(unpaidOn(d))}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm">Each payment covers the oldest unpaid month first. Interest for paying late is included.</p>
        </details>
      )}
    </div>
  );
}

/** The earlier payments that are agreed together with the terms. */
export function PastSummary({ terms, paid, today }: { terms: Terms; paid: PastPayment[]; today: Day }) {
  if (terms.givenOn >= today) return null;
  const checked = checkPast(terms, paid, today);
  if (!checked.ok || (paid.length === 0 && checked.position.dueNow === 0)) return null;
  return (
    <section className="mt-6">
      <h2>Payments already made</h2>
      <p className="mt-1 text-muted">These are part of what you both agree. Check them against your own records.</p>
      <PastPosition paid={paid} position={checked.position} />
      {paid.length > 0 && (
        <ul className="mt-3 divide-y divide-line border-y border-line">
          {paid.map((p, index) => (
            <li key={index} className="flex justify-between gap-4 py-2">
              <span>{showDay(p.paidOn)}{p.kind === "prepayment" ? ", lowered the loan early" : ""}</span>
              <span>{showMoney(p.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
