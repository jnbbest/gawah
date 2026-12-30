import { z } from "zod";
import { addMonths, daysBetween, isDay, type Day } from "./dates";
import { showMoney } from "./money";

const day = z.string().refine(isDay, "Enter a valid date.");
export const MAX_AMOUNT = 10_00_00_000_00; // ₹10 crore, in paise

/** Limits for a new loan. A running loan may grow past the amount when its terms change. */
export function newLoanProblem({ amount, givenOn }: Pick<Terms, "amount" | "givenOn">, today: Day): string | null {
  if (amount > MAX_AMOUNT) return `The amount can be up to ${showMoney(MAX_AMOUNT)}.`;
  if (givenOn < addMonths(today, -120) || givenOn > addMonths(today, 12)) {
    return "The date the money is given must be within the last 10 years or the next year. Check that the year has 4 digits.";
  }
  return null;
}

export const termsSchema = z
  .object({
    amount: z.number().int().min(100_00, `The amount must be at least ${showMoney(100_00)}.`).max(MAX_AMOUNT * 10, `The amount can be up to ${showMoney(MAX_AMOUNT * 10)}.`),
    givenOn: day,
    /** The first monthly date. Holiday months, if any, start from here. */
    firstDueOn: day,
    instalments: z.number().int().min(1, "The number of months must be at least 1.").max(360, "Use 360 months or fewer."),
    /** The monthly payment they agreed, if they chose it themselves. The last payment is whatever is left. */
    emi: z.number().int().min(1).optional(),
    /** Yearly rate in hundredths of a percent: 1200 is 12%. */
    yearlyRate: z.number().int().min(0).max(100_00, "The yearly interest rate can be up to 100%."),
    style: z.enum(["emi", "interest_only", "one_payment"]),
    holidayMonths: z.number().int().min(0).max(60, "Use 60 holiday months or fewer."),
    holidayInterest: z.boolean(),
    prepayEffect: z.enum(["shorten", "lower"]),
    /** Share of the prepaid amount, in hundredths of a percent. */
    prepayCharge: z.number().int().min(0).max(10_00, "The prepayment charge can be up to 10%."),
    graceDays: z.number().int().min(0).max(90, "Use 90 grace days or fewer."),
    compound: z.boolean(),
    lateFee: z.number().int().min(0).max(1_00_000_00, `The late fee can be up to ${showMoney(1_00_000_00)}.`),
    notes: z.string().trim().max(1000, "Keep the notes under 1,000 characters."),
  })
  .superRefine((terms, issues) => {
    if (!isDay(terms.givenOn) || !isDay(terms.firstDueOn)) return;
    const gap = daysBetween(terms.givenOn, terms.firstDueOn);
    if (gap < 1 || gap > 45) {
      issues.addIssue({
        code: "custom",
        path: ["firstDueOn"],
        message: "The first monthly date must be 1 to 45 days after the money is given. To start later, add holiday months.",
      });
    }
  });

export type Terms = z.infer<typeof termsSchema>;

export const STYLE_NAMES: Record<Terms["style"], string> = {
  emi: "Equal monthly instalments (EMI)",
  interest_only: "Interest each month, full amount at the end",
  one_payment: "Everything in one payment at the end",
};
