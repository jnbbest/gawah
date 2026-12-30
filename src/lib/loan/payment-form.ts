/** Reads the payment forms. The live site and the demo both use these. */
import type { Answer, PaymentInput } from "./decide";
import { readMoney } from "./money";

export const text = (form: FormData, key: string): string => {
  const value = form.get(key);
  return typeof value === "string" ? value : "";
};
// Payments listed when the loan started have numbers such as 7.012.
export const entryNumber = (form: FormData, key: string): number => (/^\d{1,9}(\.\d{1,3})?$/.test(text(form, key)) ? Number(text(form, key)) : -1);

type Read<T> = ({ ok: true } & T) | { ok: false; error: string };

export function readPayment(form: FormData): Read<{ payment: PaymentInput; sure: boolean }> {
  const amount = readMoney(text(form, "amount"));
  if (amount === null) return { ok: false, error: "Enter the amount, for example 5000." };
  const what = text(form, "for");
  const kind = what === "lower" ? "prepayment" : "instalment";
  const month = kind === "instalment" && what ? what : null;
  return { ok: true, payment: { amount, kind, month, paidOn: text(form, "paidOn"), note: text(form, "note") }, sure: text(form, "sure") === "on" };
}

const ANSWERS: Answer[] = ["confirm", "reject", "withdraw", "ask_cancel", "agree_cancel", "refuse_cancel"];

export function readAnswer(form: FormData): Read<{ seq: number; answer: Answer; reason: string }> {
  const answer = ANSWERS.find((a) => a === text(form, "answer"));
  if (!answer) return { ok: false, error: "Please choose an answer." };
  return { ok: true, seq: entryNumber(form, "payment"), answer, reason: text(form, "reason") };
}
