"use client";

import { useState } from "react";
import { isDay, showDay, type Day } from "@/lib/loan/dates";
import { previewPlan, runLoan } from "@/lib/loan/engine";
import { plainDigits, readMoney, showMoney } from "@/lib/loan/money";
import { checkPast, type PastPayment } from "@/lib/loan/past";
import type { Terms } from "@/lib/loan/terms";
import { PastPosition } from "./past-view";

/** Null means "as planned", so the date and amount follow the terms until someone edits them. */
type Edit = { paidOn: string | null; amount: string | null };
type Other = { id: number; paidOn: string; amount: string; kind: PastPayment["kind"] };

const plain = (paise: number) => showMoney(paise).replace("₹", "");
const AS_PLANNED: Edit = { paidOn: null, amount: null };

type Row = { month: number; dueOn: Day; total: number };

/**
 * The instalments that have fallen due, with the amounts they had once early payments are counted.
 * Early payments change later instalments, which changes what "paid as planned" means, so it settles in a few rounds.
 */
function dueRows(terms: Terms, today: Day, list: (rows: Row[]) => PastPayment[]): Row[] {
  const planned = previewPlan(terms).filter((r) => r.total > 0 && r.dueOn <= today).map((r, i) => ({ month: i + 1, dueOn: r.dueOn, total: r.total }));
  let rows = planned;
  for (let round = 0; round < 5; round++) {
    const paid = list(rows).filter((p) => isDay(p.paidOn) && p.amount > 0);
    if (!paid.some((p) => p.kind === "prepayment")) return planned;
    const { dues } = runLoan(terms, paid.toSorted((a, b) => (a.paidOn < b.paidOn ? -1 : 1)).map((p, seq) => ({ ...p, seq })), [], today);
    const totals = new Map(dues.map((d) => [d.dueOn, d.principal + d.interest]));
    const next = planned.flatMap((r) => { const total = totals.get(r.dueOn) ?? 0; return total > 0 ? [{ ...r, total }] : []; });
    if (JSON.stringify(next) === JSON.stringify(rows)) break;
    rows = next;
  }
  return rows;
}

/** For a loan that began earlier: which instalments were paid, when, and any other payments. */
export function PastPayments({ terms, today, start }: { terms: Terms | null; today: Day; start: PastPayment[] }) {
  // Corrections are kept apart from the ticks, so unticking a month or retyping the count never loses them.
  const [ticked, setTicked] = useState<Set<number>>(() => new Set(start.flatMap((p) => p.month ?? [])));
  const [edits, setEdits] = useState<Record<number, Edit>>(() => {
    const planned = terms ? previewPlan(terms).filter((r) => r.total > 0) : [];
    return Object.fromEntries(start.flatMap((p) => {
      if (p.month === null) return [];
      const row = planned[p.month - 1];
      return [[p.month, { paidOn: p.paidOn === row?.dueOn ? null : p.paidOn, amount: p.amount === row?.total ? null : plain(p.amount) }]];
    }));
  });
  const [counted, setCounted] = useState<string | null>(null);
  const [others, setOthers] = useState<Other[]>(() =>
    start.filter((p) => p.month === null).map((p, id) => ({ id, paidOn: p.paidOn, amount: plain(p.amount), kind: p.kind })),
  );
  // Without readable terms nothing can be checked, so the server is told the list is missing rather than empty.
  if (!terms) return <input type="hidden" name="paid" value="" />;
  if (terms.givenOn >= today) return null;

  const list = (rows: Row[]): PastPayment[] => [
    ...rows.flatMap(({ month, dueOn, total }) => {
      if (!ticked.has(month)) return [];
      const { paidOn, amount } = edits[month] ?? AS_PLANNED;
      return [{ month, paidOn: paidOn ?? dueOn, amount: amount === null ? total : (readMoney(amount) ?? 0), kind: "instalment" as const }];
    }),
    ...others.map((o) => ({ month: null, paidOn: o.paidOn, amount: readMoney(o.amount) ?? 0, kind: o.kind })),
  ];
  const due = dueRows(terms, today, list);
  const paid = list(due);
  const checked = checkPast(terms, paid, today);
  const dropped = [...ticked].filter((month) => !due.some((r) => r.month === month)).length;
  const paidCount = ticked.size - dropped;
  const lastTicked = due.findLast((r) => ticked.has(r.month));
  const skipped = due.find((r) => !ticked.has(r.month) && lastTicked && r.month < lastTicked.month);

  const setMonth = (month: number, edit: Edit) => setEdits({ ...edits, [month]: edit });
  const tick = (month: number, on: boolean) => {
    const next = new Set(ticked);
    if (on) next.add(month);
    else next.delete(month);
    setTicked(next);
    setCounted(null);
  };
  const payFirst = (text: string) => {
    const digits = plainDigits(text).replace(/\D/g, "").slice(0, 3);
    setCounted(digits);
    setTicked(new Set(due.slice(0, Number(digits)).map((r) => r.month)));
  };
  const setOther = (id: number, change: Partial<Other>) => setOthers(others.map((o) => (o.id === id ? { ...o, ...change } : o)));

  return (
    <fieldset className="rounded-lg border border-line px-4 py-4">
      <legend className="px-1 font-semibold">Payments already made</legend>
      <input type="hidden" name="paid" value={JSON.stringify(paid)} />
      <p className="text-muted">
        This loan began on {showDay(terms.givenOn)}, and {due.length === 1 ? "1 instalment has" : `${due.length} instalments have`} fallen due since. Enter what was paid, and the rest is counted as missed.
      </p>
      {due.length > 0 && (
        <>
          <label className="mt-4 block font-medium">
            How many instalments are already paid?
            <input className="field" inputMode="numeric" value={counted ?? paidCount} onChange={(e) => payFirst(e.target.value)} onFocus={(e) => e.target.select()} onBlur={() => setCounted(null)} />
            <span className="mt-1 block text-sm font-normal text-muted">Out of {due.length}. This ticks the oldest ones. Correct any date or amount below.</span>
          </label>
          <ul className="mt-4 max-h-96 divide-y divide-line overflow-y-auto border-y border-line">
            {due.map((row) => {
              const { month } = row;
              const isPaid = ticked.has(month);
              const edit = edits[month] ?? AS_PLANNED;
              return (
                <li key={month} className="px-1 py-3">
                  <label className="flex items-center gap-3">
                    <input type="checkbox" className="size-4 shrink-0 accent-leaf" checked={isPaid} onChange={(e) => tick(month, e.target.checked)} />
                    <span className="flex-1">{showDay(row.dueOn)}</span>
                    <span className={isPaid ? "" : "text-muted"}>{isPaid ? "Paid" : `${showMoney(row.total)} not paid`}</span>
                  </label>
                  {isPaid && (
                    <div className="mt-1 grid grid-cols-2 gap-3">
                      <input
                        className="field" type="date" aria-label={`Date instalment ${month} was paid`} min={terms.givenOn} max={today} required
                        value={edit.paidOn ?? row.dueOn} onChange={(e) => setMonth(month, { ...edit, paidOn: e.target.value })}
                      />
                      <input
                        className="field" inputMode="decimal" aria-label={`Amount paid for instalment ${month} (₹)`} required
                        value={edit.amount ?? plain(row.total)} onChange={(e) => setMonth(month, { ...edit, amount: e.target.value })}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {skipped && (
            <p className="mt-3 text-sm text-muted">
              {showDay(skipped.dueOn)} was missed, so the next payment covers it first. Each later payment then settles an earlier month, and the latest months are the ones left unpaid.
            </p>
          )}
        </>
      )}
      {dropped > 0 && (
        <p role="alert" className="mt-3 text-alert">
          {dropped === 1 ? "1 payment you ticked is" : `${dropped} payments you ticked are`} not counted, because fewer instalments are due under these terms. If the money was really paid, add it below as an extra payment.
        </p>
      )}
      {others.map((o, i) => (
        <div key={o.id} className="mt-4 rounded-lg border border-line px-3 py-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="font-medium">Date<input className="field" type="date" min={terms.givenOn} max={today} required value={o.paidOn} onChange={(e) => setOther(o.id, { paidOn: e.target.value })} /></label>
            <label className="font-medium">Amount (₹)<input className="field" inputMode="decimal" required value={o.amount} onChange={(e) => setOther(o.id, { amount: e.target.value })} /></label>
          </div>
          <label className="mt-3 block font-medium">
            If it was more than what was due
            <select className="field" value={o.kind} onChange={(e) => setOther(o.id, { kind: e.target.value as Other["kind"] })}>
              <option value="prepayment">The rest lowered the loan</option>
              <option value="instalment">The rest was kept for the next instalment</option>
            </select>
          </label>
          <button type="button" className="text-link mt-2" onClick={() => setOthers(others.filter((other) => other.id !== o.id))}>Remove extra payment {i + 1}</button>
        </div>
      ))}
      <button
        type="button" className="text-link mt-3"
        onClick={() => setOthers([...others, { id: Math.max(-1, ...others.map((o) => o.id)) + 1, paidOn: "", amount: "", kind: "prepayment" }])}
      >
        Add an extra or part payment
      </button>
      <div aria-live="polite">
        {checked.ok ? <PastPosition paid={checked.paid} position={checked.position} /> : <p className="mt-4 text-alert">{checked.error}</p>}
      </div>
    </fieldset>
  );
}
