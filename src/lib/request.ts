import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { findPerson, type Person, type Role } from "./accounts";
import { KNOWN_DEVICE } from "./attempts";

const secure = process.env.NODE_ENV === "production";
const COOKIE = secure ? "__Host-gawah" : "gawah";
const DEVICE_COOKIE = `${COOKIE}-device`;

const sign = (text: string) => createHmac("sha256", process.env.SETUP_CODE ?? "gawah").update(text).digest("hex");

export async function setSessionCookie(token: string, expires: Date, role: Role): Promise<void> {
  const jar = await cookies();
  jar.set(COOKIE, token, { httpOnly: true, secure, sameSite: "lax", path: "/", expires });
  if (!(await knownDevice(role))) {
    const id = randomBytes(16).toString("hex");
    jar.set(DEVICE_COOKIE, `${role}.${id}.${sign(`device:${role}:${id}`)}`, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 365 * 24 * 60 * 60 });
  }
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

/** The id of a device where this same person has signed in before. Only this server can make a valid one. */
async function knownDevice(role: Role): Promise<string | null> {
  const [owner, id = "", signature = ""] = ((await cookies()).get(DEVICE_COOKIE)?.value ?? "").split(".");
  if (owner !== role) return null;
  const expected = Buffer.from(sign(`device:${role}:${id}`));
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected) ? id : null;
}

/** A stable, unreadable label for the visitor's address, used only to limit repeated tries. */
export async function visitorKey(role?: Role): Promise<string> {
  const device = role && (await knownDevice(role));
  if (device) return `${KNOWN_DEVICE}${device}`;
  const address = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  return sign(address);
}

/** The address people use to open this copy, for links they send each other. */
export async function siteAddress(): Promise<string> {
  const list = await headers();
  const host = list.get("x-forwarded-host") ?? list.get("host") ?? "localhost:3000";
  const protocol = list.get("x-forwarded-proto")?.split(",")[0] ?? (secure ? "https" : "http");
  return `${protocol}://${host}`;
}

/** For pages that only the lender and borrower may see. */
export async function requirePerson(): Promise<Person> {
  const person = await currentPerson();
  if (!person) redirect("/sign-in");
  return person;
}
