"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { FormState } from "@/app/actions";
import type { Role } from "@/lib/accounts";
import { DEMO_PEOPLE, newDemo, play, readDemo, type Demo as Saved } from "@/lib/demo";
import { openBooks } from "@/lib/loan/book";
import { todayInIndia } from "@/lib/loan/dates";
import { decideAnswer, decideMark, type Decide } from "@/lib/loan/decide";
import { readAnswer, readPayment } from "@/lib/loan/payment-form";
import { LoanView, type LoanActions } from "./loan-view";
import { History } from "./record-view";

const KEY = "gawah-demo";
const LEFT_OUT = { error: "This is not part of the demo." };

/** Some browsers refuse to store anything. The demo then still works until the page is closed. */
function load(): string | null {
  try { return localStorage.getItem(KEY); } catch { return null; }
}
function save(demo: Saved) {
  try { localStorage.setItem(KEY, JSON.stringify(demo)); } catch { /* Nothing to do. */ }
}

export function Demo() {
  const [demo, setDemo] = useState<Saved | null>(null);
  const [role, setRole] = useState<Role>("borrower");
  const [said, setSaid] = useState("");
  const today = todayInIndia();

  // The page itself is the same for everyone. Dates and saved steps are only known in the browser.
  useEffect(() => setDemo(readDemo(load(), todayInIndia())), []);

  const me = DEMO_PEOPLE[role];
  const other = DEMO_PEOPLE[role === "lender" ? "borrower" : "lender"];

  const keep = (next: Saved) => {
    save(next);
    setDemo(next);
  };
  const run = (decide: Decide, message: string): FormState => {
    if (!demo) return null;
    const { outcome, entries } = play(demo.entries, me, todayInIndia(), decide);
    if (!outcome.ok) return { error: outcome.error, ask: outcome.ask };
    keep({ ...demo, entries });
    setSaid(message);
    return null;
  };
  const actions: LoanActions = {
    mark: async (_, form) => {
      const read = readPayment(form);
      return read.ok ? run(decideMark(read.payment, read.sure), `Marked. Now switch to ${other.name} to confirm it.`) : { error: read.error };
    },
    answer: async (_, form) => {
      const read = readAnswer(form);
      if (!read.ok) return { error: read.error };
      const asked = read.answer === "ask_cancel" ? `Asked. Now switch to ${other.name} to answer.` : read.answer === "confirm" ? "Confirmed. The balance has changed for both of you." : "Done. It is in the history.";
      return run(decideAnswer(read.seq, read.answer, read.reason), asked);
    },
    acceptTerms: async () => LEFT_OUT,
    dropTerms: async () => LEFT_OUT,
    answerChange: async () => LEFT_OUT,
    invite: async () => LEFT_OUT,
  };
  const books = demo ? openBooks(demo.entries) : [];

  return (
    <>
      <section aria-label="Demo" className="sticky top-0 z-10 -mx-5 mb-8 border-y border-leaf bg-leaf-soft px-5 py-3">
        <div className="flex items-center justify-between gap-3">
          <p><strong>Demo.</strong> A made-up loan.</p>
          <button type="button" className="text-link" onClick={() => { keep(newDemo(todayInIndia())); setSaid("The demo starts again."); }}>Reset demo</button>
        </div>
        <div role="group" aria-label="See it as" className="mt-1 grid grid-cols-2 gap-2">
          {(["lender", "borrower"] as const).map((r) => (
            <button
              key={r} type="button" aria-pressed={role === r} onClick={() => { setRole(r); setSaid(""); }}
              className={`cursor-pointer rounded-lg border border-leaf px-3 py-2 font-medium ${role === r ? "bg-leaf text-white" : "bg-white text-leaf"}`}
            >
              {DEMO_PEOPLE[r].name}, {r}
            </button>
          ))}
        </div>
        <p role="status" className="mt-2 text-sm empty:hidden">{said}</p>
      </section>

      {demo && books[0] ? (
        // A new key after each step gives the forms fresh suggestions, as a reloaded page would.
        <div key={`${role}-${demo.entries.length}-${demo.entries.at(-1)?.at.getTime()}`}>
          <LoanView me={me} other={other} book={books[0]} books={books} today={today} actions={actions} />
          <History entries={demo.entries} books={books} note="In a real copy, nothing here can be edited or deleted, and every entry is linked to the one before it." />
        </div>
      ) : <p className="text-muted">Opening the demo…</p>}

      <section className="mt-12 rounded-lg bg-leaf-soft px-4 py-4">
        <h2>Ready for a real loan?</h2>
        <p className="mt-1 text-muted">This demo stays in your browser and is never sent anywhere. A real loan can also have several loans side by side, terms you change together, reminders and downloads.</p>
        <Link className="button-second mt-3 bg-white" href="/welcome">How to get your own copy</Link>
      </section>
    </>
  );
}
