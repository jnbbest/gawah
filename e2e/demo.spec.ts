import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// This copy of the app runs without any database. See playwright.config.ts.
test.use({ baseURL: "http://localhost:3124" });

async function clean(page: Page, name: string) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => `${name}: ${v.id} ${v.nodes.map((n) => n.target).join(" ")}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} fits the phone`).toBe(true);
  await page.screenshot({ path: `.e2e/${name}.png`, fullPage: true });
}

test("the demo works with no database, and sends nothing to the server", async ({ page, request, context }) => {
  expect((await request.post("/api/wake")).status(), "there really is no database").toBe(503);

  const problems: string[] = [];
  const sent: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  page.on("console", (m) => m.type() === "error" && problems.push(`${m.text()} ${m.location().url}`));
  page.on("request", (r) => (r.method() !== "GET" || /\/(api|download)\//.test(r.url())) && sent.push(`${r.method()} ${r.url()}`));

  await page.goto("/welcome");
  await clean(page, "30-welcome");
  await page.getByRole("link", { name: "Demo", exact: true }).click();
  await page.waitForURL("**/demo");
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText(/^You owe ₹/);
  await expect(page.getByText("A made-up loan.")).toBeVisible();
  await expect(page.getByText(/was missed\./)).toBeVisible();
  await clean(page, "31-demo-borrower");

  // Ravi marks an extra payment. It does not count yet.
  const owed = (await heading.innerText()).replace("You owe ", "");
  await page.getByLabel("Amount").fill("5000");
  await page.getByLabel("What it is for").selectOption("lower");
  await page.getByRole("button", { name: "Mark payment" }).click();
  await expect(page.getByText("Marked. Now switch to Asha to confirm it.")).toBeVisible();
  await expect(heading).toHaveText(`You owe ${owed}`);
  await expect(page.getByRole("button", { name: "Confirm payment" })).toHaveCount(0);

  // It is still there after a reload, and Asha can confirm both waiting payments.
  await page.reload();
  await page.getByRole("button", { name: "Asha, lender" }).click();
  await expect(heading).toHaveText(`Ravi owes ${owed}`);
  await expect(page.getByRole("button", { name: "Confirm payment" })).toHaveCount(2);
  await clean(page, "32-demo-lender");
  await page.getByRole("button", { name: "Confirm payment" }).first().click();
  await expect(page.getByText("Confirmed. The balance has changed for both of you.")).toBeVisible();
  await page.getByRole("button", { name: "Confirm payment" }).click();
  await expect(page.getByRole("button", { name: "Confirm payment" })).toHaveCount(0);
  await expect(heading).not.toHaveText(`Ravi owes ${owed}`);

  await page.getByRole("button", { name: "Reset demo" }).click();
  await expect(heading).toHaveText(`Ravi owes ${owed}`);
  await expect(page.getByText("1 payment needs an answer")).toBeVisible();

  expect(problems).toEqual([]);
  expect(sent).toEqual([]);
  expect(await context.cookies()).toEqual([]);
});

test("the website also fits a wide screen", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/welcome");
  await clean(page, "33-welcome-wide");
});
