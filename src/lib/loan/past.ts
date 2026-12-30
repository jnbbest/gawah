/** Payments made before a loan was written down here. Both people agree to them together with the terms. */
import { z } from "zod";
import { isDay, showDay, type Day } from "./dates";
import { firstTooLarge, instalmentDate, runLoan, type Payment, type Snapshot } from "./engine";
import { showMoney } from "./money";
import type { Terms } from "./terms";

const pastPayment = z.object({
  /** Which instalment it was entered for, counting from 1, or null for any other payment. */
  month: z.number().int().min(1).nullable(),
  paidOn: z.string().refine(isDay, "Enter the date of each payment."),
  amount: z.number().int().min(1, "Enter the amount of each payment."),
  kind: z.enum(["instalment", "prepayment"]),
});
const pastPayments = z.array(pastPayment, "The earlier payments could not be read. Reload the page and enter them again.").max(300, "Enter up to 300 earlier payments.");
export type PastPayment = z.infer<typeof pastPayment>;

type Checked = { ok: true; paid: PastPayment[]; position: Snapshot } | { ok: false; error: string };

/** Payments made before the start keep the number of the entry that accepted them, plus their place in the list. */
export const pastSeq = (accepted: number, index: number): number => Number(`${accepted}.${String(index + 1).padStart(3, "0")}`);

/** The same payments with the due date of the instalment each was entered for. */
export const asPayments = (terms: Terms, paid: PastPayment[], accepted: number): Payment[] =>
  paid.map(({ month, paidOn, amount, kind }, index) => ({
    seq: pastSeq(accepted, index), paidOn, amount, kind, month: month === null ? null : instalmentDate(terms, month),
  }));

/** Checks the payments in date order and works out where the loan stands today. */
export function checkPast(terms: Terms, input: unknown, today: Day): Checked {
  const parsed = pastPayments.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the earlier payments." };
  const paid = parsed.data.toSorted((a, b) => (a.paidOn < b.paidOn ? -1 : a.paidOn > b.paidOn ? 1 : 0));
  const payments = asPayments(terms, paid, 0);
  const early = paid.find((p) => p.paidOn < terms.givenOn);
  if (early) return { ok: false, error: `The payment on ${showDay(early.paidOn)} is before the money was given.` };
  const future = paid.find((p) => p.paidOn > today);
  if (future) return { ok: false, error: `The payment on ${showDay(future.paidOn)} is in the future.` };
  const large = firstTooLarge(terms, payments, today);
  if (large) {
    const { payment, most } = large;
    return {
      ok: false,
      error: most === 0
        ? `The loan was already fully paid before the payment on ${showDay(payment.paidOn)}.`
        : `The payment on ${showDay(payment.paidOn)} is more than the ${showMoney(most)} the loan could take that day.`,
    };
  }
  return { ok: true, paid, position: runLoan(terms, payments, [], today) };
}

/** Reads the earlier payments sent with the terms form. */
export function readPast(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
