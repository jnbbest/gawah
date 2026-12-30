/** Payments made before a loan was written down here. Both people agree to them together with the terms. */
import { z } from "zod";
import { isDay, showDay, type Day } from "./dates";
import { runLoan, type Snapshot } from "./engine";
import { showMoney } from "./money";
import type { Terms } from "./terms";

const pastPayment = z.object({
  /** Which instalment it was entered for, counting from 1, or null for any other payment. */
  month: z.number().int().min(1).nullable(),
  paidOn: z.string().refine(isDay, "Enter the date of each payment."),
  amount: z.number().int().min(1, "Enter the amount of each payment."),
  kind: z.enum(["instalment", "prepayment"]),
});
const pastPayments = z.array(pastPayment).max(300, "Enter up to 300 earlier payments.");
export type PastPayment = z.infer<typeof pastPayment>;

type Checked = { ok: true; paid: PastPayment[]; position: Snapshot } | { ok: false; error: string };

/** Payments made before the start keep the number of the entry that accepted them, plus their place in the list. */
export const pastSeq = (accepted: number, index: number): number => Number(`${accepted}.${String(index + 1).padStart(3, "0")}`);

/** Checks the payments in date order and works out where the loan stands today. */
export function checkPast(terms: Terms, input: unknown, today: Day): Checked {
  const parsed = pastPayments.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the earlier payments." };
  const paid = parsed.data.toSorted((a, b) => (a.paidOn < b.paidOn ? -1 : a.paidOn > b.paidOn ? 1 : 0));
  const payments = paid.map((p, index) => ({ ...p, seq: pastSeq(0, index) }));
  for (const [index, { paidOn, amount }] of payments.entries()) {
    if (paidOn < terms.givenOn) return { ok: false, error: `The payment on ${showDay(paidOn)} is before the money was given.` };
    if (paidOn > today) return { ok: false, error: `The payment on ${showDay(paidOn)} is in the future.` };
    const { toClose } = runLoan(terms, payments.slice(0, index), [], paidOn);
    if (amount > toClose) {
      return { ok: false, error: `The payment on ${showDay(paidOn)} is more than the ${showMoney(toClose)} needed to close the loan that day.` };
    }
  }
  return { ok: true, paid, position: runLoan(terms, payments, [], today) };
}

/** Reads the earlier payments sent with the terms form. */
export function readPast(text: string): unknown {
  try {
    return text ? JSON.parse(text) : [];
  } catch {
    return null;
  }
}
