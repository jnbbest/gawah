import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { loanActions } from "@/app/loan-actions";
import { LoanView } from "@/components/loan-view";
import { Downloads, History } from "@/components/record-view";
import { getDb } from "@/db/client";
import { bothPeople } from "@/lib/accounts";
import { needsDownload } from "@/lib/download";
import { findBrokenEntry } from "@/lib/history";
import { openLoans } from "@/lib/loan/actions";
import { liveBooks } from "@/lib/loan/book";
import { todayInIndia } from "@/lib/loan/dates";
import { requirePerson, siteAddress } from "@/lib/request";

export const metadata: Metadata = { title: "Loan" };

export default async function LoanPage({ params }: { params: Promise<{ number: string }> }) {
  const me = await requirePerson();
  const number = Number((await params).number);
  const db = await getDb();
  const today = todayInIndia();
  const { entries, books } = await openLoans(db, today);
  const live = liveBooks(books);
  const book = live.find((b) => b.number === number);
  // A single loan is shown on the front page.
  if (!book || live.length === 1) redirect("/");
  const people = await bothPeople(db);

  return (
    <>
      <Link className="text-link mb-6 inline-block" href="/">All loans</Link>
      <LoanView me={me} other={me.role === "lender" ? people.borrower : people.lender} book={book} books={live} today={today} site={await siteAddress()} actions={loanActions} />
      <Downloads ask={await needsDownload(db, me, entries)} />
      <History broken={findBrokenEntry(entries)} entries={entries} books={books} only={number} />
    </>
  );
}
