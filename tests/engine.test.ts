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
const pay = (paidOn: string, rupees: number, kind: Payment["kind"] = "instalment", month: string | null = null): Payment => ({ seq: ++seq, paidOn, amount: Math.round(rupees * 100), kind, month });
const forMonth = (month: string, rupees: number, paidOn = month) => pay(paidOn, rupees, "instalment", month);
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
    ]);
  });
  test.each([30, 45, 60, 90])("a full instalment on the last of %i grace days never costs extra", (graceDays) => {
    const terms = { ...emiLoan, givenOn: "2026-03-01", firstDueOn: "2026-04-01", graceDays, lateFee: 500_00 };
    const plan = previewPlan(terms);
    const end = runLoan(terms, plan.map((r) => pay(addDays(r.dueOn, graceDays), r.total / 100)), [], "2028-01-01");
    expect(end).toMatchObject({ closed: true, credit: 0, charges: [] });
  });
  const real: Terms = { ...emiLoan, amount: 6_00_000_00, givenOn: "2026-07-17", firstDueOn: "2026-08-17", instalments: 80, emi: 11_000_00 };
  const realPaid = [["2026-08-17", "2026-08-17"], ["2026-10-17", "2026-10-13"], ["2026-11-17", "2026-11-20"], ["2026-12-17", "2026-12-16"]].map(([month, on]) => forMonth(month!, 11_000, on));
  test("a real case: September missed, so its interest joins the loan and later payments keep their months", () => {
    const s = runLoan(real, realPaid, [], "2026-12-30");
    expect(s).toMatchObject({ balance: 5_85_828_29, dueNow: 0, late: 0, credit: 0 });
    expect(s.charges).toMatchObject([{ type: "interest_joined", dueOn: "2026-09-17", before: 5_95_000_00, amount: 5_950_00 }]);
    expect(s.dues.map((d) => d.interest)).toEqual([6_000_00, 5_950_00, 6_009_50, 5_959_60, 5_909_19]);
    expect(s.upcoming[0]).toMatchObject({ dueOn: "2027-01-17", total: 11_000_00 });
    expect(s.upcoming.at(-1)).toMatchObject({ dueOn: "2033-05-17", total: 4_748_30, balance: 0 });
  });
  test("the last day before a month counts as missed changes nothing, whatever was paid for later months", () => {
    const before = runLoan(real, realPaid, [], "2026-10-17");
    expect(before.charges).toEqual([]);
    expect(before.dueNow).toBe(11_000_00);
    expect(runLoan(real, realPaid, [], "2026-10-18")).toMatchObject({ dueNow: 0, balance: 6_00_950_00 + 6_009_50 - 11_000_00 });
  });
  test("making up a missed month lowers the loan from that day, without a charge for paying early", () => {
    const terms = { ...real, prepayCharge: 200 };
    const s = runLoan(terms, [...realPaid, pay("2026-12-20", 11_000, "prepayment")], [], "2026-12-30");
    expect(s.balance).toBe(5_85_828_29 - 11_000_00);
    expect(s.charges.filter((c) => c.type === "prepay_charge")).toEqual([]);
    const more = runLoan(terms, [...realPaid, pay("2026-12-20", 21_200, "prepayment")], [], "2026-12-30");
    expect(more.charges.find((c) => c.type === "prepay_charge")).toMatchObject({ amount: 200_00, before: 10_000_00 });
  });
  test("the agreed example: part of the interest unpaid", () => {
    const s = runLoan(base, [pay("2026-02-01", 5000)], [], "2026-03-04");
    expect(s.charges).toMatchObject([{ type: "interest_joined", amount: 1_000_00, before: 6_00_000_00 }]);
    expect(s.dues.find((d) => d.dueOn === "2026-03-01")!.interest).toBe(6_010_00);
    expect(s).toMatchObject({ dueNow: 6_010_00, balance: 6_01_000_00 + 6_010_00 });
  });
  test("the agreed example: nothing paid for three months", () => {
    const s = runLoan(base, [], [], "2026-05-02");
    expect(s.dues.slice(0, 3).map((d) => d.interest)).toEqual([6_000_00, 6_060_00, 6_120_60]);
    expect(s.charges.map((c) => c.before + c.amount)).toEqual([6_06_000_00, 6_12_060_00, 6_18_180_60]);
    expect(s.dueNow).toBe(6_181_81);
  });
  test("without compounding, unpaid interest stays due and earns nothing, but the loan part still does", () => {
    const s = runLoan({ ...base, compound: false }, [], [], "2026-05-02");
    expect(s.dues.map((d) => d.interest)).toEqual(Array(4).fill(6_000_00));
    expect(s).toMatchObject({ charges: [], dueNow: 24_000_00, late: 18_000_00 });
    const simple = runLoan({ ...emiLoan, compound: false }, [], [], "2026-03-04");
    expect(simple.dues.map((d) => d.interest)).toEqual([1_000_00, 1_000_00]);
    const joined = runLoan(emiLoan, [], [], "2026-03-04");
    expect(joined.dues.map((d) => d.interest)).toEqual([1_000_00, 1_010_00]);
  });
  test("an overdue balance equals the same loan worked out month by month", () => {
    // Independent check: the whole balance simply grows by 1% a month when nothing is paid.
    let balance = 1_00_000_00;
    for (let i = 0; i < 6; i++) balance += Math.round(balance / 100);
    expect(runLoan({ ...emiLoan, graceDays: 0 }, [], [], "2026-07-02").balance).toBe(balance);
  });
  test("an EMI too small to ever repay after a missed month leaves the rest for the original last date", () => {
    const terms = { ...emiLoan, yearlyRate: 3600, instalments: 360 };
    const s = runLoan(terms, [], [], "2026-03-10");
    expect(s.upcoming).toHaveLength(358);
    expect(s.upcoming.at(-1)!.balance).toBe(0);
  });
  test("a late fee is added once, stays out of the balance and earns nothing", () => {
    const withFee = runLoan({ ...base, lateFee: 200_00 }, [], [], "2026-04-20");
    const without = runLoan(base, [], [], "2026-04-20");
    expect(withFee.fees).toBe(400_00);
    expect(withFee.balance).toBe(without.balance);
    expect(withFee.dueNow).toBe(without.dueNow + 400_00);
    expect(withFee.charges.filter((c) => c.type === "late_fee")).toHaveLength(2);
  });
  test("a payment for no month in particular covers the oldest open instalment, then the next, and late fees last", () => {
    const terms = { ...emiLoan, graceDays: 60, lateFee: 200_00 };
    const s = runLoan(terms, [pay("2026-03-04", 10_000)], [], "2026-03-04");
    expect(s.dues.map((d) => d.paidInterest + d.paidPrincipal)).toEqual([8_884_88, 1_115_12]);
    // February was missed and has a fee. March's money still pays March in full, so March is not missed too.
    const paid = [forMonth("2026-03-01", 8884.88, "2026-03-20")];
    const later = runLoan({ ...emiLoan, lateFee: 200_00 }, paid, [], "2026-05-02");
    expect(later.fees).toBe(400_00);
    expect(later.dues.map((d) => d.fee)).toEqual([200_00, 0, 200_00, 0]);
    expect(runLoan({ ...emiLoan, lateFee: 200_00 }, [...paid, pay("2026-03-25", 200)], [], "2026-03-30").fees).toBe(0);
  });
  test("a payment for a later month waits for it, even while an earlier month is open", () => {
    const early = runLoan(emiLoan, [forMonth("2026-03-01", 8884.88, "2026-02-20")], [], "2026-02-25");
    expect(early).toMatchObject({ dueNow: 8_884_88, credit: 8_884_88 });
    const s = runLoan(emiLoan, [forMonth("2026-03-01", 8884.88, "2026-02-20")], [], "2026-03-10");
    expect(s).toMatchObject({ dueNow: 0, credit: 0 });
    expect(s.dues.map((d) => d.missedPrincipal + d.missedInterest)).toEqual([8_884_88, 0]);
  });
  test("money beyond the chosen month goes to the other open month, then to the next", () => {
    const s = runLoan({ ...emiLoan, graceDays: 60 }, [forMonth("2026-03-01", 20_000, "2026-03-05")], [], "2026-03-05");
    expect(s).toMatchObject({ dueNow: 0, credit: 20_000_00 - 2 * 8_884_88 });
  });
  test.each([0, 30, 60, 90])("%i grace days end at the same loan once every grace period is over", (graceDays) => {
    const s = runLoan({ ...base, graceDays }, [], [], "2026-12-31");
    expect(s.dues.slice(0, 5).map((d) => d.interest)).toEqual([6_000_00, 6_060_00, 6_120_60, 6_181_81, 6_243_62]);
  });
  test("once the last date is missed, everything is due and earns interest each month until it is paid", () => {
    const short = { ...emiLoan, instalments: 1 };
    const s = runLoan(short, [], [], "2026-06-01");
    // 1,01,000 on 1 February, then four months at 1%.
    const owed = [1, 2, 3, 4].reduce((b) => b + Math.round(b / 100), 1_01_000_00);
    expect(s).toMatchObject({ closed: false, pastEnd: true, balance: owed, dueNow: owed, late: owed, toClose: owed, upcoming: [] });
    const half = runLoan(short, [pay("2026-06-01", 50_000)], [], "2026-07-01");
    expect(half.dueNow).toBe(owed - 50_000_00 + Math.round((owed - 50_000_00) / 100));
    expect(runLoan(short, [pay("2026-06-01", s.toClose / 100)], [], "2027-01-01")).toMatchObject({ closed: true, balance: 0, credit: 0 });
    const simple = runLoan({ ...short, compound: false }, [], [], "2026-06-01");
    expect(simple.balance).toBe(1_05_000_00);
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

let random = 7;
const next = (n: number) => { random = (random * 1103515245 + 12345) % 2147483648; return random % n; };

test("random loans and payments never lose or invent a paisa", () => {
  for (let i = 0; i < 600; i++) {
    const terms: Terms = {
      ...base, amount: 100_00 + next(9_00_000_00), yearlyRate: next(4000), instalments: 1 + next(24), style: (["emi", "interest_only", "one_payment"] as const)[next(3)]!,
      holidayMonths: next(3), holidayInterest: next(2) === 0, prepayEffect: next(2) ? "lower" : "shorten", graceDays: next(91), compound: next(2) === 0, lateFee: next(2) * 100_00,
    };
    const payments = Array.from({ length: next(12) }, () => {
      const paidOn = addDays("2026-01-02", next(700));
      return pay(paidOn, 1 + next(50_000), next(3) ? "instalment" : "prepayment", next(2) ? addMonths("2026-02-01", next(24)) : null);
    });
    const s = runLoan(terms, payments, [], "2027-12-31");
    const added = total(s.charges.filter((c) => ["holiday_interest", "interest_joined"].includes(c.type) || (terms.compound && c.type === "extra_interest")), (c) => c.amount);
    const unpaidInterest = total(s.dues, (d) => d.interest - d.paidInterest - (d.isLate ? d.missedInterest : 0));
    // One-payment loans also carry interest that has built up but is not due.
    const building = s.balance + s.fees - s.credit - (terms.amount + added + s.interestPaid + unpaidInterest + total(s.dues, (d) => d.fee) - total(payments, (p) => p.amount));
    if (terms.style !== "one_payment") expect(building).toBe(0);
    else expect(building).toBeGreaterThanOrEqual(0);
    expect(Number.isSafeInteger(s.balance)).toBe(true);
    if (s.pastEnd) expect(s.dueNow).toBe(s.balance + s.fees);
    const close = runLoan(terms, [...payments, pay("2027-12-31", s.toClose / 100, "prepayment")], [], "2027-12-31");
    if (s.toClose > 0) expect(close).toMatchObject({ closed: true, toClose: 0 });
  }
});

test("random missed and part-paid months match a loan worked out by hand, month by month", () => {
  for (let i = 0; i < 1500; i++) {
    const instalments = 6 + next(90);
    const draft: Terms = { ...emiLoan, amount: 10_000_00 + next(20_00_000_00), yearlyRate: next(3000), instalments, graceDays: next(91) };
    const terms = { ...draft, emi: planEmi(draft) };
    const count = 1 + next(instalments - 3);
    let loan = terms.amount;
    const payments: Payment[] = [];
    for (let m = 0; m < count; m++) {
      const dueOn = addMonths(terms.firstDueOn, m);
      const interest = Math.round((loan * terms.yearlyRate) / 12_00_00);
      const instalment = Math.max(terms.emi, interest);
      const paid = [instalment, instalment, 0, next(instalment)][next(4)]!;
      if (paid) payments.push(forMonth(dueOn, paid / 100, addDays(dueOn, next(terms.graceDays + 1))));
      loan += interest - paid;
    }
    const s = runLoan(terms, payments, [], addMonths(terms.firstDueOn, count - 1 + 5));
    const settled = s.dues[count - 1]!;
    // Undo what happened after the last month that was paid or missed.
    const after = s.dues[count];
    const start = after ? after.interest : null;
    expect(settled.isLate || settled.settledOn !== null).toBe(true);
    if (start !== null) expect(start).toBe(Math.round((loan * terms.yearlyRate) / 12_00_00));
  }
});
