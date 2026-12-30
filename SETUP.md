# Set up your own copy of Gawah

This guide is for the **lender**. You don't need to write any code. The borrower doesn't need any of these accounts.

You will need free accounts on [GitHub](https://github.com/signup), [Vercel](https://vercel.com/signup) (sign up with GitHub) and Neon (made during step 3).

Before you start:

- Read the [rules and limits](#before-you-lend), especially if you charge interest.
- Vercel's free plan is only for personal, non-commercial use. A loan between friends or family is personal. Lending as a business is not.
- One copy is for two people, one lender and one borrower, with as many loans between them as you like. To lend to someone else, set up another copy.

## 1. Copy the code to your GitHub account

1. Open [github.com/jnbbest/gawah](https://github.com/jnbbest/gawah) and press **Fork**, then **Create fork**.

Your fork contains only the program. Your loan and passwords are never stored on GitHub.

## 2. Bring it into Vercel

1. In Vercel, choose **Add New → Project** and import your `gawah` fork.
2. Open **Environment Variables** and add one named `SETUP_CODE`.
3. For its value, use your password manager to make a random password of at least 20 letters and numbers. Save it there too. You need it to create your account, and again if you forget your password.
4. Press **Deploy**. This first try is expected to **fail**, because there is no database yet.

Never share the setup code, not even with the borrower. Anyone who has it can take over the lender account.

## 3. Add the database

1. In your Vercel project, open **Storage** and add **Neon** (Postgres).
2. Choose the free plan and the **Singapore** region, which is the nearest one to India. The region can't be changed later.
3. When you connect it to your project, choose only the **Production** environment. Leave any name prefix empty, so the setting is called exactly `DATABASE_URL`.

## 4. Put it online

1. Open **Deployments**, press **⋯** next to the failed one, then **Redeploy**.
2. When it says **Ready**, press **Visit**.
3. The page asks you to set up your copy. Enter your setup code, name and a password of at least 10 characters.

Do this straight away, and save the address of the site.

## 5. Start the loan

1. Press **Write the loan terms** and check the repayment plan it shows.
   For a loan that began earlier (up to 10 years ago), enter the date the money was really given. A **Payments already made** box appears, where you list what was paid and when. A month left unpaid after its grace days counts as missed, and its interest joins the loan.
2. Press **Make an invite link** and send it to the borrower only. It works once, for 7 days.
3. They choose their own password, then accept the terms or suggest changes. The loan starts when you have both agreed.

## Keep it safe

- **Both of you should download the history** after each confirmed payment, as a PDF and as data. Neon's free plan can only undo mistakes from the last 6 hours, so your downloads are the real backup.
- Gawah can't load a download back in yet. If the database is lost, you still have the record, but you would need to enter the loan again.
- The database sleeps when nobody uses it. The first visit may take a moment longer.
- Keep the Vercel, Neon and GitHub accounts protected with two-step sign-in. Whoever controls them controls the record.

## Forgotten passwords

- **Either person:** the other one signs in, opens **Account** and makes a reset link. It works once, for 24 hours, and shows in the history.
- **The lender, if nobody can help:** open `/recover` on your site and use the setup code. This also shows in the history.

If the setup code may have leaked, change `SETUP_CODE` in Vercel's project settings and redeploy.

## Get updates

1. Download the history first.
2. Open your fork on GitHub and press **Sync fork → Update branch**.
3. Vercel puts the new version online by itself. Your loan stays in the database.

## If something goes wrong

- **The deployment says `DATABASE_URL is missing`:** repeat step 3, then redeploy.
- **"This copy has no setup code yet":** add `SETUP_CODE` with at least 16 characters, then redeploy.
- **"Gawah could not reach its records":** wait a minute and try again. If it continues, open Neon and check that the free monthly allowance has not run out.
- **History says an entry does not match:** stop, and compare the site with both of your downloads.

## Before you lend

The app has a **Rules and limits** page about lending in India. In short: some states regulate or license lending with interest, and some restrict compound interest. Don't give or repay ₹20,000 or more in cash. For a large loan, also sign a stamped paper agreement and ask a lawyer. Gawah is a record, not legal advice.
