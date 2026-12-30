import type { Metadata } from "next";
import Link from "next/link";
import { joinAction } from "@/app/actions";
import { NameField, NewPasswordField } from "@/components/account-fields";
import { ActionForm } from "@/components/action-form";
import { PastSummary } from "@/components/past-view";
import { MissedExample, PlanSummary, TermsList } from "@/components/terms-view";
import { getDb } from "@/db/client";
import { readHistory } from "@/lib/history";
import { peekLink } from "@/lib/links";
import { openBooks } from "@/lib/loan/book";
import { todayInIndia } from "@/lib/loan/dates";
import { previewPlan } from "@/lib/loan/engine";
import { currentPerson } from "@/lib/request";

export const metadata: Metadata = { title: "You're invited" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const db = await getDb();
  const link = await peekLink(db, "invite", token);
  const suggested = link ? openBooks(await readHistory(db)).flatMap(({ name, number, proposal }) => (proposal ? [{ name, number, proposal }] : [])) : [];

  if (!link || suggested.length === 0) {
    return (
      <>
        <h1>This link no longer works</h1>
        <p className="mt-2 text-muted">It has expired, been replaced or already been used. Ask the lender for a new one. If you have already joined, <Link className="text-link" href="/sign-in">sign in</Link>.</p>
      </>
    );
  }
  if (await currentPerson()) {
    return (
      <>
        <h1>This link is for the borrower</h1>
        <p className="mt-2 text-muted">You are already signed in as the lender. Send the link to the borrower instead of opening it yourself.</p>
        <Link className="button mt-8" href="/">Back to the loan</Link>
      </>
    );
  }

  return (
    <>
      <h1>{link.madeBy} wants to agree {suggested.length === 1 ? "a loan" : `${suggested.length} loans`} with you</h1>
      <p className="mt-2 text-muted">Gawah keeps one record you can both see. These are the suggested terms.</p>
      {suggested.map(({ name, number, proposal: { terms, paid } }) => {
        const rows = previewPlan(terms);
        return (
          <section key={number} className={suggested.length > 1 ? "mt-8" : ""}>
            {suggested.length > 1 && <h2 className="break-words">{name}</h2>}
            <PlanSummary rows={rows} terms={terms} />
            <TermsList terms={terms} />
            <MissedExample rows={rows} terms={terms} />
            <PastSummary terms={terms} paid={paid} today={todayInIndia()} />
          </section>
        );
      })}
      <section className="mt-10">
        <h2>Join as the borrower</h2>
        <p className="mt-1 text-muted">Joining does not accept anything. You can accept or suggest changes next.</p>
        <ActionForm action={joinAction.bind(null, token)} button="Join and continue" busy="Joining…">
          <NameField />
          <NewPasswordField label="Choose a password" />
        </ActionForm>
      </section>
    </>
  );
}
