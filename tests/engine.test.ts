import { describe, expect, test } from "vitest";
import { addDays, addMonths, daysBetween, isDay, todayInIndia } from "@/lib/loan/dates";
import { amountCarriedOver, emiFor, leastEmi, monthsForEmi, mostToPay, planEmi, previewPlan, runLoan, type Change, type Payment } from "@/lib/loan/engine";
import { readTermsForm } from "@/lib/loan/form";
import { readMoney, readPercent, showMoney } from "@/lib/loan/money";
import { termsSchema, type Terms } from "@/lib/loan/terms";

const base: Terms = {
  amount: 6_00_000_00, givenOn: "2026-01-01", firstDueOn: "2026-02-01", instalments: 12, yearlyRate: 1200,
  style: "interest_only", holidayMonths: 0, holidayInterest: true, prepayEffect: "shorten", prepayCharge: 0,
  graceDays: 30, compound: true, lateFee: 0, notes: "",
};
const emiLoan: Terms = { ...base, amount: 1_00_000_00, style: "emi" };
let seq = 0;
const pay = (paidOn: string, rupees: number, kind: Payment["kind"] = "instalment"): Payment => ({ seq: ++seq, paidOn, amount: Math.round(rupees * 100), kind });
const total = <T,>(items: T[], of: (item: T) => number) => items.reduce((t, i) => t + of(i), 0);

describe("months and EMI", () => {
  const loan: Terms = { ...base, style: "emi" };
  test("known EMIs for 6 lakh at 12%", () => {
    expect([1, 12, 24, 60].map((instalments) => planEmi({ ...loan, instalments }))).toEqual([6_06_000_00, 53_309_27, 28_244_08, 13_346_67]);
  });
  test.each([loan, { ...loan, yearlyRate: 0 }, { ...loan, holidayMonths: 3 }])("an EMI leads back to its months (%#)", (terms) => {
    for (const instalments of [1, 2, 12, 60, 360]) expect(monthsForEmi(terms, planEmi({ ...terms, instalments }))).toBe(instalments);
  });
  test("paise left by rounding never need a month of their own", () => {
    expect(monthsForEmi(loan, 53_309_26)).toBe(12);
    expect(monthsForEmi(loan, 6_05_999_99)).toBe(1);
    for (let instalments = 1; instalments <= 360; instalments += 7) expect(monthsForEmi(loan, planEmi({ ...loan, instalments }))).toBe(instalments);
  });
  test("an EMI that only covers the interest, or less, is refused", () => {
    for (const [amount, yearlyRate, emi] of [[10_000_00, 3600, 100_00], [20_000_00, 3600, 500_00], [1_000_00, 2400, 10_00], [6_00_000_00, 6000, 5_000_00], [10_000_00, 3600, 300_00]] as const) {
      expect(monthsForEmi({ ...loan, amount, yearlyRate }, emi)).toBeNull();
    }
  });
  test("a chosen EMI is paid every month, with at most a slightly different last payment", () => {
    let random = 11;
    const next = (n: number) => { random = (random * 1103515245 + 12345) % 2147483648; return random % n; };
    for (let i = 0; i < 400; i++) {
      const terms = { ...loan, amount: 1_000_00 + next(20_00_000_00), yearlyRate: next(3600), holidayMonths: next(3) };
      const least = leastEmi(terms);
      const emi = least + next(least * 4);
      const months = monthsForEmi(terms, emi)!;
      const rows = previewPlan(months === 1 ? { ...terms, instalments: 1 } : { ...terms, instalments: months, emi }).filter((r) => r.total > 0);
      expect(rows).toHaveLength(months);
      if (months > 1 && months < 360) {
        expect(rows.slice(0, -1).every((r) => r.total === emi)).toBe(true);
        expect(rows.at(-1)!.total).toBeLessThanOrEqual(emi * 1.01 + 100);
      }
      expect(monthsForEmi(terms, least)).not.toBeNull();
      // The EMI worked out from ordinary lengths leads back to the same months.
      const instalments = 1 + next(60);
      if (terms.amount > 10_000_00) expect(monthsForEmi(terms, planEmi({ ...terms, instalments }))).toBe(instalments);
    }
  });
  test("a round EMI uses the fewest months that keep within it", () => {
    expect(monthsForEmi(loan, 50_000_00)).toBe(13);
    expect(monthsForEmi(loan, 10_00_000_00)).toBe(1);
    expect(monthsForEmi(loan, 6_000_00)).toBeNull();
  });
});

describe("an EMI they chose", () => {
  const loan: Terms = { ...base, style: "emi", instalments: 13, emi: 50_000_00 };
  test("stays exactly as chosen, with a smaller last payment", () => {
    const rows = previewPlan(loan);
    expect(rows).toHaveLength(13);
    expect(rows.slice(0, 12).every((r) => r.total === 50_000_00)).toBe(true);
    expect(rows[12]!.total).toBeGreaterThan(0);
    expect(rows[12]!.total).toBeLessThan(50_000_00);
    expect(total(rows, (r) => r.principal)).toBe(loan.amount);
  });
  test("paying it on time closes the loan", () => {
    const payments = previewPlan(loan).map((r) => pay(r.dueOn, r.total / 100));
    expect(runLoan(loan, payments, [], "2027-06-01")).toMatchObject({ closed: true, credit: 0, balance: 0 });
  });
  test("the form works out the months and keeps the EMI", () => {
    const form = new FormData();
    const answers = {
      amount: "6,00,000", givenOn: base.givenOn, firstDueOn: base.firstDueOn, yearlyRate: "12", style: "emi", choseEmi: "yes", emi: "50,000",
      instalments: "", holidayMonths: "0", holidayInterest: "yes", prepayEffect: "shorten", prepayCharge: "0", graceDays: "30", compound: "yes", lateFee: "0", notes: "",
    };
    for (const [name, value] of Object.entries(answers)) form.set(name, value);
    expect(readTermsForm(form)).toMatchObject({ ok: true, terms: loan });
    form.set("emi", "6000");
    expect(readTermsForm(form)).toMatchObject({ ok: false, error: expect.stringContaining("too small") });
    form.set("choseEmi", "no");
    form.set("instalments", "12");
    const read = readTermsForm(form);
    expect(read.ok && "emi" in read.terms).toBe(false);
  });
});

describe("dates and amounts", () => {
  test("month ends stay sensible, including leap years", () => {
    expect([1, 2, 3].map((n) => addMonths("2027-12-31", n))).toEqual(["2028-01-31", "2028-02-29", "2028-03-31"]);
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(daysBetween("2028-02-01", "2028-03-01")).toBe(29);
    expect(isDay("2026-02-30")).toBe(false);
  });
  test("today follows Indian time", () => {
    expect(todayInIndia(new Date("2026-12-30T18:29:59Z"))).toBe("2026-12-30");
    expect(todayInIndia(new Date("2026-12-30T18:30:00Z"))).toBe("2026-12-31");
  });
  test("amounts are read exactly", () => {
    expect(readMoney("₹1,00,000.50")).toBe(1_00_000_50);
    expect(readMoney("0.1")).toBe(10);
    expect(["Rs 600000", "Rs. 6,00,000/-", "INR 6,00,000", "६,००,०००", "૬૦૦૦૦૦"].map(readMoney)).toEqual(Array(5).fill(6_00_000_00));
    for (const bad of ["", "-5", "1.234", "1e5", "abc"]) expect(readMoney(bad)).toBeNull();
    expect(readPercent("12.5%")).toBe(1250);
    expect(showMoney(6_18_180_60)).toBe("₹6,18,180.60");
  });
});

describe("schedules", () => {
  test("EMI matches published bank examples", () => {
    expect(emiFor(1_00_000_00, 1200, 12)).toBe(8_884_88);
    expect(emiFor(10_00_000_00, 850, 240)).toBe(8_678_23);
    expect(emiFor(5_00_000_00, 1050, 60)).toBe(10_746_95);
  });
  test.each([[1200, 12], [0, 7], [850, 240], [10_000, 360], [1, 3]])("rate %i over %i months ends at exactly zero", (yearlyRate, instalments) => {
    const rows = previewPlan({ ...emiLoan, yearlyRate, instalments });
    expect(rows).toHaveLength(instalments);
    expect(rows.at(-1)!.balance).toBe(0);
    expect(total(rows, (r) => r.principal)).toBe(1_00_000_00);
  });
  test("interest only pays the loan at the end", () => {
    const rows = previewPlan(base);
    expect(rows[0]).toMatchObject({ dueOn: "2026-02-01", interest: 6_000_00, principal: 0 });
    expect(rows[11]).toMatchObject({ dueOn: "2027-01-01", interest: 6_000_00, principal: 6_00_000_00 });
  });
  test("one payment at the end uses simple monthly interest", () => {
    const rows = previewPlan({ ...base, amount: 1_00_000_00, style: "one_payment" });
    expect(total(rows, (r) => r.total)).toBe(1_12_000_00);
    expect(rows.filter((r) => r.total > 0)).toHaveLength(1);
  });
  test("holiday months add interest to the loan, or nothing", () => {
    const withInterest = previewPlan({ ...emiLoan, holidayMonths: 2 });
    expect(withInterest).toHaveLength(14);
    expect(total(withInterest, (r) => r.principal)).toBe(1_02_010_00);
    const free = previewPlan({ ...emiLoan, holidayMonths: 2, holidayInterest: false });
    expect(total(free, (r) => r.principal)).toBe(1_00_000_00);
  });
  test("the first date must be near the day the money is given", () => {
    expect(termsSchema.safeParse(base).success).toBe(true);
    expect(termsSchema.safeParse({ ...base, firstDueOn: "2026-01-01" }).success).toBe(false);
    expect(termsSchema.safeParse({ ...base, firstDueOn: "2026-04-01" }).success).toBe(false);
  });
});

describe("paying on time", () => {
  test("a whole loan paid on time costs exactly the plan and then closes", () => {
    const plan = previewPlan(emiLoan);
    const paid = plan.map((r) => pay(r.dueOn, r.total / 100));
    const end = runLoan(emiLoan, paid, [], "2028-01-01");
    expect(end).toMatchObject({ closed: true, balance: 0, credit: 0, toClose: 0, charges: [] });
    expect(end.interestPaid).toBe(total(plan, (r) => r.interest));
  });
  test("paying the instalment a few days early is not a prepayment", () => {
    const s = runLoan(emiLoan, [pay("2026-01-28", 8884.88)], [], "2026-01-30");
    expect(s).toMatchObject({ credit: 8_884_88, dueNow: 0, balance: 1_00_000_00 });
    const after = runLoan(emiLoan, [pay("2026-01-28", 8884.88)], [], "2026-02-01");
    expect(after).toMatchObject({ credit: 0, dueNow: 0, balance: 92_115_12 });
  });
});

describe("missed payments", () => {
  const february = (paidOn: string, asOf = "2026-04-10") => runLoan(base, [pay(paidOn, 6000)], [], asOf);

  test("paid on day 30 costs nothing extra, day 31 does", () => {
    // Due 1 Feb 2026: day 30 is 3 March, day 31 is 4 March.
    expect(february("2026-03-03", "2026-03-10").charges).toEqual([]);
    const late = february("2026-03-04", "2026-03-10");
    expect(late.charges.map((c) => [c.type, c.on, c.amount])).toEqual([
      ["interest_joined", "2026-03-04", 6_000_00],
      ["extra_interest", "2026-03-04", 60_00],
    ]);
  });
  test.each([30, 45, 60, 90])("a full instalment on the last of %i grace days never costs extra", (graceDays) => {
    const terms = { ...emiLoan, givenOn: "2026-03-01", firstDueOn: "2026-04-01", graceDays, lateFee: 500_00 };
    const plan = previewPlan(terms);
    const end = runLoan(terms, plan.map((r) => pay(addDays(r.dueOn, graceDays), r.total / 100)), [], "2028-01-01");
    expect(end).toMatchObject({ closed: true, credit: 0, charges: [] });
  });
  test("a real case: September missed, then 11,000 each month", () => {
    const terms: Terms = { ...emiLoan, amount: 6_00_000_00, givenOn: "2026-07-17", firstDueOn: "2026-08-17", instalments: 80, emi: 11_000_00 };
    const paid = ["2026-08-17", "2026-10-13", "2026-11-20", "2026-12-16"].map((on) => pay(on, 11_000));
    const s = runLoan(terms, paid, [], "2026-12-30");
    // October was settled only on 20 November: 1% of 11,000. That 110 then stayed unpaid too: 1% of 110.
    expect(s).toMatchObject({ balance: 5_85_606_08, dueNow: 11_111_10 });
    expect(s.charges.filter((c) => c.type === "extra_interest").map((c) => c.amount)).toEqual([110_00, 1_10]);
  });
  test("the agreed example: part of the interest unpaid", () => {
    const s = runLoan(base, [pay("2026-02-01", 5000)], [], "2026-03-04");
    expect(s.charges[0]).toMatchObject({ type: "interest_joined", amount: 1_000_00, before: 6_00_000_00 });
    const march = s.dues.find((d) => d.dueOn === "2026-03-01")!;
    expect(march.interest + march.extra).toBe(6_010_00);
  });
  test("the agreed example: nothing paid for three months", () => {
    const s = runLoan(base, [], [], "2026-05-02");
    const owed = s.dues.slice(0, 3).map((d) => d.interest + d.extra);
    expect(owed).toEqual([6_000_00, 6_060_00, 6_120_60]);
    expect(s.charges.filter((c) => c.type === "interest_joined").map((c) => c.before + c.amount)).toEqual([6_06_000_00, 6_12_060_00, 6_18_180_60]);
    expect(6_00_000_00 + total(owed, (x) => x)).toBe(6_18_180_60);
  });
  test("without compounding, unpaid interest does not earn interest", () => {
    const s = runLoan({ ...base, compound: false }, [], [], "2026-05-02");
    expect(s.dues.slice(0, 3).map((d) => d.interest + d.extra)).toEqual([6_000_00, 6_000_00, 6_000_00]);
    expect(s.charges).toEqual([]);
  });
  test("the unpaid loan part keeps earning interest either way", () => {
    const missed = 8_884_88;
    const joined = runLoan(emiLoan, [], [], "2026-03-04").dues.find((d) => d.dueOn === "2026-03-01")!;
    expect(joined.extra).toBe(Math.round(missed / 100));
    const simple = runLoan({ ...emiLoan, compound: false }, [], [], "2026-03-04").dues.find((d) => d.dueOn === "2026-03-01")!;
    expect(simple.extra).toBe(Math.round((missed - 1_000_00) / 100));
  });
  test("an overdue balance equals the same loan worked out month by month", () => {
    // Independent check: the whole balance simply grows by 1% a month when nothing is paid.
    let balance = 1_00_000_00;
    for (let i = 0; i < 6; i++) balance += Math.round(balance / 100);
    const s = runLoan(emiLoan, [], [], "2026-08-01");
    // July's instalment is still inside its grace period, so its extra month is not added yet.
    expect(Math.abs(runLoan({ ...emiLoan, graceDays: 0 }, [], [], "2026-07-02").balance - balance)).toBeLessThanOrEqual(6);
    expect(s.closed).toBe(false);
  });
  test("catching up in full returns to the original plan", () => {
    const s = runLoan(emiLoan, [], [], "2026-03-10");
    const caughtUp = runLoan(emiLoan, [pay("2026-03-10", s.dueNow / 100)], [], "2026-03-10");
    expect(caughtUp.dueNow).toBe(0);
    expect(caughtUp.upcoming).toEqual(previewPlan(emiLoan).slice(2));
  });
  test("a late fee is added once, stays out of the balance and earns nothing", () => {
    const withFee = runLoan({ ...base, lateFee: 200_00 }, [], [], "2026-04-20");
    const without = runLoan(base, [], [], "2026-04-20");
    expect(withFee.fees).toBe(400_00);
    expect(withFee.balance).toBe(without.balance);
    expect(withFee.charges.filter((c) => c.type === "late_fee")).toHaveLength(2);
  });
  test("payments finish the oldest instalment first: fee, interest, then the loan", () => {
    const s = runLoan({ ...emiLoan, lateFee: 200_00 }, [pay("2026-03-04", 1500)], [], "2026-03-04");
    const [first, second] = s.dues;
    expect(first).toMatchObject({ paidFee: 200_00, paidInterest: 1_000_00, paidPrincipal: 300_00 });
    expect(second!.paidInterest).toBe(0);
  });
  test("a longer grace period adds every month back to the due date", () => {
    const s = runLoan({ ...base, graceDays: 60 }, [], [], "2026-04-03");
    expect(s.charges.filter((c) => c.type === "extra_interest").map((c) => c.amount)).toEqual([60_00, 60_00]);
  });
  test.each([0, 30, 60, 90])("%i grace days end at the same amounts once every grace period is over", (graceDays) => {
    const s = runLoan({ ...base, graceDays }, [], [], "2026-12-31");
    // Months added separately are rounded separately, which can differ by a paisa.
    for (const [i, amount] of [6_000_00, 6_060_00, 6_120_60, 6_181_81, 6_243_62].entries()) {
      expect(Math.abs(s.dues[i]!.interest + s.dues[i]!.extra - amount)).toBeLessThanOrEqual(1);
    }
  });
  test("interest keeps being added after the last date if money is still owed", () => {
    const short = { ...emiLoan, instalments: 1 };
    const s = runLoan(short, [], [], "2026-06-01");
    expect(s.closed).toBe(false);
    expect(s.dues.length).toBe(5);
    const done = runLoan(short, [pay("2026-06-01", s.toClose / 100)], [], "2027-01-01");
    expect(done).toMatchObject({ closed: true, balance: 0, credit: 0 });
  });
  test("an interest-free loan never grows", () => {
    expect(runLoan({ ...emiLoan, yearlyRate: 0 }, [], [], "2027-06-01").balance).toBe(1_00_000_00);
  });
});

describe("prepayment", () => {
  test("lowers interest from the next month, not the current one", () => {
    const s = runLoan(base, [pay("2026-01-15", 1_00_000, "prepayment")], [], "2026-01-20");
    expect(s.upcoming.slice(0, 2).map((r) => r.interest)).toEqual([6_000_00, 5_000_00]);
  });
  test("on the day a month starts it lowers that month", () => {
    const s = runLoan(base, [pay("2026-02-01", 6000), pay("2026-02-01", 1_00_000, "prepayment")], [], "2026-02-02");
    expect(s.upcoming[0]!.interest).toBe(5_000_00);
  });
  test("shorten keeps the instalment and ends sooner", () => {
    const s = runLoan(emiLoan, [pay("2026-01-10", 30_000, "prepayment")], [], "2026-01-10");
    expect(s.upcoming[1]!.total).toBe(8_884_88);
    expect(s.upcoming.length).toBeLessThan(12);
    expect(s.upcoming.at(-1)!.balance).toBe(0);
  });
  test("lower keeps the end date and reduces the instalment", () => {
    const s = runLoan({ ...emiLoan, prepayEffect: "lower" }, [pay("2026-01-10", 30_000, "prepayment")], [], "2026-01-10");
    expect(s.upcoming).toHaveLength(12);
    expect(s.upcoming[0]!.total).toBe(8_884_88);
    expect(s.upcoming[1]!.total).toBeLessThan(6_500_00);
    expect(s.upcoming.at(-1)!.balance).toBe(0);
  });
  test("money kept for later instalments never closes the loan or costs a charge", () => {
    const terms = { ...emiLoan, prepayCharge: 200 };
    const { toClose } = runLoan(terms, [], [], "2026-01-20");
    const s = runLoan(terms, [pay("2026-01-20", toClose / 100)], [], "2026-03-01");
    expect(s.closed).toBe(false);
    expect(s.credit).toBe(toClose - 2 * 8_884_88);
    expect(s.charges).toEqual([]);
  });
  test("money kept for later is limited to the instalments left, without the charge for closing", () => {
    const terms = { ...emiLoan, instalments: 3, prepayCharge: 200 };
    const plan = previewPlan(terms);
    const s = runLoan(terms, plan.slice(0, 2).map((r) => pay(r.dueOn, r.total / 100)), [], "2026-03-10");
    expect(mostToPay(s, "instalment")).toBe(plan[2]!.total);
    expect(s.toClose).toBeGreaterThan(plan[2]!.total);
  });
  test("the charge for paying early is written down", () => {
    const s = runLoan({ ...emiLoan, prepayCharge: 200 }, [pay("2026-01-20", 20_400, "prepayment")], [], "2026-01-20");
    expect(s.charges).toMatchObject([{ type: "prepay_charge", amount: 400_00, before: 20_000_00 }]);
  });
  test("clears what is due before lowering the loan", () => {
    const s = runLoan(base, [pay("2026-02-05", 10_000, "prepayment")], [], "2026-02-05");
    expect(s).toMatchObject({ dueNow: 0, balance: 5_96_000_00 });
  });
  test("the charge is part of the payment", () => {
    const s = runLoan({ ...base, prepayCharge: 200 }, [pay("2026-01-15", 1_02_000, "prepayment")], [], "2026-01-15");
    expect(s.balance).toBe(5_00_000_00);
  });
  test.each(["emi", "interest_only", "one_payment"] as const)("the closing amount closes a %s loan exactly", (style) => {
    for (const day of ["2026-01-20", "2026-02-01", "2026-03-15", "2026-05-01"]) {
      const terms = { ...base, style, prepayCharge: 150 };
      const { toClose } = runLoan(terms, [], [], day);
      const short = runLoan(terms, [pay(day, toClose / 100 - 0.01, "prepayment")], [], day);
      expect(short.closed).toBe(false);
      expect(runLoan(terms, [pay(day, toClose / 100, "prepayment")], [], day)).toMatchObject({ closed: true, toClose: 0, credit: 0 });
    }
  });
});

describe("changed terms", () => {
  test("the unpaid amount moves to the new terms, less anything forgiven", () => {
    const before = runLoan(base, [], [], "2026-02-10");
    const amount = amountCarriedOver(before);
    expect(amount).toBe(6_06_000_00);
    const terms = { ...emiLoan, amount: amount - 6_000_00, givenOn: "2026-02-10", firstDueOn: "2026-03-10", yearlyRate: 0, instalments: 10 };
    const change: Change = { seq: ++seq, on: "2026-02-10", terms, forgive: 6_000_00 };
    const s = runLoan(base, [], [change], "2026-02-10");
    expect(s).toMatchObject({ balance: 6_00_000_00, dueNow: 0 });
    expect(s.upcoming[0]).toMatchObject({ dueOn: "2026-03-10", total: 60_000_00 });
  });
  test("forgiving everything closes the loan", () => {
    const change: Change = { seq: ++seq, on: "2026-02-10", terms: { ...base, givenOn: "2026-02-10", firstDueOn: "2026-03-10" }, forgive: 6_06_000_00 };
    expect(runLoan(base, [], [change], "2026-12-01")).toMatchObject({ closed: true, balance: 0 });
  });
});

test("random loans and payments never lose or invent a paisa", () => {
  let random = 7;
  const next = (n: number) => { random = (random * 1103515245 + 12345) % 2147483648; return random % n; };
  for (let i = 0; i < 300; i++) {
    const terms: Terms = {
      ...base, amount: 100_00 + next(9_00_000_00), yearlyRate: next(4000), instalments: 1 + next(24), style: (["emi", "interest_only", "one_payment"] as const)[next(3)]!,
      holidayMonths: next(3), holidayInterest: next(2) === 0, prepayEffect: next(2) ? "lower" : "shorten", graceDays: next(61), compound: next(2) === 0, lateFee: next(2) * 100_00,
    };
    const payments = Array.from({ length: next(12) }, () => pay(addDays("2026-01-02", next(700)), 1 + next(50_000), next(2) ? "prepayment" : "instalment"));
    const s = runLoan(terms, payments, [], "2027-12-31");
    const paid = total(payments, (p) => p.amount);
    const owedNow = s.balance + s.fees - s.credit;
    const feesPaid = total(s.dues, (d) => d.paidFee);
    const holiday = total(s.charges.filter((c) => c.type === "holiday_interest"), (c) => c.amount);
    const unpaidInterest = total(s.dues, (d) => d.interest + d.extra - d.paidInterest - d.paidExtra);
    // One-payment loans also carry interest that has built up but is not due.
    const building = owedNow - (terms.amount + holiday + s.interestPaid + unpaidInterest + feesPaid + s.fees - paid);
    if (terms.style !== "one_payment") expect(building).toBe(0);
    else expect(building).toBeGreaterThanOrEqual(0);
    expect(Number.isSafeInteger(s.balance)).toBe(true);
    const close = runLoan(terms, [...payments, pay("2027-12-31", s.toClose / 100, "prepayment")], [], "2027-12-31");
    if (s.toClose > 0) expect(close.closed).toBe(true);
  }
});
