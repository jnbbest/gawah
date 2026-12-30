import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { LinkMaker } from "@/components/link-maker";
import { LoanList } from "@/components/loan-list";
import { loanActions } from "@/app/loan-actions";
import { LoanView } from "@/components/loan-view";
import { Downloads, History } from "@/components/record-view";
import { getDb } from "@/db/client";
import { bothPeople } from "@/lib/accounts";
import { needsDownload } from "@/lib/download";
import { findBrokenEntry } from "@/lib/history";
import { hasWaitingReset } from "@/lib/links";
import { openLoans } from "@/lib/loan/actions";
import { liveBooks } from "@/lib/loan/book";
import { todayInIndia } from "@/lib/loan/dates";
import { requirePerson, siteAddress } from "@/lib/request";
import { cancelResetAction, resetLinkAction, signOutAction } from "@/app/actions";

export default async function HomePage() {
  const me = await requirePerson();
  const db = await getDb();
  const today = todayInIndia();
  const [{ entries, books }, people] = [await openLoans(db, today), await bothPeople(db)];
  const other = me.role === "lender" ? people.borrower : people.lender;
  const live = liveBooks(books);
  const [only] = live;
  // Loans are numbered in order, so this page writes the next one.
  const writeNew = `/loan/${books.length + 1}/terms`;

  return (
    <>
      {other && (await hasWaitingReset(db, me)) && (
        <div className="notice mb-8">
          <p><strong>{other.name} made a password reset link for your account.</strong> If you did not ask for it, cancel it.</p>
          <ActionForm action={cancelResetAction} button="Cancel the link" look="link" className="mt-1" />
        </div>
      )}
      {!only ? (
        <>
          <h1>Hello, {me.name}</h1>
          {me.role === "lender" ? (
            <>
              <p className="mt-2 text-muted">Start by writing the loan terms. {other ? `${other.name} can then read and accept them.` : "You can then invite the borrower to read and accept them."}</p>
              <Link className="button mt-6" href={writeNew}>Write the loan terms</Link>
            </>
          ) : <p className="mt-2 text-muted">There is no loan yet. {other?.name} writes the first terms, and you will see them here.</p>}
        </>
      ) : live.length === 1 ? (
        <LoanView me={me} other={other} book={only} books={live} today={today} site={await siteAddress()} actions={loanActions} />
      ) : <LoanList me={me} other={other} books={live} today={today} />}
      {only && me.role === "lender" && (
        <section className="mt-10">
          <h2>Another loan</h2>
          <p className="mt-1 text-muted">Each loan has its own amount, dates, terms and payments.</p>
          <Link className="button-second mt-3" href={writeNew}>Add another loan</Link>
        </section>
      )}
      <Downloads ask={await needsDownload(db, me, entries)} />
      <History broken={findBrokenEntry(entries)} entries={entries} books={books} />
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
