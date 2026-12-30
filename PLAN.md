# Gawah, Phase 1: a loan record that two people host themselves

Status: agreed on 2026-12-28 and built. Details settled while building are at the end. Features by stage are in ROADMAP.md.

**In one line:** one copy of the app holds the loans between one lender and one borrower, and neither side can record a payment as settled alone. It never holds or moves money.

## How it works
1. **Set up:** the lender follows the guide, deploys their own copy and creates the first account with a private setup code, so a stranger can't claim it.
2. **Loan terms:** the lender fills in the agreement options below and sees the full repayment schedule before sending it.
3. **Invite:** the app makes a link that works once and expires after 7 days. The lender sends it themselves.
4. **Join and agree:** the borrower opens it, sets their own password, then accepts the terms or suggests changes. Terms go back and forth until both accept the same version. The loan starts only then; later changes need both to agree.
5. **Pay:** either person marks a payment with the date it was paid, and the other confirms or rejects it with a reason. Only confirmed payments lower the balance, and nobody can confirm their own.
6. **Remind:** a button opens WhatsApp with the message written. The person still presses send.
7. **Download:** after every confirmation, both are offered the full history as a PDF and a data file.

## Agreement options, set once at the start
- **Amount and dates:** amount (in rupees, shown Indian style, such as ₹1,00,000), date given, first due date, and number of months. For EMI loans, typing the EMI works out the months instead; the EMI stays exactly as typed and the last payment is whatever is left.
- **Interest:** a fixed yearly rate, charged on what is still owed (reducing balance, as banks do). It is counted monthly, never daily: 12% a year is 1% a month. 0% is allowed.
- **Repayment style:** equal instalments (EMI, the default), interest only with the full amount at the end, or everything in one payment at the end.
- **Holiday period:** optional months before instalments start, with interest counting or not.
- **Prepayment:** allowed at any time, in part or in full. They choose whether part-prepayment shortens the loan (default) or lowers the instalments, and any prepayment charge (none by default). The current month's interest stays the same; a prepayment lowers interest from the next month.
- **Missed payments:** grace days (30 by default), whether unpaid interest joins the loan balance (yes by default) and an optional fixed late fee (none by default).
- **Notes:** purpose, security or witness names, as plain text. The app stores them but does not enforce them.

## Missed payments and compounding
**The rule**
- **Paid within 30 days of the due date:** nothing extra. It is treated as if paid on time, though the history shows the real date.
- **Still unpaid on day 31:** the unpaid interest joins the loan balance, counted from the missed due date. Every later month's interest is worked out on the new, larger balance.
- The unpaid loan part of the instalment is already in the balance, so it simply keeps earning normal interest. This replaces the earlier separate late interest, so nothing is charged twice.
- If more months are missed, each month's unpaid interest joins after its own 30 days.

**Example: part paid** (₹6,00,000 at 12% a year, so 1% a month)
- ₹6,000 interest is due and ₹5,000 is paid. The payment goes to interest first, leaving ₹1,000 unpaid.
- After 30 days the balance becomes ₹6,01,000, so the next month's interest is ₹6,010.

**Example: nothing paid for three months** (same loan, interest-only)
- Month 1: ₹6,000 interest, balance becomes ₹6,06,000.
- Month 2: ₹6,060 interest, balance becomes ₹6,12,060.
- Month 3: ₹6,120.60 interest, balance becomes ₹6,18,180.60.
- Without compounding it would be ₹6,18,000, so compounding adds ₹180.60.

**Details**
- **Order of payment:** the oldest instalment is finished first, as banks do: its late fee, then its interest, then its loan part. Only then does money go to the next instalment. A full instalment paid within its grace period therefore never costs extra. Part payments are allowed, and only interest still unpaid joins the balance.
- **Late fees** stay separate. They never join the balance or earn interest.
- **Dates:** the date paid is what counts, not the date confirmed. If a payment made in time is confirmed after day 30, the app reverses the added interest with a new history entry.
- **Catching up:** the missed instalment stays overdue and the normal instalment does not change. Paying everything overdue, with the extra interest, puts the loan back on schedule. Anything left over is due with the last instalment, unless both agree new terms.
- **Holiday period with interest counting:** each month's interest joins the balance straight away, as no payment was due.
- **What people see:** a warning before day 31 showing the extra cost, then an automatic history entry with the old balance, amount added, new balance and the sum.
- **At agreement time:** both see this rule in plain words with an example from their own loan, and can switch compounding off.

## History and trust
- Every action stores who, what and when. The app has no edit or delete; mistakes are fixed with a new entry.
- **Known limit:** whoever hosts the copy controls its database and could alter it. Each entry is linked to the one before, and each person's downloads let them spot changes. This reveals tampering; it can't prevent it.
- **Password reset (agreed):** the other person creates a one-time reset link, so no email service is needed. The history shows who made it and when it was used. The risk is that its maker could use it themselves; the owner would be locked out and see it in the history.

## What it is built with
- Built for India: rupees, Indian dates and Indian time for due dates.
- Money is stored in whole paise, with one written rounding rule; the last instalment absorbs the difference.
- Next.js and TypeScript on Vercel, with a hosted Postgres database on Neon. PGlite (Postgres in a local folder) is used while building.
- The standard Postgres driver is used, so the database can move to another Postgres host by changing one setting.
- **Sleeping database:** Neon sleeps after 5 idle minutes and wakes by itself in under a second. Opening the sign-in page wakes it early, and the app retries quietly if it is slow. The app never keeps it awake on purpose: that would use up the free monthly allowance in about 17 days.
- Neon has no location in India; Singapore is the nearest. The legal check covers this.
- A public GitHub repo with no secrets or loan data in it, under the AGPL-3.0 licence.

## Build order
1. Project, database, setup code and sign-in, deployed to Vercel early to prove the setup works.
2. Loan calculator, tested against known bank EMI examples, then agreement options, invite, borrower password and two-sided acceptance, with history recording from the start.
3. Marking and confirming payments, prepayment, early closure, balance and downloads.
4. Compounding of missed interest, late fees, password resets and the WhatsApp button.
5. Check Indian rules on private loans with interest, including state money-lending laws and any limits on compound interest, and put a plain notice in the app and guide. Then the setup guide, tested by deploying a fresh copy from it alone.
6. The separate one-page website, last: what Gawah is, how it works, and links to the repo and guide.

**Checks:** tests cover schedules, balance, prepayment, compounding on days 30 and 31, both worked examples above, late confirmations, catching up, month ends, rounding, used or expired links, self-confirmation and access without signing in. Then two phones run a whole loan from invite to final payment.

**Not in Phase 1:** more users, moving money, automatic messages, floating interest rates.

## Details settled while building
- **First monthly date:** 1 to 45 days after the money is given, and that first period counts as one month. Use holiday months to start later.
- **When extra interest appears:** if a monthly date falls inside the grace period, that month's extra interest is added on the day the grace period ends.
- **Compounding switched off:** unpaid interest earns nothing, but the unpaid loan part still earns normal interest.
- **One payment at the end:** interest is counted each month on the loan amount and does not compound before the due date, because nothing was missed.
- **Paying more than is due:** the payer chooses to keep the rest for the next instalment or to lower the loan now.
- **Paying everything:** the loan closes only when the payer chooses to use the money to lower or close it. Money kept for later instalments never closes the loan and never costs an early-payment charge. The app asks when the amount would be enough to close.
- **Late money and closing:** interest on overdue money is counted only on monthly dates, so settling it the day before saves that month, whether or not the loan is closed too.
- **Chosen EMI:** it stays exactly as typed. Paise left over from rounding join the last payment.
- **Same money marked twice:** the app asks when the same amount is already recorded within 5 days.
- **Late fee:** the full fee applies if any part of the instalment is unpaid after the grace period, even ₹1.
- **Automatic entries:** charges worked out together are written as one entry, so the history stays readable.
- **Older loans:** when the money was given in the past, the terms also list the payments already made, with dates. Both people agree to them together with the terms, and anything not paid is counted as missed under the same rules.
- **Loan date:** within the last 10 years or the next year.
- **Unwanted reset link:** the person it is for sees a warning and can cancel it.
- **Closing early:** the month in progress is charged in full, unless it started that day.
- **Late fee:** only for an instalment with planned money unpaid, never for leftover extra interest alone.
- **Changing terms:** everything unpaid, including late fees, moves to the new terms from the day they are accepted. Interest for the unfinished month is not added. If the money has not been given yet, the day it is given stays the same.
- **Several loans:** the same two people can have any number of loans, with the same lender and borrower. Each has its own name, terms, payments, late charges and changes. The lender writes the first terms of each. They share one history and one download. A payment that looks the same as one on another loan is questioned.
- **Calling off a loan:** before it starts, the person who suggested it can withdraw it and the other can decline it. It stays in the history.
- **Turning an interest-free loan into one with interest:** either person can suggest it and the other must accept. It covers everything still owed. Interest starts on the day of acceptance, however long the answer takes, and the first monthly date is one month later. Nothing is charged for the time before.
- **Confirmed by mistake:** either person can ask to cancel a confirmed payment, and the other must agree.
- **Password tries:** 5 wrong tries per device in 15 minutes, and 200 by all unknown devices together. A stranger making that many tries could briefly keep a new phone out. Devices that person has used before are not affected.
- **Lender locked out:** the setup code can set a new lender password. It is recorded in the history.
