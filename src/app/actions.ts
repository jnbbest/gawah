"use server";

import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { createLender, signIn, signOut, type Person, type Result } from "@/lib/accounts";
import { acceptInvite, cancelReset, createInvite, createReset, recoverLender, useReset, type LinkResult } from "@/lib/links";
import { acceptTerms, answerChange, answerPayment, dropTerms, markPayment, openLoans, proposeChange, proposeTerms, startsOn, type Outcome } from "@/lib/loan/actions";
import { positionOn } from "@/lib/loan/book";
import { todayInIndia } from "@/lib/loan/dates";
import { amountCarriedOver } from "@/lib/loan/engine";
import { readTermsForm } from "@/lib/loan/form";
import { readPast } from "@/lib/loan/past";
import { readMoney } from "@/lib/loan/money";
import { clearSessionCookie, currentPerson, sessionToken, setSessionCookie, siteAddress, visitorKey } from "@/lib/request";

export type FormState = { error: string; ask?: string } | null;
export type LinkState = { url: string } | { error: string } | null;

const UNREACHABLE = "Gawah could not reach its records. Please try again in a moment.";

const text = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === "string" ? value : "";
};
// Payments listed when the loan started have numbers such as 7.012.
const entryNumber = (form: FormData, key: string) => (/^\d{1,9}(\.\d{1,3})?$/.test(text(form, key)) ? Number(text(form, key)) : -1);

const loanNumber = (form: FormData) => (/^\d{1,6}$/.test(text(form, "loan")) ? Number(text(form, "loan")) : -1);
/** The page of the loan the form was about. It leads to the front page if there is only one loan. */
const loanPage = (form: FormData) => (loanNumber(form) > 0 ? `/loan/${loanNumber(form)}` : "/");

/** For actions that end with the person signed in. */
async function enter(run: () => Promise<Result>): Promise<FormState> {
  let result: Result;
  try {
    result = await run();
  } catch (error) {
    console.error(error);
    return { error: UNREACHABLE };
  }
  if (!result.ok) return { error: result.error };
  await setSessionCookie(result.token, result.expiresAt, result.role);
  redirect("/");
}

/** For actions that need someone signed in. The database checks what each person may do. */
async function change(run: (person: Person) => Promise<Outcome>, next = "/"): Promise<FormState> {
  let outcome: Outcome;
  let person: Person | null;
  try {
    person = await currentPerson();
    outcome = person ? await run(person) : { ok: true };
  } catch (error) {
    console.error(error);
    return { error: UNREACHABLE };
  }
  if (!person) redirect("/sign-in");
  if (!outcome.ok) return { error: outcome.error, ask: outcome.ask };
  redirect(next);
}

async function makeLink(path: string, run: (person: Person) => Promise<LinkResult>): Promise<LinkState> {
  try {
    const person = await currentPerson();
    if (!person) return { error: "Please sign in again." };
    const result = await run(person);
    return result.ok ? { url: `${await siteAddress()}/${path}/${result.token}` } : { error: result.error };
  } catch (error) {
    console.error(error);
    return { error: UNREACHABLE };
  }
}

export async function setupAction(_: FormState, form: FormData): Promise<FormState> {
  const input = { setupCode: text(form, "setupCode"), name: text(form, "name"), password: text(form, "password") };
  return enter(async () => createLender(await getDb(), input, process.env.SETUP_CODE, await visitorKey()));
}

export async function signInAction(_: FormState, form: FormData): Promise<FormState> {
  const role = text(form, "role") === "borrower" ? "borrower" : "lender";
  return enter(async () => signIn(await getDb(), { role, password: text(form, "password") }, await visitorKey(role)));
}

export async function joinAction(token: string, _: FormState, form: FormData): Promise<FormState> {
  const input = { name: text(form, "name"), password: text(form, "password") };
  return enter(async () => acceptInvite(await getDb(), token, input));
}

export async function resetAction(token: string, _: FormState, form: FormData): Promise<FormState> {
  return enter(async () => useReset(await getDb(), token, text(form, "password")));
}

export async function recoverAction(_: FormState, form: FormData): Promise<FormState> {
  const input = { setupCode: text(form, "setupCode"), password: text(form, "password") };
  return enter(async () => recoverLender(await getDb(), input, process.env.SETUP_CODE, await visitorKey()));
}

export async function signOutAction(): Promise<void> {
  const token = await sessionToken();
  // Forget it on this device first, so signing out works even while the database cannot be reached.
  await clearSessionCookie();
  try {
    if (token) await signOut(await getDb(), token);
  } catch (error) {
    console.error(error);
  }
  redirect("/sign-in");
}

export async function inviteLinkAction(): Promise<LinkState> {
  return makeLink("invite", async (person) => createInvite(await getDb(), person));
}

export async function resetLinkAction(): Promise<LinkState> {
  return makeLink("reset", async (person) => createReset(await getDb(), person));
}

export async function cancelResetAction(): Promise<FormState> {
  return change(async (person) => {
    await cancelReset(await getDb(), person);
    return { ok: true };
  });
}

export async function proposeTermsAction(_: FormState, form: FormData): Promise<FormState> {
  const read = readTermsForm(form);
  if (!read.ok) return { error: read.error };
  const seen = text(form, "seen") === "" ? null : entryNumber(form, "seen");
  // An older loan must say what was paid, even if that is nothing. Silence would wipe the list.
  const paid = read.terms.givenOn < todayInIndia() ? readPast(text(form, "paid")) : [];
  return change(async (person) => proposeTerms(await getDb(), person, loanNumber(form), read.terms, seen, undefined, paid, text(form, "name")), loanPage(form));
}

export async function acceptTermsAction(_: FormState, form: FormData): Promise<FormState> {
  return change(async (person) => acceptTerms(await getDb(), person, loanNumber(form), entryNumber(form, "proposal")), loanPage(form));
}

export async function dropTermsAction(_: FormState, form: FormData): Promise<FormState> {
  return change(async (person) => dropTerms(await getDb(), person, loanNumber(form), entryNumber(form, "proposal")));
}

export async function markPaymentAction(_: FormState, form: FormData): Promise<FormState> {
  const amount = readMoney(text(form, "amount"));
  if (amount === null) return { error: "Enter the amount, for example 5000." };
  const what = text(form, "for");
  const kind = what === "lower" ? "prepayment" : "instalment";
  const month = kind === "instalment" && what ? what : null;
  return change(async (person) => markPayment(await getDb(), person, loanNumber(form), { amount, kind, month, paidOn: text(form, "paidOn"), note: text(form, "note") }, undefined, text(form, "sure") === "on"), loanPage(form));
}

const ANSWERS = ["confirm", "reject", "withdraw", "ask_cancel", "agree_cancel", "refuse_cancel"] as const;

export async function answerPaymentAction(_: FormState, form: FormData): Promise<FormState> {
  const answer = ANSWERS.find((a) => a === text(form, "answer"));
  if (!answer) return { error: "Please choose an answer." };
  return change(async (person) => answerPayment(await getDb(), person, loanNumber(form), entryNumber(form, "payment"), answer, text(form, "reason")), loanPage(form));
}

export async function proposeChangeAction(_: FormState, form: FormData): Promise<FormState> {
  return change(async (person) => {
    const db = await getDb();
    const today = todayInIndia();
    const book = (await openLoans(db, today)).books.find((b) => b.number === loanNumber(form));
    const position = book && positionOn(book, today);
    if (!position) return { ok: false, error: "The loan has not started yet." };
    const read = readTermsForm(form, { amount: amountCarriedOver(position), givenOn: startsOn(today, position.terms) });
    if (!read.ok) return read;
    return proposeChange(db, person, loanNumber(form), read.terms, read.forgive, today, text(form, "convert") === "yes");
  }, loanPage(form));
}

export async function answerChangeAction(_: FormState, form: FormData): Promise<FormState> {
  const answer = (["accept", "decline", "withdraw"] as const).find((a) => a === text(form, "answer"));
  if (!answer) return { error: "Please choose an answer." };
  return change(async (person) => answerChange(await getDb(), person, loanNumber(form), entryNumber(form, "proposal"), answer), loanPage(form));
}
