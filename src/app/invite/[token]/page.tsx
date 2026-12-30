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
import { openBook } from "@/lib/loan/book";
import { todayInIndia } from "@/lib/loan/dates";
import { previewPlan } from "@/lib/loan/engine";
import { currentPerson } from "@/lib/request";

export const metadata: Metadata = { title: "You're invited" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const db = await getDb();
  const link = await peekLink(db, "invite", token);
  const proposal = link && openBook(await readHistory(db)).proposal;

  if (!link || !proposal) {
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

  const rows = previewPlan(proposal.terms);
  return (
    <>
      <h1>{link.madeBy} wants to agree a loan with you</h1>
      <p className="mt-2 text-muted">Gawah keeps one record you can both see. These are the suggested terms.</p>
      <PlanSummary rows={rows} terms={proposal.terms} />
      <TermsList terms={proposal.terms} />
      <MissedExample rows={rows} terms={proposal.terms} />
      <PastSummary terms={proposal.terms} paid={proposal.paid} today={todayInIndia()} />
      <section className="mt-10">
        <h2>Join as the borrower</h2>
        <p className="mt-1 text-muted">Joining does not accept the loan. You can accept or suggest changes next.</p>
        <ActionForm action={joinAction.bind(null, token)} button="Join and continue" busy="Joining…">
          <NameField />
          <NewPasswordField label="Choose a password" />
        </ActionForm>
      </section>
    </>
  );
}
