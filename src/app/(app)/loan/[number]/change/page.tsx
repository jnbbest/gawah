import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { TermsForm } from "@/components/terms-form";
import { getDb } from "@/db/client";
import { openLoans } from "@/lib/loan/actions";
import { startsOn } from "@/lib/loan/decide";
import { positionOn } from "@/lib/loan/book";
import { addMonths, todayInIndia } from "@/lib/loan/dates";
import { amountCarriedOver, monthsForEmi } from "@/lib/loan/engine";
import { showMoney } from "@/lib/loan/money";
import type { Terms } from "@/lib/loan/terms";
import { requirePerson } from "@/lib/request";
import { proposeChangeAction } from "@/app/actions";

export const metadata: Metadata = { title: "Change the terms" };

export default async function ChangePage({ params }: { params: Promise<{ number: string }> }) {
  await requirePerson();
  const number = Number((await params).number);
  const today = todayInIndia();
  const book = (await openLoans(await getDb(), today)).books.find((b) => b.number === number);
  const position = book && positionOn(book, today);
  if (!position || position.closed || book.changeProposal) redirect(`/loan/${number}`);

  const amount = amountCarriedOver(position);
  const givenOn = startsOn(today, position.terms);
  const left = Math.max(1, position.upcoming.length - position.holidayLeft);
  const start: Terms = {
    ...position.terms, amount, givenOn, firstDueOn: position.upcoming[0]?.dueOn ?? addMonths(today, 1), instalments: left, holidayMonths: position.holidayLeft, emi: undefined,
  };
  // Keep an EMI they chose themselves, with the months it now takes.
  const { emi, prepayEffect } = position.terms;
  const months = emi && prepayEffect === "shorten" ? monthsForEmi(start, emi) : null;
  if (months && months > 1) Object.assign(start, { emi, instalments: months });
  return (
    <>
      <Link className="text-link" href={`/loan/${number}`}>Back</Link>
      <h1 className="mt-4">Change the terms</h1>
      <p className="mt-2 text-muted">
        Use this to extend, pause, lower or forgive the loan. Everything unpaid moves to the new terms once the other person accepts. {position.monthInProgress > 0 ? `${showMoney(position.monthInProgress)} of interest for the unfinished month is left out, so choose the first date with that in mind.` : ""}
      </p>
      <TermsForm
        action={proposeChangeAction}
        button="Suggest these terms"
        loan={number}
        start={start}
        seen={null}
        fixed={{ amount, givenOn }}
      />
    </>
  );
}
