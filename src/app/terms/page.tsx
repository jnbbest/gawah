import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { TermsForm } from "@/components/terms-form";
import { getDb } from "@/db/client";
import { openLoan } from "@/lib/loan/actions";
import { addMonths, todayInIndia } from "@/lib/loan/dates";
import type { Terms } from "@/lib/loan/terms";
import { requirePerson } from "@/lib/request";
import { proposeTermsAction } from "../actions";

export const metadata: Metadata = { title: "Loan terms" };

export default async function TermsPage() {
  const person = await requirePerson();
  const { book } = await openLoan(await getDb());
  if (book.loan || (!book.proposal && person.role !== "lender")) redirect("/");

  const today = todayInIndia();
  const blank: Terms = {
    amount: 0, givenOn: today, firstDueOn: addMonths(today, 1), instalments: 12, yearlyRate: 0, style: "emi",
    holidayMonths: 0, holidayInterest: true, prepayEffect: "shorten", prepayCharge: 0, graceDays: 30, compound: true, lateFee: 0, notes: "",
  };
  return (
    <>
      <Link className="text-link" href="/">Back</Link>
      <h1 className="mt-4">{book.proposal ? "Suggest changes" : "Write the loan terms"}</h1>
      <p className="mt-2 text-muted">
        The loan starts only when you both accept the same terms. Please read the <Link className="text-link" href="/about">rules and limits</Link> first, especially if you charge interest.
      </p>
      <TermsForm
        key={book.proposal?.seq ?? 0}
        action={proposeTermsAction}
        button={book.proposal ? "Send these terms" : "Save these terms"}
        start={book.proposal?.terms ?? blank}
        seen={book.proposal?.seq ?? null}
        past={{ today, paid: book.proposal?.paid ?? [] }}
      />
    </>
  );
}
