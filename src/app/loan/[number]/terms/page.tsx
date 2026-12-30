import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { TermsForm } from "@/components/terms-form";
import { getDb } from "@/db/client";
import { openLoans } from "@/lib/loan/actions";
import { liveBooks } from "@/lib/loan/book";
import { addMonths, todayInIndia } from "@/lib/loan/dates";
import type { Terms } from "@/lib/loan/terms";
import { requirePerson } from "@/lib/request";
import { proposeTermsAction } from "@/app/actions";

export const metadata: Metadata = { title: "Loan terms" };

/** Writes or edits the terms of a loan that has not started. The number after the last loan writes a new one. */
export default async function TermsPage({ params }: { params: Promise<{ number: string }> }) {
  const person = await requirePerson();
  const number = Number((await params).number);
  const { books } = await openLoans(await getDb());
  const book = books.find((b) => b.number === number);
  const isNew = number === books.length + 1 && person.role === "lender";
  if (!isNew && !book?.proposal) redirect("/");
  const proposal = book?.proposal;
  const back = proposal ? `/loan/${number}` : "/";

  const today = todayInIndia();
  const blank: Terms = {
    amount: 0, givenOn: today, firstDueOn: addMonths(today, 1), instalments: 12, yearlyRate: 0, style: "emi",
    holidayMonths: 0, holidayInterest: true, prepayEffect: "shorten", prepayCharge: 0, graceDays: 30, compound: true, lateFee: 0, notes: "",
  };
  return (
    <>
      <Link className="text-link" href={back}>Back</Link>
      <h1 className="mt-4">{proposal ? "Suggest changes" : liveBooks(books).length > 0 ? "Write another loan" : "Write the loan terms"}</h1>
      <p className="mt-2 text-muted">
        The loan starts only when you both accept the same terms. Please read the <Link className="text-link" href="/about">rules and limits</Link> first, especially if you charge interest.
      </p>
      <TermsForm
        key={proposal?.seq ?? 0}
        loan={number}
        name={book && book.name !== `Loan ${number}` ? book.name : ""}
        action={proposeTermsAction}
        button={proposal ? "Send these terms" : "Save these terms"}
        start={proposal?.terms ?? blank}
        seen={proposal?.seq ?? null}
        past={{ today, paid: proposal?.paid ?? [] }}
      />
    </>
  );
}
