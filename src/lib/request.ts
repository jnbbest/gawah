import "server-only";
import { createHmac } from "node:crypto";
import { cookies, headers } from "next/headers";
import { getDb } from "@/db/client";
import { findPerson, type Person } from "./accounts";

const secure = process.env.NODE_ENV === "production";
const COOKIE = secure ? "__Host-gawah" : "gawah";

export async function setSessionCookie(token: string, expires: Date): Promise<void> {
  (await cookies()).set(COOKIE, token, { httpOnly: true, secure, sameSite: "lax", path: "/", expires });
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).set(COOKIE, "", { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 0 });
}

export async function sessionToken(): Promise<string | undefined> {
  return (await cookies()).get(COOKIE)?.value;
}

export async function currentPerson(): Promise<Person | null> {
  const token = await sessionToken();
  return token ? findPerson(await getDb(), token) : null;
}

/** A stable, unreadable label for the visitor's address, used only to limit repeated tries. */
export async function visitorKey(): Promise<string> {
  const address = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  return createHmac("sha256", process.env.SETUP_CODE ?? "gawah").update(address).digest("hex");
}
