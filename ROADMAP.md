# Gawah roadmap: phases, features and tech stack

Status: Stage 1.1 is being built. Written 2026-12-28.

Gawah is an open-source record of a loan between two people who know each other. Both must agree on the terms and on every payment. It never holds or moves money.

- **Phase 1** is agreed. Its exact loan rules are in [PLAN.md](PLAN.md); if the two files ever differ, PLAN.md wins.
- **Phases 2 to 4** are suggestions, to be decided after real people have used Phase 1.

---

## Phase 1: one loan, two people, hosted by them

Each stage ends with something that works and can be checked.

### Stage 1.1: Foundation
- [x] Next.js project, AGPL-3.0 licence and a short README
- [x] Public GitHub repo
- [x] Database connection and first tables
- [x] Sign-in page wakes the sleeping database early, with quiet retries
- [x] Private setup code, so only the real owner can claim a new copy
- [x] Lender account, sign in, sign out, limit on repeated wrong passwords
- [x] History that records who, what and when, with each entry linked to the one before
- [ ] First deployment to Vercel

**Done when:** the lender can sign in on the live site, and a stranger without the setup code cannot claim it.

### Stage 1.2: Loan agreement
- [ ] Loan calculator: equal instalments (EMI), interest only, or one payment at the end
- [ ] Agreement form: amount, dates, monthly instalments, yearly interest rate (0% allowed), holiday period, prepayment, grace days, late fee, notes
- [ ] Full repayment schedule shown before sending
- [ ] One-time invite link that expires after 7 days
- [ ] Borrower sets their own password
- [ ] Borrower accepts or suggests changes; the loan starts when both accept the same version

**Done when:** two people on separate phones agree a loan, and its EMI matches known bank examples.

### Stage 1.3: Payments
- [ ] Either person marks a payment, with the date it was paid
- [ ] The other confirms it, or rejects it with a reason
- [ ] Part payments, prepayment and early closure
- [ ] Balance, next due date and full timeline
- [ ] After each confirmation, both can download the history as a PDF and a data file (JSON)

**Done when:** only confirmed payments change the balance, nobody can confirm their own, and both people see the same numbers.

### Stage 1.4: Late payments and everyday help
- [ ] No extra charge if paid within the grace period (30 days by default)
- [ ] From day 31, unpaid interest joins the loan balance and later interest is counted on the new total (compounding)
- [ ] Warning before day 31 showing the extra cost
- [ ] Compounding can be switched off when agreeing the loan
- [ ] Optional late fee, if agreed at the start
- [ ] Password reset link made by the other person, recorded in the history
- [ ] Change the terms later, only if both agree
- [ ] WhatsApp button with the reminder already written

**Done when:** tests pass for days 30, 31, 60 and 61, and a used or expired reset link does nothing.

### Stage 1.5: Ready for others
- [ ] Check Indian rules on private loans with interest, including state money-lending laws, limits on compound interest, and storing data outside India
- [ ] Plain notice in the app and guide about those rules and the app's limits
- [ ] Security review, phone layout and accessibility check
- [ ] Setup guide with a one-click Vercel button, plus how to update and back up

**Done when:** someone who isn't a developer deploys their own copy using only the guide, then two people finish a whole test loan on it.

### Stage 1.6: Website
- [ ] Separate one-page site: what Gawah is, how it works, its limits, and links to the repo and guide

**Done when:** it is live and every link works. Built last.

---

## Phase 2: easier to live with (suggested)
- Hindi first, then other Indian languages
- Automatic reminders by email or phone notification
- Photo of a payment receipt attached to an entry
- UPI link or QR code that opens the payer's own UPI app; Gawah still never touches the money
- Install on the phone's home screen
- A page that checks whether a downloaded history has been altered

**Decide first:** which of these the Phase 1 users asked for.

## Phase 3: more than one loan (suggested)
- Several loans in one copy, with different people
- Borrowing and lending from the same account
- A human witness who can view a loan and co-sign the agreement
- One loan shared by several lenders, or a family group
- Summary of everything owed and due

**Decide first:** who may see what. Phase 1 assumes only two people, so access rules need a redesign and a fresh security review.

## Phase 4: hosted for everyone (suggested)
- One public Gawah site, so people don't need to host their own copy
- Move a self-hosted loan in or out
- Account deletion, privacy policy, backups and support

**Decide first:** whether to do this at all. Holding other people's loan records brings legal, privacy and running costs, so take legal advice before starting.

## Not planned in any phase
Holding or moving money, matching strangers, credit scores, public shaming, or crypto.

---

## Tech stack

Versions were the latest on npm on 2026-12-28. `package-lock.json` holds the exact ones.

- **App:** Next.js 16.5 with React 19.3. Screens and server code live in one project, so there is one thing to deploy.
- **Language:** TypeScript 7.1, confirmed to build with this version of Next.js.
- **Styling:** Tailwind CSS 4.3, designed for phones first.
- **Database:** Postgres hosted by Neon (Singapore is its nearest location to India), using the standard `pg` driver so it can move to any Postgres host. PGlite is used while building and testing.
- **Database code:** Drizzle ORM 0.45, with Drizzle Kit 0.31 for table changes.
- **Checking input:** Zod 4.6, on the server for every form.
- **Sign-in:** passwords hashed with Argon2id (`@node-rs/argon2` 2.2). Sessions are kept in the database with secure cookies, so a password reset can sign out old devices.
- **PDF:** `@react-pdf/renderer` 4.9, with a bundled font so ₹ and later Hindi display properly.
- **WhatsApp:** an ordinary `wa.me` link. No WhatsApp account, API or fee.
- **Tests:** Vitest 5.1 for loan sums and rules, Playwright 1.66 for full two-person journeys.
- **Automatic checks:** GitHub Actions runs the tests on every change.
- **Hosting:** Vercel. The Phase 1 website is a plain static page, deployed separately.

### Hosting costs and limits
Checked on 2026-12-28. One loan should fit comfortably in the free plans.
- **Vercel Hobby (free):** 100 GB data transfer and 1 million function calls a month. Still to check: its rules on commercial use.
- **Neon Free:** 1 GB storage and 100 compute hours per project each month. It sleeps after 5 idle minutes, so the first visit may be slower.
- **Backups:** Neon's free plan keeps only 6 hours of restore history. The guide must tell both people to keep their downloads.

### Rules for the code
- Money is stored in whole paise, never decimals.
- Loan sums live in one separate, fully tested module with no database or screen code.
- The balance is always worked out from the history, never typed in or edited.
- Every action checks on the server who is asking and whether they are allowed.
- Passwords, keys and loan data never go in the public repo.

### Main data
- **People:** name, role (lender or borrower), password hash
- **Sessions and one-time links:** sign-ins, invites and resets, with expiry and used time
- **Agreement versions:** every proposed set of terms and who accepted it
- **Payments:** amount, date paid, who marked it, who confirmed or rejected it
- **History:** every action, in order, each linked to the one before

---

## What happens next
Stage 1.1. It needs GitHub, Vercel and Neon accounts, and nothing is published without the owner's go-ahead.
