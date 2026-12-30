import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { proposeChangeAction } from "@/app/actions";
import { TermsForm } from "@/components/terms-form";
import { getDb } from "@/db/client";
import { openLoans } from "@/lib/loan/actions";
import { canConvert } from "@/lib/loan/decide";
import { positionOn } from "@/lib/loan/book";
import { addMonths, todayInIndia } from "@/lib/loan/dates";
import { amountCarriedOver } from "@/lib/loan/engine";
import { showMoney } from "@/lib/loan/money";
import type { Terms } from "@/lib/loan/terms";
import { requirePerson } from "@/lib/request";

export const metadata: Metadata = { title: "Turn it into a loan with interest" };

export default async function ConvertPage({ params }: { params: Promise<{ number: string }> }) {
  await requirePerson();
  const number = Number((await params).number);
  const today = todayInIndia();
  const book = (await openLoans(await getDb(), today)).books.find((b) => b.number === number);
  const position = book && positionOn(book, today);
  if (!position || !canConvert(book, today)) redirect(`/loan/${number}`);

  const amount = amountCarriedOver(position);
  const start: Terms = {
    ...position.terms, amount, givenOn: today, firstDueOn: addMonths(today, 1), yearlyRate: 1200, style: "emi", instalments: 12, emi: undefined, holidayMonths: 0,
  };
  return (
    <>
      <Link className="text-link" href={`/loan/${number}`}>Back</Link>
      <h1 className="mt-4">Turn it into a loan with interest</h1>
      <p className="mt-2 text-muted">
        The {showMoney(amount)} still owed{position.fees > 0 ? `, including ${showMoney(position.fees)} in late fees,` : ""} becomes a loan with interest once the other person accepts. No interest is charged for the time before. Please read the <Link className="text-link" href="/about">rules and limits</Link> on charging interest first.
      </p>
      <TermsForm convert action={proposeChangeAction} button="Suggest this loan" loan={number} start={start} seen={null} fixed={{ amount, givenOn: today }} />
    </>
  );
}
