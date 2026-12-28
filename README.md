# Gawah

A shared record of a loan between two people who know each other. "Gawah" (गवाह) means "witness".

Each pair hosts their own copy. Gawah records what both people agreed and did. It never holds or moves money, and it is not legal advice.

**Status:** early development. Stage 1.1 works: setting up a copy, signing in and out, and a tamper-evident history. Loans, invites and payments come next. See [ROADMAP.md](ROADMAP.md) for the stages and [PLAN.md](PLAN.md) for the exact loan rules. Please don't rely on it for a real loan yet.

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
- After changing `src/db/schema.ts`, run `npm run db:generate`

## Put it online

Gawah is made for Vercel with a Neon Postgres database in Singapore. The live site needs `DATABASE_URL` and `SETUP_CODE`. Tables are created during each deployment. A step-by-step guide comes in Stage 1.5.

## Known limits

- Whoever hosts a copy controls its database. The linked history helps reveal changes, but cannot prevent them. Someone with full control could rebuild the whole history, so both people should keep their own downloads once those arrive in Stage 1.3.
- Never commit `.env.local` or the `.data` folder. Both are ignored by Git.

## Licence

[AGPL-3.0](LICENSE). If you run a changed version for other people, you must share your changes with them.
