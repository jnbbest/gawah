"use client";

import { useState } from "react";
import { showDay, type Day } from "@/lib/loan/dates";
import { previewPlan } from "@/lib/loan/engine";
import { readMoney, showMoney } from "@/lib/loan/money";
import { checkPast, type PastPayment } from "@/lib/loan/past";
import type { Terms } from "@/lib/loan/terms";
import { PastPosition } from "./past-view";

/** Null means "as planned", so the date and amount follow the terms until someone edits them. */
type Edit = { paidOn: string | null; amount: string | null };
type Other = { id: number; paidOn: string; amount: string; kind: PastPayment["kind"] };

const plain = (paise: number) => showMoney(paise).replace("₹", "");
const AS_PLANNED: Edit = { paidOn: null, amount: null };

/** For a loan that began earlier: which instalments were paid, when, and any other payments. */
export function PastPayments({ terms, today, start }: { terms: Terms | null; today: Day; start: PastPayment[] }) {
  const [paidMonths, setPaidMonths] = useState<Record<number, Edit>>(() =>
    Object.fromEntries(start.filter((p) => p.month !== null).map((p) => [p.month, { paidOn: p.paidOn, amount: plain(p.amount) }])),
  );
  const [others, setOthers] = useState<Other[]>(() =>
    start.filter((p) => p.month === null).map((p, id) => ({ id, paidOn: p.paidOn, amount: plain(p.amount), kind: p.kind })),
  );
  if (!terms || terms.givenOn >= today) return null;

  const due = previewPlan(terms).filter((row) => row.total > 0 && row.dueOn <= today);
  const paid: PastPayment[] = [
    ...due.flatMap((row, i) => {
      const edit = paidMonths[i + 1];
      if (!edit) return [];
      const amount = edit.amount === null ? row.total : (readMoney(edit.amount) ?? 0);
      return [{ month: i + 1, paidOn: edit.paidOn ?? row.dueOn, amount, kind: "instalment" as const }];
    }),
    ...others.map((o) => ({ month: null, paidOn: o.paidOn, amount: readMoney(o.amount) ?? 0, kind: o.kind })),
  ];
  const checked = checkPast(terms, paid, today);
  const ticked = due.filter((_, i) => paidMonths[i + 1]).length;

  const setMonth = (month: number, edit: Edit | null) => {
    const { [month]: _, ...rest } = paidMonths;
    setPaidMonths(edit ? { ...rest, [month]: edit } : rest);
  };
  const payFirst = (text: string) => {
    const wanted = Math.min(due.length, Number(text.replace(/\D/g, "")));
    setPaidMonths(Object.fromEntries(Array.from({ length: wanted }, (_, i) => [i + 1, paidMonths[i + 1] ?? AS_PLANNED])));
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
            <input className="field" inputMode="numeric" value={ticked} onChange={(e) => payFirst(e.target.value)} onFocus={(e) => e.target.select()} />
            <span className="mt-1 block text-sm font-normal text-muted">Out of {due.length}. This ticks the oldest ones. Correct any date or amount below.</span>
          </label>
          <ul className="mt-4 max-h-96 divide-y divide-line overflow-y-auto border-y border-line">
            {due.map((row, i) => {
              const month = i + 1;
              const edit = paidMonths[month];
              return (
                <li key={month} className="px-1 py-3">
                  <label className="flex items-center gap-3">
                    <input type="checkbox" className="size-4 shrink-0 accent-leaf" checked={Boolean(edit)} onChange={(e) => setMonth(month, e.target.checked ? AS_PLANNED : null)} />
                    <span className="flex-1">{showDay(row.dueOn)}</span>
                    <span className={edit ? "" : "text-muted"}>{edit ? "Paid" : `${showMoney(row.total)} not paid`}</span>
                  </label>
                  {edit && (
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
        </>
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
