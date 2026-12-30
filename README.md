# Gawah

A shared record of a loan between two people who know each other. "Gawah" (गवाह) means "witness".

Each pair hosts their own copy. Gawah records what both people agreed and did. It never holds or moves money, and it is not legal advice.

**What it does**

- The lender writes the terms: EMI, interest only or one payment at the end, with interest or without
- The borrower joins with a one-time link, then accepts or suggests changes
- Keep several loans between the same two people, each with its own terms
- Turn an unpaid interest-free loan into one with interest, from the day you both agree
- One person marks a payment and the other confirms it
- Missed payments follow the grace period, compounding and late fee you agreed
- Pay early, close early, or change the terms together
- Both can download the full history as a PDF or data file
- A WhatsApp button writes a reminder for you to send

**Status:** Phase 1 is complete but new. Try it with a made-up loan first. [PLAN.md](PLAN.md) has the exact loan rules and [ROADMAP.md](ROADMAP.md) what may come next.

**Just looking?** Open `/demo` on any copy. No account is needed.

**Want your own copy?** Follow the [setup guide](SETUP.md).

## Run it on your computer

You need Node.js 22 or newer. No database account is needed: data is kept in the `.data` folder.

1. `npm install`
2. `npm run setup-code` and copy the code it prints
3. Copy `.env.example` to `.env.local` and put the code after `SETUP_CODE=`
4. `npm run dev`, then open http://localhost:3000

## Check a change

- `npm test` runs the tests
- `npm run typecheck` checks the types
- `npm run build` makes the live version
- `npm run e2e` runs a whole loan with two people in a real browser. Build first. Run `npx playwright install chromium` once, or set `GAWAH_BROWSER` to `chrome` or `msedge`
- After changing `src/db/schema.ts`, run `npm run db:generate`

## Put it online

Follow [SETUP.md](SETUP.md). Gawah is made for Vercel with a Neon Postgres database, and needs `DATABASE_URL` and `SETUP_CODE`. Tables are created or updated during each deployment.

Every copy also has two public pages that never use the database: `/welcome`, which explains Gawah, and `/demo`, a made-up loan kept only in the visitor's browser.

## How the code is laid out

- `src/lib/loan/engine.ts` does every loan sum and knows nothing about the database or screens
- `src/lib/loan/book.ts` reads the history and works out where the loan stands. There is no separate payments table that could disagree with it
- `src/lib/loan/decide.ts` and `src/lib/loan/actions.ts` decide who may do what
- `src/lib/demo.ts` is the made-up loan behind `/demo`, using the same rules
- `src/lib/history.ts` adds entries, each linked to the one before

## Known limits

- Whoever hosts a copy controls its database. The linked history helps reveal changes, but cannot prevent them. Someone with full control could rebuild the whole history, so both people should keep their own downloads.
- Never commit `.env.local` or the `.data` folder. Both are ignored by Git.

## Licence

[AGPL-3.0](LICENSE). If you run a changed version for other people, you must share your changes with them.
