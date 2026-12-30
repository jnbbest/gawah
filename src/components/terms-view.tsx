import { showDay } from "@/lib/loan/dates";
import { monthInterest, type PlanRow } from "@/lib/loan/engine";
import { showMoney, showPercent } from "@/lib/loan/money";
import { STYLE_NAMES, type Terms } from "@/lib/loan/terms";

const months = (n: number) => `${n} ${n === 1 ? "month" : "months"}`;

export function termRows(terms: Terms): [string, string][] {
  const interestBearing = terms.yearlyRate > 0;
  // One payment has a single date, which need not be a whole month away.
  const single = terms.instalments === 1 && terms.holidayMonths === 0;
  return [
    ["Loan amount", showMoney(terms.amount)],
    ["Money given on", showDay(terms.givenOn)],
    ["Interest", interestBearing ? `${showPercent(terms.yearlyRate)} a year, counted monthly on what is still owed` : "None"],
    ["Repayment", single ? "One payment" : STYLE_NAMES[terms.style]],
    ...(single ? [] : [["Length", `${months(terms.instalments)}${terms.holidayMonths ? ` after ${months(terms.holidayMonths)} of holiday` : ""}`] as [string, string]]),
    ...(terms.style === "emi" && terms.emi
      ? [["Monthly EMI", `${showMoney(terms.emi)}, and the last payment is whatever is left`] as [string, string]]
      : []),
    [single ? "To be paid back on" : "First monthly date", showDay(terms.firstDueOn)],
    ...(terms.holidayMonths && interestBearing
      ? [["Holiday interest", terms.holidayInterest ? "Joins the loan each month" : "None"] as [string, string]]
      : []),
    ["Paying early", `Allowed any time${terms.prepayCharge ? `, with a ${showPercent(terms.prepayCharge)} charge` : ", no charge"}`],
    ...(terms.style === "emi"
      ? [["After paying part early", terms.prepayEffect === "shorten" ? "Same instalment, loan ends sooner" : "Same end date, smaller instalments"] as [string, string]]
      : []),
    ["Grace period", terms.graceDays ? `${terms.graceDays} days after the due date` : "None"],
    ...(interestBearing
      ? [["If still unpaid after that", terms.compound ? "Unpaid interest joins the loan and earns interest (compounding)" : "Unpaid interest does not earn interest"] as [string, string]]
      : []),
    ["Late fee", terms.lateFee ? `${showMoney(terms.lateFee)} for each missed instalment` : "None"],
    ...(terms.notes ? [["Notes", terms.notes] as [string, string]] : []),
  ];
}

/** With `before`, points out every line that is different from that earlier version. */
export function TermsList({ terms, before }: { terms: Terms; before?: Terms }) {
  const old = before && new Map(termRows(before));
  const now = termRows(terms);
  const gone = old ? [...old].filter(([name]) => !now.some(([n]) => n === name)) : [];
  return (
    <dl className="mt-4 divide-y divide-line border-y border-line">
      {now.map(([name, value]) => (
        <div key={name} className="grid grid-cols-[9rem_1fr] gap-3 py-2.5">
          <dt className="text-muted">{name}</dt>
          <dd className="min-w-0 break-words whitespace-pre-line">
            {value}
            {old && old.get(name) !== value && <span className="mt-1 block text-sm font-medium text-alert">Changed. Before: {old.get(name) ?? "not set"}</span>}
          </dd>
        </div>
      ))}
      {gone.map(([name, value]) => (
        <div key={name} className="grid grid-cols-[9rem_1fr] gap-3 py-2.5">
          <dt className="text-muted">{name}</dt>
          <dd className="min-w-0 break-words text-sm font-medium text-alert">No longer applies. Before: {value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function PlanSummary({ rows, terms }: { rows: PlanRow[]; terms: Terms }) {
  const paid = rows.filter((r) => r.total > 0);
  const first = paid[0];
  const last = paid.at(-1);
  if (!first || !last) return null;
  const lastDiffers = last.total !== first.total;
  const all = paid.reduce((sum, r) => sum + r.total, 0);
  return (
    <p className="mt-4 rounded-lg bg-leaf-soft px-4 py-3">
      {paid.length === 1 ? (
        <>One payment of <strong>{showMoney(first.total)}</strong> on {showDay(first.dueOn)}.</>
      ) : (
        <><strong>{showMoney(first.total)}</strong> a month from {showDay(first.dueOn)}{lastDiffers ? `, then a last payment of ${showMoney(last.total)} on ` : " until "}{showDay(last.dueOn)}.</>
      )}{" "}
      In total {showMoney(all)}, of which {showMoney(Math.max(0, all - terms.amount))} is interest.
    </p>
  );
}

export function PlanTable({ rows }: { rows: PlanRow[] }) {
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full text-right text-sm tabular-nums">
        <thead>
          <tr className="border-b border-line text-muted">
            <th scope="col" className="py-2 pr-2 text-left font-medium">Date</th>
            <th scope="col" className="px-2 font-medium">To pay</th>
            <th scope="col" className="px-2 font-medium">Interest</th>
            <th scope="col" className="pl-2 font-medium">Loan left</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.dueOn} className="border-b border-line">
              <th scope="row" className="py-2 pr-2 text-left font-normal whitespace-nowrap">{showDay(r.dueOn)}</th>
              <td className="px-2">{r.total ? showMoney(r.total) : "–"}</td>
              <td className="px-2">{showMoney(r.monthInterest)}</td>
              <td className="pl-2">{showMoney(r.balance)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.some((r) => r.monthInterest !== r.interest) && (
        <p className="mt-2 text-left text-sm text-muted">Interest is shown in the month it is counted. Where nothing is to be paid, it is added to the loan left.</p>
      )}
    </div>
  );
}

/** The missed-payment rule in plain words, with sums from this loan. */
export function MissedExample({ terms, rows }: { terms: Terms; rows: PlanRow[] }) {
  const index = rows.findIndex((r) => r.total > 0);
  const first = rows[index];
  if (!first || terms.yearlyRate === 0) return null;
  const loan = first.principal + first.balance;
  const last = index === rows.length - 1;
  return (
    <p className="mt-3 text-muted">
      <strong className="font-medium text-ink">If a payment is missed:</strong> say nothing is paid of the {showMoney(first.total)} due on {showDay(first.dueOn)}.{" "}
      {terms.graceDays > 0 ? `Within ${terms.graceDays} days, nothing is added. After that` : "From the next day"} the month counts as missed.{" "}
      {terms.compound && first.interest > 0
        ? `Its ${showMoney(first.interest)} interest joins the loan, which becomes ${showMoney(loan)} + ${showMoney(first.interest)} = ${showMoney(loan + first.interest)}, and later interest is counted on that.`
        : "Its unpaid interest is still owed but earns no interest."}{" "}
      {last ? "Everything stays due, and interest is added each month until it is paid." : terms.style === "emi" ? "The instalment stays the same, so the loan runs longer." : ""}
      {terms.lateFee ? ` A ${showMoney(terms.lateFee)} late fee is added too.` : ""}
    </p>
  );
}
