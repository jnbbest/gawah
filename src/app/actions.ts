"use server";

import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { createLender, signIn, signOut, type Result } from "@/lib/accounts";
import { clearSessionCookie, sessionToken, setSessionCookie, visitorKey } from "@/lib/request";

export type FormState = { error: string } | null;

const text = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === "string" ? value : "";
};

async function finish(run: () => Promise<Result>): Promise<FormState> {
  let result: Result;
  try {
    result = await run();
  } catch (error) {
    console.error(error);
    return { error: "Gawah could not reach its records. Please try again in a moment." };
  }
  if (!result.ok) return { error: result.error };
  await setSessionCookie(result.token, result.expiresAt);
  redirect("/");
}

export async function setupAction(_: FormState, form: FormData): Promise<FormState> {
  const input = { setupCode: text(form, "setupCode"), name: text(form, "name"), password: text(form, "password") };
  return finish(async () => createLender(await getDb(), input, process.env.SETUP_CODE, await visitorKey()));
}

export async function signInAction(_: FormState, form: FormData): Promise<FormState> {
  // Only the lender has an account until invites arrive in Stage 1.2.
  const input = { role: "lender" as const, password: text(form, "password") };
  return finish(async () => signIn(await getDb(), input, await visitorKey()));
}

export async function signOutAction(): Promise<void> {
  const token = await sessionToken();
  if (token) await signOut(await getDb(), token);
  await clearSessionCookie();
  redirect("/sign-in");
}
