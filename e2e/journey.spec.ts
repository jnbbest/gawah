import { readFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addDays, addMonths, showDay, todayInIndia } from "../src/lib/loan/dates";

const LENDER_PASSWORD = "correct horse battery";
const today = todayInIndia();

async function clean(page: Page, name: string) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => `${name}: ${v.id} ${v.nodes.map((n) => n.target).join(" ")}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} fits the phone`).toBe(true);
  await page.screenshot({ path: `.e2e/${name}.png`, fullPage: true });
}
const heading = (page: Page, text: string | RegExp) => expect(page.getByRole("heading", { level: 1, name: text })).toBeVisible();
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const linkValue = (page: Page) => page.getByLabel("Private link").inputValue();
async function signIn(page: Page, role: "Lender" | "Borrower", password: string) {
  await page.goto("/sign-in");
  await page.getByLabel(role).check();
  await page.getByLabel("Password").fill(password);
  await press(page, "Sign in");
}

test("two people run a whole loan, from setup to the last rupee", async ({ browser }) => {
  const asha = await (await browser.newContext()).newPage();
  const ravi = await (await browser.newContext()).newPage();
  const problems: string[] = [];
  for (const page of [asha, ravi]) {
    page.on("pageerror", (e) => problems.push(String(e)));
    page.on("console", (m) => m.type() === "error" && problems.push(`${m.text()} ${m.location().url} on ${page.url()}`));
  }

  await test.step("the lender sets up the copy", async () => {
    await asha.goto("/");
    await asha.waitForURL("**/setup");
    await clean(asha, "01-setup");
    await asha.getByLabel("Setup code").fill("wrong");
    await asha.getByLabel("Your name").fill("Asha");
    await asha.getByLabel("New password").fill(LENDER_PASSWORD);
    await press(asha, "Create lender account");
    await expect(asha.getByText("That setup code is not right.")).toBeVisible();
    await expect(asha.getByLabel("Your name")).toHaveValue("Asha");
    await asha.getByLabel("Setup code").fill("e2e-setup-code-0123456789");
    await press(asha, "Create lender account");
    await heading(asha, "Hello, Asha");
  });

  await test.step("the lender writes the terms of a loan given 70 days ago", async () => {
    await asha.getByRole("link", { name: "Write the loan terms" }).click();
    await asha.getByLabel("Loan amount").fill("6,00,000");
    await asha.getByLabel("Date the money is given").fill(addDays(today, -70));
    await asha.getByLabel("First monthly date").fill(addDays(today, -40));
    await asha.getByLabel("Yearly interest").fill("12");
    await asha.getByLabel("How it is repaid").selectOption("interest_only");
    await expect(asha.getByText("₹6,000", { exact: true }).first()).toBeVisible();
    await clean(asha, "02-terms");
    await asha.getByRole("textbox", { name: "Number of months" }).fill("0");
    await expect(asha.getByText("The number of months must be at least 1.")).toBeVisible();
    await asha.getByRole("textbox", { name: "Number of months" }).fill("12");
    // Months and EMI fill each other in.
    const months = asha.getByRole("textbox", { name: "Number of months" });
    const emi = asha.getByRole("textbox", { name: "Monthly EMI" });
    const style = asha.getByLabel("How it is repaid");
    const chosen = await style.inputValue();
    await style.selectOption("emi");
    const twelveMonths = await emi.inputValue();
    await clean(asha, "02b-emi");
    expect(twelveMonths).toMatch(/^[\d,]+(\.\d+)?$/);
    await emi.fill("1");
    await expect(months).toHaveValue("");
    await expect(asha.getByText("That EMI is too small")).toBeVisible();
    await months.fill("6");
    await expect(emi).not.toHaveValue(twelveMonths);
    await emi.fill(twelveMonths);
    await expect(months).toHaveValue("12");
    await emi.fill("50000");
    await emi.blur();
    await expect(emi).toHaveValue("50000");
    await expect(months).toHaveValue("13");
    await expect(asha.getByText("then a last payment of")).toBeVisible();
    await clean(asha, "02c-chosen-emi");
    // The loan began 70 days ago, so earlier payments can be listed.
    const paidCount = asha.getByLabel("How many instalments are already paid?");
    await expect(paidCount).toHaveValue("0");
    await expect(asha.getByText(/months? with something due/)).toBeVisible();
    await paidCount.fill("1");
    await asha.getByLabel("Date instalment 1 was paid").fill(addDays(today, -38));
    await expect(asha.getByText("₹50,000 in 1 payment.")).toBeVisible();
    await press(asha, "Add an extra or part payment");
    await expect(asha.getByText("Enter the date of each payment.")).toBeVisible();
    await clean(asha, "02d-past");
    await press(asha, "Remove extra payment 1");
    // Paying only the second instalment leaves the first one missed.
    const second = asha.getByRole("checkbox", { name: new RegExp(`^${showDay(addMonths(addDays(today, -40), 1))}`) });
    if (await second.count()) {
      await paidCount.fill("0");
      await second.check();
      await expect(asha.getByText("Its unpaid interest joined the loan: ₹6,00,000 + ₹6,000 = ₹6,06,000.", { exact: false })).toBeVisible();
      await clean(asha, "02f-missed-between");
      await paidCount.fill("1");
    }
    // Corrections survive retyping the count, and the list survives a visit to another repayment style.
    await paidCount.fill("");
    await paidCount.fill("2");
    await paidCount.fill("1");
    await expect(asha.getByLabel("Date instalment 1 was paid")).toHaveValue(addDays(today, -38));
    await style.selectOption("interest_only");
    await style.selectOption("emi");
    await expect(emi).toHaveValue("50000");
    await expect(months).toHaveValue("13");
    await expect(paidCount).toHaveValue("1");
    await expect(asha.getByLabel("Date instalment 1 was paid")).toHaveValue(addDays(today, -38));
    // A two-digit year is refused straight away instead of building a plan from the year 26.
    const given = asha.getByLabel("Date the money is given");
    await given.fill("0026-01-01");
    await expect(asha.getByText("Check that the year has 4 digits.", { exact: false })).toBeVisible();
    await given.fill(addDays(today, -70));
    await expect(paidCount).toHaveValue("1");
    // An empty box in a closed section opens it when saving.
    const options = asha.getByText("Missed payments, paying early and more");
    await options.click();
    await asha.getByRole("textbox", { name: "Grace days" }).fill("");
    await options.click();
    await press(asha, "Save these terms");
    await expect(asha.getByRole("textbox", { name: "Grace days" })).toBeVisible();
    await asha.getByRole("textbox", { name: "Grace days" }).fill("30");
    await options.click();
    // Saved and opened again, a chosen EMI is still there.
    await press(asha, "Save these terms");
    await heading(asha, "Invite the borrower");
    await expect(asha.getByText("₹50,000, and the last payment is whatever is left")).toBeVisible();
    await expect(asha.getByText("₹50,000 in 1 payment.")).toBeVisible();
    await clean(asha, "02e-past-saved");
    await asha.goto("/loan/1/terms");
    await expect(paidCount).toHaveValue("1");
    await expect(asha.getByLabel("Date instalment 1 was paid")).toHaveValue(addDays(today, -38));
    await paidCount.fill("0");
    await expect(emi).toHaveValue("50,000");
    await expect(months).toHaveValue("13");
    await style.selectOption("interest_only");
    await expect(emi).toBeHidden();
    await style.selectOption(chosen);
    await press(asha, "Send these terms");
    await heading(asha, "Invite the borrower");
  });

  await test.step("the borrower joins with the link, once", async () => {
    await press(asha, "Make an invite link");
    const url = await linkValue(asha);
    expect(await asha.getByRole("link", { name: "Open WhatsApp" }).getAttribute("href")).toContain(encodeURIComponent(url));
    await clean(asha, "03-invite");
    await ravi.goto(url);
    await heading(ravi, "Asha wants to agree a loan with you");
    await clean(ravi, "04-invited");
    await ravi.getByLabel("Your name").fill("Ravi");
    await ravi.getByLabel("Choose a password").fill("another long password");
    await press(ravi, "Join and continue");
    await heading(ravi, "Asha suggested these terms");
    await ravi.goto(url);
    await heading(ravi, "This link no longer works");
  });

  await test.step("the borrower suggests a change and the lender accepts it", async () => {
    await ravi.goto("/");
    await ravi.getByRole("link", { name: "Suggest changes" }).click();
    await ravi.getByText("Missed payments, paying early and more").click();
    await ravi.getByRole("textbox", { name: "Late fee" }).fill("100");
    await press(ravi, "Send these terms");
    await heading(ravi, "Waiting for Asha");
    await asha.goto("/");
    await heading(asha, "Ravi suggested these terms");
    await expect(asha.getByText("Changed. Before: None")).toBeVisible();
    await clean(asha, "05-accept");
    await asha.getByRole("checkbox").check();
    await press(asha, "Accept and start the loan");
  });

  await test.step("the missed payment has compounded and the fee was added", async () => {
    // Loan 6,00,000 + first month's 6,000 + the month that followed at 1% of 6,06,000, if that month has ended.
    const secondMonthEnded = addMonths(addDays(today, -40), 1) <= today;
    const balance = secondMonthEnded ? "₹6,12,160" : "₹6,06,100";
    await heading(asha, `Ravi owes ${balance}`);
    await expect(asha.getByText(/joined its ₹6,000 of unpaid interest/)).toBeVisible();
    await expect(asha.getByText("added a ₹100 late fee", { exact: false }).first()).toBeVisible();
    await clean(asha, "06-late");
    const remind = await asha.getByRole("link", { name: "Remind on WhatsApp" }).getAttribute("href");
    expect(decodeURIComponent(remind!)).toContain("Hi Ravi, a gentle reminder that");
  });

  await test.step("a payment made in time but confirmed late removes the extra", async () => {
    await ravi.goto("/");
    await ravi.getByLabel("Amount").fill("6000");
    await ravi.getByLabel("Date it was paid").fill(addDays(today, -35));
    await ravi.getByLabel("What it is for").selectOption(addDays(today, -40));
    await ravi.getByLabel("Note").fill("UPI 1234");
    await press(ravi, "Mark payment");
    await expect(ravi.getByText("Waiting for Asha to confirm.", { exact: false })).toBeVisible();
    // Marking the same money again is questioned.
    await ravi.getByLabel("Amount").fill("6000");
    await ravi.getByLabel("Date it was paid").fill(addDays(today, -35));
    await ravi.getByLabel("What it is for").selectOption(addDays(today, -40));
    await press(ravi, "Mark payment");
    await expect(ravi.getByText("is already recorded, marked by Ravi", { exact: false })).toBeVisible();
    await expect(ravi.getByText("This is a different payment, not the same one again.")).toBeVisible();
    await expect(ravi.getByRole("button", { name: "Confirm payment" })).toHaveCount(0);
    await asha.goto("/");
    await clean(asha, "07-confirm");
    await press(asha, "Confirm payment");
    await expect(asha.getByRole("heading", { name: "Save your copy" })).toBeVisible();
    await expect(asha.getByText(/took ₹6,000 of unpaid interest back out/)).toBeVisible();
    await expect(asha.getByText(/₹100 of late fees/)).toBeVisible();
    await expect(asha.getByText("Every entry matches the one before it.", { exact: false })).toBeVisible();
  });

  await test.step("both can download the full history", async () => {
    for (const page of [asha, ravi]) {
      await page.goto("/");
      const [pdf] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download PDF" }).click()]);
      const file = await readFile(await pdf.path());
      expect(file.subarray(0, 5).toString()).toBe("%PDF-");
      await pdf.saveAs(".e2e/history.pdf");
      const [json] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download data" }).click()]);
      const data = JSON.parse(await readFile(await json.path(), "utf8"));
      expect(data.loans[0].payments[0]).toMatchObject({ amount: 6_000_00, status: "confirmed" });
      expect(JSON.stringify(data)).not.toMatch(/argon2|password_?hash/i);
      await page.reload();
      await expect(page.getByRole("heading", { name: "Your copy" })).toBeVisible();
    }
  });

  await test.step("a rejected payment changes nothing and says why", async () => {
    await ravi.getByLabel("Amount").fill("500");
    await press(ravi, "Mark payment");
    await asha.goto("/");
    await asha.getByText("Something is wrong").click();
    await asha.getByLabel("What is wrong?").fill("I did not get this");
    await press(asha, "Reject payment");
    await expect(asha.getByText("“I did not get this”").first()).toBeVisible();
  });

  await test.step("the lender resets the borrower's password", async () => {
    await asha.getByText("Ravi forgot their password").click();
    await press(asha, "Make a reset link");
    const url = await linkValue(asha);
    await ravi.goto("/");
    await expect(ravi.getByText("Asha made a password reset link for your account.")).toBeVisible();
    const phone = await (await browser.newContext()).newPage();
    await phone.goto(url);
    await clean(phone, "08-reset");
    await phone.getByLabel("New password").fill("a brand new password");
    await press(phone, "Save new password");
    await heading(phone, /^You owe/);
    await expect(phone.getByText("set a new password with a reset link made by Asha")).toBeVisible();
    await ravi.goto("/");
    await ravi.waitForURL("**/sign-in");
    await clean(ravi, "09-sign-in");
    await signIn(ravi, "Borrower", "another long password");
    await expect(ravi.getByText("That password is not right.")).toBeVisible();
    await signIn(ravi, "Borrower", "a brand new password");
    await heading(ravi, /^You owe/);
  });

  await test.step("they agree new terms that forgive part of the loan", async () => {
    await asha.goto("/loan/1/change");
    await asha.getByLabel("Forgive part of it").fill("6000");
    await asha.getByLabel("Yearly interest").fill("0");
    await asha.getByRole("textbox", { name: "Number of months" }).fill("6");
    await asha.getByLabel("First monthly date").fill(addMonths(today, 1));
    await asha.getByLabel("How it is repaid").selectOption("emi");
    await clean(asha, "10-change");
    await press(asha, "Suggest these terms");
    await expect(asha.getByRole("heading", { name: "You suggested new terms" })).toBeVisible();
    await ravi.goto("/");
    await clean(ravi, "11-change-request");
    await press(ravi, "Accept the new terms");
    await expect(ravi.getByText(`Next, on ${showDay(addMonths(today, 1))}`)).toBeVisible();
  });

  await test.step("the borrower closes the loan early", async () => {
    const text = await ravi.getByText(/Closing the whole loan today takes/).innerText();
    await ravi.getByLabel("Amount").fill(/₹([\d,.]+\d)/.exec(text)![1]!);
    await ravi.getByLabel("What it is for").selectOption("lower");
    await press(ravi, "Mark payment");
    await expect(ravi.getByText("1 payment needs an answer")).toBeVisible();
    await asha.goto("/");
    await press(asha, "Confirm payment");
    await heading(asha, "This loan is fully paid");
    await clean(asha, "12-closed");
  });

  await test.step("a second loan, without interest for 10 days, is never paid back", async () => {
    await asha.getByRole("link", { name: "Add another loan" }).click();
    await heading(asha, "Write another loan");
    await asha.getByLabel("Loan name").fill("Help for the shop");
    await asha.getByLabel("Loan amount").fill("40,000");
    await asha.getByLabel("Date the money is given").fill(addDays(today, -180));
    await asha.getByLabel("How it is repaid").selectOption("one_payment");
    await asha.getByRole("textbox", { name: "Number of months" }).fill("1");
    await asha.getByLabel("Date to pay it back").fill(addDays(today, -170));
    await expect(asha.getByText("One payment of", { exact: false })).toBeVisible();
    await clean(asha, "15-second-loan");
    await press(asha, "Save these terms");
    await heading(asha, "Waiting for Ravi");
    await ravi.goto("/");
    await heading(ravi, "Your loans");
    await expect(ravi.getByText("Needs your answer")).toBeVisible();
    await ravi.getByRole("link", { name: "Help for the shop" }).click();
    await heading(ravi, "Asha suggested these terms");
    await ravi.getByRole("checkbox").check();
    await press(ravi, "Accept and start the loan");
    await heading(ravi, "You owe ₹40,000");
    await clean(ravi, "16-second-late");
  });

  await test.step("they turn it into a loan with 12% interest from today", async () => {
    await asha.goto("/loan/2");
    await asha.getByRole("link", { name: "turn it into a loan with interest" }).click();
    await heading(asha, "Turn it into a loan with interest");
    await expect(asha.getByLabel("Yearly interest")).toHaveValue("12");
    await clean(asha, "17-convert");
    await press(asha, "Suggest this loan");
    await expect(asha.getByRole("heading", { name: "You suggested a loan with interest" })).toBeVisible();
    await ravi.goto("/loan/2");
    await clean(ravi, "18-convert-request");
    await press(ravi, "Accept and start interest today");
    await expect(ravi.getByText(`Next, on ${showDay(addMonths(today, 1))}`)).toBeVisible();
    await expect(ravi.getByText("₹3,553.95", { exact: true }).first()).toBeVisible();
    await clean(ravi, "19-converted");
  });

  await test.step("a third loan is declined, and the front page lists the rest", async () => {
    await asha.goto("/loan/3/terms");
    await asha.getByLabel("Loan amount").fill("5000");
    await press(asha, "Save these terms");
    await heading(asha, "Waiting for Ravi");
    await ravi.goto("/");
    await heading(ravi, "You owe ₹40,000");
    await clean(ravi, "20-all-loans");
    await ravi.getByRole("link", { name: "Loan 3" }).click();
    await ravi.getByText("Decline this loan").click();
    await press(ravi, "Decline it");
    await expect(ravi.getByRole("link", { name: "Loan 3" })).toHaveCount(0);
    await expect(ravi.getByRole("heading", { name: "Fully paid" })).toBeVisible();
    const [pdf] = await Promise.all([ravi.waitForEvent("download"), ravi.getByRole("link", { name: "Download PDF" }).click()]);
    await pdf.saveAs(".e2e/several.pdf");
  });
  // Next.js reports nothing else; expected refusals are shown on the page, not as errors.
  expect(problems).toEqual([]);
});

test("strangers see nothing", async ({ page, request }) => {
  await page.goto("/sign-in");
  await expect(page.getByRole("link", { name: "Try the demo" })).toHaveAttribute("href", "/demo");
  expect((await request.get("/favicon.ico")).headers()["content-type"]).toContain("image/svg+xml");
  for (const path of ["/", "/loan/1", "/loan/1/terms", "/loan/1/change", "/loan/1/convert"]) {
    await page.goto(path);
    expect(new URL(page.url()).pathname).toBe("/sign-in");
  }
  for (const format of ["pdf", "json"]) {
    const reply = await request.get(`/download/${format}`, { maxRedirects: 0 });
    expect(reply.status()).toBe(303);
  }
  await page.goto("/invite/made-up");
  await heading(page, "This link no longer works");
  await page.goto("/reset/made-up");
  await heading(page, "This link no longer works");
  await page.goto("/setup");
  await page.getByLabel("Setup code").fill("e2e-setup-code-0123456789");
  await page.getByLabel("Your name").fill("Mallory");
  await page.getByLabel("New password").fill("a stranger's password");
  await press(page, "Create lender account");
  await expect(page.getByText("This copy already has a lender.", { exact: false })).toBeVisible();
  await page.goto("/about");
  await clean(page, "13-about");
  await page.goto("/recover");
  await clean(page, "14-recover");
});
