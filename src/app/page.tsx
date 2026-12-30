import Link from "next/link";
import type { ReactNode } from "react";
import { ActionForm } from "@/components/action-form";
import { LinkMaker } from "@/components/link-maker";
import { MarkPayment, OpenPayments, PaymentList } from "@/components/payments";
import { DueBreakdown, PastSummary } from "@/components/past-view";
import { MissedExample, PlanSummary, PlanTable, TermsList } from "@/components/terms-view";
import { getDb } from "@/db/client";
import { bothPeople, type Person } from "@/lib/accounts";
import { describe, showTime } from "@/lib/describe";
import { needsDownload } from "@/lib/download";
import { findBrokenEntry, type HistoryEntry } from "@/lib/history";
import { hasWaitingReset } from "@/lib/links";
import { openLoan } from "@/lib/loan/actions";
import { costOfWaiting, positionOn, type Book, type ChangeProposal } from "@/lib/loan/book";
import { showDay, todayInIndia } from "@/lib/loan/dates";
import { previewPlan, unpaidOn, type Snapshot } from "@/lib/loan/engine";
import { showMoney } from "@/lib/loan/money";
import { requirePerson, siteAddress } from "@/lib/request";
import { acceptTermsAction, answerChangeAction, cancelResetAction, inviteLinkAction, resetLinkAction, signOutAction } from "./actions";

export default async function HomePage() {
  const me = await requirePerson();
  const db = await getDb();
  const today = todayInIndia();
  const [{ entries, book }, people] = [await openLoan(db, today), await bothPeople(db)];
  const other = me.role === "lender" ? people.borrower : people.lender;
  const position = positionOn(book, today);

  return (
    <>
      {other && (await hasWaitingReset(db, me)) && (
        <div className="notice mb-8">
          <p><strong>{other.name} made a password reset link for your account.</strong> If you did not ask for it, cancel it.</p>
          <ActionForm action={cancelResetAction} button="Cancel the link" look="link" className="mt-1" />
        </div>
      )}
      {position ? (
        <RunningLoan me={me} other={other!} book={book} position={position} today={today} site={await siteAddress()} />
      ) : (
        <Agreement today={today} me={me} other={other} book={book} />
      )}
      <Downloads ask={await needsDownload(db, me, entries)} />
      <History entries={entries} />
      <section className="mt-12">
        <h2>Account</h2>
        <p className="mt-1 text-muted">Signed in as {me.name}, the {me.role}.</p>
        {other && (
          <details className="mt-3">
            <summary className="text-link">{other.name} forgot their password</summary>
            <LinkMaker
              action={resetLinkAction}
              button="Make a reset link"
              message="Here is your private link to set a new Gawah password. It works once, for 24 hours:"
              note={`Send it only to ${other.name}. It works once, for 24 hours, and both of you will see it in the history.`}
            />
          </details>
        )}
        <form action={signOutAction} className="mt-3"><button className="text-link">Sign out</button></form>
      </section>
    </>
  );
}

/** Everything before the loan starts. */
function Agreement({ me, other, book, today }: { me: Person; other?: Person; book: Book; today: string }) {
  const { proposal } = book;
  if (!proposal) {
    return (
      <>
        <h1>Hello, {me.name}</h1>
        <p className="mt-2 text-muted">Start by writing the loan terms. You can then invite the borrower to read and accept them.</p>
        <Link className="button mt-6" href="/terms">Write the loan terms</Link>
      </>
    );
  }
  const mine = proposal.byId === me.id;
  const rows = previewPlan(proposal.terms);
  return (
    <>
      <h1>{mine ? (other ? `Waiting for ${other.name}` : "Invite the borrower") : `${proposal.byName} suggested these terms`}</h1>
      <p className="mt-2 text-muted">
        {mine
          ? other ? "They can accept these terms or suggest changes. The loan has not started." : "Make a private link and send it to the borrower. They will read these terms and choose their own password."
          : "Read them carefully. The loan starts when you accept."}
      </p>
      {mine && !other && (
        <LinkMaker
          action={inviteLinkAction}
          button="Make an invite link"
          message="I've written down the terms of our loan in Gawah. Please read them and join with this private link. It works once, for 7 days:"
          note="Send it only to the borrower. It works once and expires after 7 days. Making another link replaces this one."
        />
      )}
      <PlanSummary rows={rows} terms={proposal.terms} />
      <TermsList terms={proposal.terms} before={proposal.before?.terms} />
      <MissedExample rows={rows} terms={proposal.terms} />
      <PastSummary terms={proposal.terms} paid={proposal.paid} today={today} before={proposal.before?.paid} />
      <details className="mt-3">
        <summary className="text-link">See every monthly payment</summary>
        <PlanTable rows={rows} />
      </details>
      {!mine && (
        <ActionForm action={acceptTermsAction} button="Accept and start the loan">
          <input type="hidden" name="proposal" value={proposal.seq} />
          <label className="flex gap-3">
            <input type="checkbox" required className="mt-1 size-4 shrink-0 accent-leaf" />
            <span>I agree to these terms, and I have read the <Link className="text-link" href="/about">rules and limits</Link>.</span>
          </label>
        </ActionForm>
      )}
      <Link className="button-second mt-4" href="/terms">{mine ? "Edit the terms" : "Suggest changes"}</Link>
    </>
  );
}

function RunningLoan(props: { me: Person; other: Person; book: Book; position: Snapshot; today: string; site: string }) {
  const { me, other, book, position, today, site } = props;
  const open = book.payments.filter((p) => p.status === "waiting" || p.cancelAskedBy);
  const next = position.upcoming.find((r) => r.total > 0);
  const nextAmount = next ? Math.max(0, next.total - position.credit) : 0;
  const notGiven = position.terms.givenOn > today;
  const owe = me.role === "borrower" ? "You owe" : `${other.name} owes`;

  return (
    <>
      <h1>{position.closed ? "This loan is fully paid" : notGiven ? `The loan starts on ${showDay(position.terms.givenOn)}` : `${owe} ${showMoney(position.balance + position.fees)}`}</h1>
      <p className="mt-2 text-muted">
        {position.closed
          ? "Nothing more is owed. Download the full history and keep it."
          : notGiven ? `You both agreed. ${showMoney(position.balance)} is to be given that day, and nothing is owed before then.`
          : `${showMoney(position.balance)} of the loan${position.fees ? ` and ${showMoney(position.fees)} in late fees` : ""}, counting confirmed payments only.${position.monthInProgress > 0 ? " This month's interest is added on its due date." : ""}`}
        {position.credit > 0 && (position.closed
          ? ` ${showMoney(position.credit)} was paid beyond what was owed and should go back to the borrower.`
          : ` ${showMoney(position.credit)} is already paid towards the next instalment.`)}
      </p>

      {!position.closed && (
        <dl className="mt-6 grid grid-cols-2 gap-4 border-y border-line py-4">
          <div>
            <dt className="text-sm text-muted">Due now</dt>
            <dd className={`text-xl font-semibold ${position.dueNow ? "text-alert" : ""}`}>{showMoney(position.dueNow)}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted">{next ? `Next, on ${showDay(next.dueOn)}` : "Next"}</dt>
            <dd className="text-xl font-semibold">{next ? showMoney(nextAmount) : "–"}</dd>
            {next && position.dueNow > 0 && <dd className="text-sm text-muted">if what is due now is paid first</dd>}
          </div>
        </dl>
      )}

      <LateNotice book={book} position={position} today={today} waiting={open.some((p) => p.status === "waiting")} />
      {book.changeProposal && <ChangeRequest change={book.changeProposal} me={me} other={other} leftOut={position.monthInProgress} now={position.terms} />}
      {open.length > 0 && (
        <Section title={open.length === 1 ? "1 payment needs an answer" : `${open.length} payments need an answer`}>
          <OpenPayments payments={open} all={book.payments} prepayCharge={position.terms.prepayCharge} me={me.id} other={other.name} />
        </Section>
      )}

      {!position.closed && !notGiven && !book.changeProposal && (
        <Section title="Mark a payment">
          <MarkPayment today={today} suggested={position.dueNow || nextAmount} toClose={position.toClose} closingCharge={position.closingCharge} prepayCharge={position.terms.prepayCharge} lender={me.role === "lender"} />
        </Section>
      )}
      {!position.closed && (
        <a className="button-second mt-4" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(reminder(me, other, book, position, site))}`}>
          {me.role === "lender" ? "Remind on WhatsApp" : "Message on WhatsApp"}
        </a>
      )}

      <Section title="Payments">
        <PaymentList payments={book.payments} lastChange={book.changes.at(-1)?.seq ?? 0} />
      </Section>
      {position.upcoming.length > 0 && (
        <Section title="Still to come">
          <PlanTable rows={position.upcoming} />
        </Section>
      )}
      <Section title="Agreed terms">
        <details className="mt-1">
          <summary className="text-link">{book.changes.length ? "See the current terms" : "See the terms"}</summary>
          <TermsList terms={position.terms} />
        </details>
        {book.loan && [book.loan.terms, ...book.changes.map((c) => c.terms)].slice(0, -1).map((terms, index) => (
          <details key={index} className="mt-1">
            <summary className="text-link">{index === 0 ? "See the first terms" : `See the terms from change ${index}`}</summary>
            <TermsList terms={terms} />
          </details>
        ))}
        {!position.closed && !book.changeProposal && <Link className="text-link" href="/change">Suggest a change of terms</Link>}
      </Section>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="mt-10"><h2>{title}</h2>{children}</section>;
}

function LateNotice({ book, position, today, waiting }: { book: Book; position: Snapshot; today: string; waiting: boolean }) {
  const { terms } = position;
  const inGrace = position.dues.filter((d) => !d.isLate && !d.settledOn && unpaidOn(d) > 0 && d.dueOn < today);
  if (position.late === 0 && inGrace.length === 0) return null;
  return (
    <div className="notice mt-6 space-y-2">
      {position.late > 0 && (
        <p><strong>{showMoney(position.late)} is late.</strong> {terms.yearlyRate > 0 ? "Interest is added to it every month until it is paid." : "Please agree how to catch up."}</p>
      )}
      <DueBreakdown position={position} />
      {inGrace.map((due) => {
        const unpaid = unpaidOn(due);
        const { pay, by, extra } = costOfWaiting(book, position, due);
        return (
          <p key={due.dueOn}>
            <strong>{showMoney(unpaid)} was due on {showDay(due.dueOn)}.</strong> Pay {pay > unpaid ? `${showMoney(pay)}, which includes older money due,` : "it"} by {showDay(by)}
            {extra > 0 ? ` to avoid ${showMoney(extra)} extra` : ""}.
          </p>
        );
      })}
      {waiting && <p>A payment is waiting for an answer. If it is confirmed, these amounts are worked out again from the date it was paid.</p>}
    </div>
  );
}

function ChangeRequest({ change, me, other, leftOut, now }: { change: ChangeProposal; me: Person; other: Person; leftOut: number; now: Snapshot["terms"] }) {
  const mine = change.byId === me.id;
  const rows = change.terms.amount > 0 ? previewPlan(change.terms) : [];
  const answer = (value: string, button: string, look: "main" | "second") => (
    <ActionForm action={answerChangeAction} button={button} look={look} className="mt-3 space-y-3">
      <input type="hidden" name="proposal" value={change.seq} />
      <input type="hidden" name="answer" value={value} />
    </ActionForm>
  );
  return (
    <Section title={mine ? "You suggested new terms" : `${other.name} suggested new terms`}>
      <p className="mt-2">
        {showMoney(change.carriedOver)} is still owed{change.forgive ? `, and ${showMoney(change.forgive)} of it would be forgiven` : ""}.{" "}
        {change.terms.amount > 0 ? `The new terms cover ${showMoney(change.terms.amount)}.` : "The loan would be closed."}
      </p>
      {leftOut > 0 && <p className="mt-2">If accepted today, {showMoney(leftOut)} of interest for the unfinished month is left out.</p>}
      {rows.length > 0 && <><PlanSummary rows={rows} terms={change.terms} /><TermsList terms={change.terms} before={now} /></>}
      {mine ? <>{answer("withdraw", "Withdraw the suggestion", "second")}</> : <>{answer("accept", "Accept the new terms", "main")}{answer("decline", "Decline", "second")}</>}
    </Section>
  );
}

function Downloads({ ask }: { ask: boolean }) {
  return (
    <section className={ask ? "mt-10 rounded-lg bg-leaf-soft px-4 py-4" : "mt-10"}>
      <h2>{ask ? "Save your copy" : "Your copy"}</h2>
      <p className="mt-1 text-muted">
        {ask ? "You both agreed something new since your last download. " : ""}Keep the full history somewhere safe. It shows what you both agreed if this site is ever lost or changed.
      </p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <a className="button-second" href="/download/pdf">Download PDF</a>
        <a className="button-second" href="/download/json">Download data</a>
      </div>
    </section>
  );
}

function History({ entries }: { entries: HistoryEntry[] }) {
  const broken = findBrokenEntry(entries);
  const newest = entries.toReversed();
  const row = (entry: HistoryEntry) => (
    <li key={entry.seq} className="py-3">
      <p className="break-words"><span className="font-medium">{entry.actorName}</span> {describe(entry)}</p>
      <p className="text-sm text-muted">{entry.seq}. {showTime(entry.at)}</p>
    </li>
  );
  return (
    <section className="mt-10">
      <h2>History</h2>
      <p className={broken === null ? "mt-1 text-sm text-muted" : "notice mt-2"}>
        {broken === null
          ? "Nothing here can be edited or deleted in Gawah. Every entry matches the one before it."
          : `Entry ${broken} does not match. The records may have been changed outside Gawah. Compare them with your last download.`}
      </p>
      <ol className="mt-3 divide-y divide-line border-y border-line">{newest.slice(0, 8).map(row)}</ol>
      {newest.length > 8 && (
        <details className="mt-2">
          <summary className="text-link">Show {newest.length - 8} older entries</summary>
          <ol className="divide-y divide-line border-b border-line">{newest.slice(8).map(row)}</ol>
        </details>
      )}
    </section>
  );
}

function reminder(me: Person, other: Person, book: Book, position: Snapshot, site: string): string {
  const mineWaiting = book.payments.findLast((p) => p.status === "waiting" && p.byId === me.id);
  if (mineWaiting) return `Hi ${other.name}, I marked a payment of ${showMoney(mineWaiting.amount)} for ${showDay(mineWaiting.paidOn)} in Gawah. Could you please confirm it? ${site}`;
  const next = position.upcoming.find((r) => r.total > 0);
  const what = position.terms.givenOn > todayInIndia()
    ? `${showMoney(position.balance)} is to be given on ${showDay(position.terms.givenOn)}`
    : position.dueNow > 0
    ? `${showMoney(position.dueNow)} is due on our loan`
    : next ? `the next payment of ${showMoney(Math.max(0, next.total - position.credit))} is due on ${showDay(next.dueOn)}` : "here is our loan record";
  return me.role === "lender"
    ? `Hi ${other.name}, a gentle reminder that ${what}. You can see everything here: ${site}`
    : `Hi ${other.name}, about our loan: ${what}. You can see everything here: ${site}`;
}
