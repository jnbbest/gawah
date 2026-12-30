"use client";

import { useState, type ReactNode } from "react";
import { monthsForEmi, planEmi, previewPlan } from "@/lib/loan/engine";
import { readTermsForm } from "@/lib/loan/form";
import { readMoney, showMoney } from "@/lib/loan/money";
import { termsSchema, type Terms } from "@/lib/loan/terms";
import { ActionForm, type FormAction } from "./action-form";
import { MissedExample, PlanSummary, PlanTable } from "./terms-view";

const showEmi = (terms: Terms) => showMoney(planEmi(terms)).replace("₹", "");
const plain = (hundredths: number) => String(hundredths / 100);

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block font-medium">
      {label}
      {children}
      {hint && <span className="mt-1 block text-sm font-normal text-muted">{hint}</span>}
    </label>
  );
}

/** Used to write the first terms, and with `fixed` to change the terms of a running loan. */
export function TermsForm(props: {
  action: FormAction;
  button: string;
  start: Terms;
  /** Changes when someone else saves newer terms, so old edits cannot overwrite them. */
  seen: number | null;
  fixed?: { amount: number; givenOn: string };
}) {
  const { start, fixed } = props;
  const [result, setResult] = useState(() => ({
    terms: termsSchema.safeParse(start).success ? (start as Terms | null) : null,
    problem: "Enter the loan amount to see the repayment plan.",
  }));

  const [months, setMonths] = useState(String(start.instalments));
  const [emi, setEmi] = useState(() => (result.terms ? showEmi(result.terms) : ""));
  const [style, setStyle] = useState(start.style);

  /** Works out the months from a typed EMI. Returns a problem to show, or null. */
  const fillMonths = (form: FormData): string | null => {
    form.set("instalments", "1");
    const read = readTermsForm(form, fixed);
    if (!read.ok) return read.error;
    const parsed = termsSchema.safeParse(read.terms);
    if (!parsed.success) return parsed.error.issues[0]?.message ?? "Check the terms.";
    const wanted = readMoney(String(form.get("emi")));
    if (wanted === null) return "Enter the monthly EMI, for example 10,000.";
    const found = monthsForEmi(parsed.data, wanted);
    if (found === null) {
      return `That EMI is too small to repay the loan within 360 months. It must be at least ${showMoney(planEmi({ ...parsed.data, instalments: 360 }))}.`;
    }
    form.set("instalments", String(found));
    return null;
  };

  const check = (form: FormData, edited: string) => {
    const isEmi = form.get("style") === "emi";
    // The months stay empty until a typed EMI makes sense, so a half-typed one cannot be sent.
    const fromEmi = isEmi && (edited === "emi" || (edited !== "instalments" && !form.get("instalments") && Boolean(form.get("emi"))));
    if (fromEmi) {
      const problem = fillMonths(form);
      setMonths(problem ? "" : String(form.get("instalments")));
      if (problem) return setResult({ terms: null, problem });
    }
    const terms = preview(form);
    if (terms && isEmi && edited !== "emi") setEmi(showEmi(terms));
    if (!terms && edited === "instalments") setEmi("");
  };

  const preview = (form: FormData): Terms | null => {
    const show = (terms: Terms | null, problem = "") => {
      setResult({ terms, problem });
      return terms;
    };
    const read = readTermsForm(form, fixed);
    if (!read.ok) return show(null, read.error);
    if (fixed && read.terms.amount === 0) return show(null, "This forgives everything, so the loan will be closed.");
    const parsed = termsSchema.safeParse(read.terms);
    return parsed.success ? show(parsed.data) : show(null, parsed.error.issues[0]?.message);
  };
  const rows = result.terms ? previewPlan(result.terms) : [];

  return (
    <ActionForm action={props.action} button={props.button} onEdit={check}>
      <input type="hidden" name="seen" value={props.seen ?? ""} />
      {fixed ? (
        <Field label="Forgive part of it (₹)" hint={`Still owed today: ${showMoney(fixed.amount)}. Use 0 to forgive nothing.`}>
          <input className="field" name="forgive" inputMode="decimal" defaultValue="0" required />
        </Field>
      ) : (
        <>
          <Field label="Loan amount (₹)">
            <input className="field" name="amount" inputMode="decimal" defaultValue={start.amount ? plain(start.amount) : ""} placeholder="1,00,000" required />
          </Field>
          <Field label="Date the money is given">
            <input className="field" name="givenOn" type="date" defaultValue={start.givenOn} required />
          </Field>
        </>
      )}
      <Field label="Yearly interest (%)" hint="0 for none.">
        <input className="field" name="yearlyRate" inputMode="decimal" defaultValue={plain(start.yearlyRate)} required />
      </Field>
      <Field label="How it is repaid">
        <select className="field" name="style" value={style} onChange={(e) => setStyle(e.target.value as Terms["style"])}>
          <option value="emi">Equal monthly instalments (EMI)</option>
          <option value="interest_only">Interest each month, full amount at the end</option>
          <option value="one_payment">Everything in one payment at the end</option>
        </select>
      </Field>
      <div>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Number of months">
            <input className="field" name="instalments" inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} required />
          </Field>
          {style === "emi" && (
            <Field label="Monthly EMI (₹)">
              <input
                className="field" name="emi" inputMode="decimal" value={emi}
                onChange={(e) => setEmi(e.target.value)}
                onBlur={() => result.terms && setEmi(showEmi(result.terms))}
              />
            </Field>
          )}
        </div>
        {style === "emi" && (
          <p className="mt-1 text-sm text-muted">Fill in either one and the other is worked out. The EMI is adjusted to fit whole months.</p>
        )}
      </div>
      <Field label="First monthly date" hint={`Within 45 days of ${fixed ? "today" : "giving the money"}. Later dates follow each month.`}>
        <input className="field" name="firstDueOn" type="date" defaultValue={start.firstDueOn} required />
      </Field>

      <details className="rounded-lg border border-line px-4 py-3">
        <summary className="cursor-pointer font-medium">Missed payments, paying early and more</summary>
        <div className="mt-5 space-y-5">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Grace days" hint="Nothing extra is added before this.">
              <input className="field" name="graceDays" inputMode="numeric" defaultValue={start.graceDays} required />
            </Field>
            <Field label="Late fee (₹)" hint="Once per missed instalment.">
              <input className="field" name="lateFee" inputMode="decimal" defaultValue={plain(start.lateFee)} required />
            </Field>
          </div>
          <Field label="Unpaid interest after the grace days" hint="Some Indian states restrict compound interest. See the page on rules and limits.">
            <select className="field" name="compound" defaultValue={start.compound ? "yes" : "no"}>
              <option value="yes">Joins the loan and earns interest (compounding)</option>
              <option value="no">Does not earn interest</option>
            </select>
          </Field>
          <Field label="If part is paid early">
            <select className="field" name="prepayEffect" defaultValue={start.prepayEffect}>
              <option value="shorten">Same instalment, loan ends sooner</option>
              <option value="lower">Same end date, smaller instalments</option>
            </select>
          </Field>
          <Field label="Charge for paying early (%)" hint="0 for none.">
            <input className="field" name="prepayCharge" inputMode="decimal" defaultValue={plain(start.prepayCharge)} required />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Holiday months" hint="Months before instalments start.">
              <input className="field" name="holidayMonths" inputMode="numeric" defaultValue={start.holidayMonths} required />
            </Field>
            <Field label="Holiday interest">
              <select className="field" name="holidayInterest" defaultValue={start.holidayInterest ? "yes" : "no"}>
                <option value="yes">Joins the loan</option>
                <option value="no">None</option>
              </select>
            </Field>
          </div>
          <Field label="Notes" hint="Purpose, security or witnesses. Gawah keeps these but cannot enforce them.">
            <textarea className="field" name="notes" rows={3} maxLength={1000} defaultValue={start.notes} />
          </Field>
        </div>
      </details>

      <section aria-live="polite" aria-label="Repayment plan">
        {result.terms ? (
          <>
            <PlanSummary rows={rows} terms={result.terms} />
            <MissedExample rows={rows} terms={result.terms} />
          </>
        ) : (
          <p className="rounded-lg bg-leaf-soft px-4 py-3">{result.problem}</p>
        )}
      </section>
      {result.terms && (
        <details>
          <summary className="text-link">See every monthly payment</summary>
          <PlanTable rows={rows} />
        </details>
      )}
    </ActionForm>
  );
}
