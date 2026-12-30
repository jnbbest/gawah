import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Rules and limits" };

export default function AboutPage() {
  return (
    <>
      <Link className="text-link" href="/">Back</Link>
      <h1 className="mt-4">Rules and limits</h1>
      <p className="mt-2 text-muted">General information for loans in India, last checked on 30 December 2026. It is not legal or tax advice. Rules differ by state and change, so ask a lawyer or accountant about a large loan.</p>

      <section className="mt-8 space-y-3">
        <h2>What Gawah does not do</h2>
        <p>It never holds or moves money, and it cannot make anyone pay. It is not a promissory note, a stamped agreement or a bank.</p>
        <p>Whoever hosts this copy controls its database. The linked history shows if entries were changed carelessly, but someone with full control could rebuild all of it. That is why you should both keep your own downloads.</p>
      </section>

      <section className="mt-8 space-y-3">
        <h2>Lending with interest</h2>
        <p>Many states regulate people who lend money as a business, and may require a licence. An occasional loan to a friend or relative usually falls outside those laws, but it depends on the facts. Lending repeatedly, or to many people, is riskier.</p>
        <p>Without a licence where one is needed, a lender may be unable to recover the money in court.</p>
        <p>Some states limit the interest rate. Maharashtra bans compound interest for money-lenders. A court can also reopen a deal it finds excessive and unfair. If you are unsure, choose a low rate or none, and turn compounding off in the terms.</p>
      </section>

      <section className="mt-8 space-y-3">
        <h2>Cash and tax</h2>
        <p>Do not give or repay ₹20,000 or more in cash. Income tax law requires a bank transfer, UPI or an account-payee cheque, and unpaid earlier loans between you count towards the limit. The penalty can be as large as the loan. We found no exception for relatives.</p>
        <p>Interest the lender receives is normally taxable income.</p>
      </section>

      <section className="mt-8 space-y-3">
        <h2>If it goes wrong</h2>
        <p>The time limit for going to court is usually three years, and when it starts depends on the agreement. A signed written acknowledgement, or a part payment recorded in the borrower’s signed writing, can restart it, but only before it runs out. Do not assume that a tap in this app is enough.</p>
        <p>Electronic records can be used as evidence with the right certificate, but a court decides how much they prove. For a large loan, also sign a stamped paper agreement and keep the bank records.</p>
      </section>

      <section className="mt-8 space-y-3">
        <h2>Your data</h2>
        <p>Your names, loan terms, payments and notes are stored in this copy’s database, normally in Singapore. The person who hosts it can read them. Do not write bank passwords, card numbers or ID numbers in the notes.</p>
      </section>
    </>
  );
}
