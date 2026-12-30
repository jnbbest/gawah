import { plainDigits, readMoney, readPercent, showMoney, type Paise } from "./money";
import { isDay, todayInIndia } from "./dates";
import { monthsForEmi, planEmi } from "./engine";
import { newLoanProblem, termsSchema, type Terms } from "./terms";

type Read = { ok: true; terms: Terms; forgive: Paise } | { ok: false; error: string };

/** Turns the terms form into terms. Used for the live preview and again on the server. */
export function readTermsForm(form: FormData, fixed?: { amount: Paise; givenOn: string }, today = todayInIndia()): Read {
  const text = (key: string) => String(form.get(key) ?? "").replaceAll("\0", "").trim();
  const whole = (key: string) => (/^\d{1,4}$/.test(plainDigits(text(key))) ? Number(plainDigits(text(key))) : null);
  const problem = (error: string): Read => ({ ok: false, error });

  const amount = fixed ? fixed.amount : readMoney(text("amount"));
  const givenOn = fixed ? fixed.givenOn : text("givenOn");
  const yearlyRate = readPercent(text("yearlyRate"));
  // The months follow from the EMI when they chose the EMI themselves.
  const choseEmi = text("style") === "emi" && text("choseEmi") === "yes";
  const instalments = choseEmi ? 1 : whole("instalments");
  const holidayMonths = whole("holidayMonths");
  const graceDays = whole("graceDays");
  const lateFee = readMoney(text("lateFee"));
  const prepayCharge = readPercent(text("prepayCharge"));
  const forgive = fixed ? readMoney(text("forgive")) : 0;

  if (amount === null) return problem("Enter the loan amount, for example 1,00,000.");
  if (!givenOn) return problem("Enter the date the money is given.");
  const limit = !fixed && (isDay(givenOn) ? newLoanProblem({ amount, givenOn }, today) : "Enter the date the money is given.");
  if (limit) return problem(limit);
  if (!text("firstDueOn")) return problem("Enter the first monthly date.");
  if (instalments === null) return problem("Enter the number of months, for example 12.");
  if (yearlyRate === null) return problem("Enter the yearly interest rate, for example 12. Use 0 for no interest.");
  if (holidayMonths === null) return problem("Enter the number of holiday months. Use 0 for none.");
  if (graceDays === null) return problem("Enter the grace days, for example 30.");
  if (lateFee === null) return problem("Enter the late fee. Use 0 for none.");
  if (prepayCharge === null) return problem("Enter the prepayment charge. Use 0 for none.");
  if (forgive === null) return problem("Enter the amount to forgive. Use 0 for none.");

  const terms: Terms = {
    amount: amount - forgive, givenOn, firstDueOn: text("firstDueOn"), instalments, yearlyRate,
    style: text("style") as Terms["style"], holidayMonths, holidayInterest: text("holidayInterest") !== "no",
    prepayEffect: text("prepayEffect") as Terms["prepayEffect"], prepayCharge,
    graceDays, compound: text("compound") !== "no", lateFee, notes: text("notes"),
  };
  if (!choseEmi || terms.amount <= 0) return { ok: true, forgive, terms };

  const emi = readMoney(text("emi"));
  if (!emi) return problem("Enter the monthly EMI, for example 10,000.");
  const checked = termsSchema.safeParse(terms);
  if (!checked.success) return problem(checked.error.issues[0]?.message ?? "Check the terms.");
  const months = monthsForEmi(terms, emi);
  if (months === null) {
    const least = planEmi({ ...terms, instalments: 360 });
    return problem(`That EMI is too small to repay the loan within 360 months. It must be at least ${showMoney(least)}.`);
  }
  // An EMI that covers the whole loan is just one payment.
  return { ok: true, forgive, terms: months === 1 ? terms : { ...terms, instalments: months, emi } };
}
