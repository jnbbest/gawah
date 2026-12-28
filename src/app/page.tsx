import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { findBrokenEntry, readHistory } from "@/lib/history";
import { currentPerson } from "@/lib/request";
import { signOutAction } from "./actions";

const LABELS: Record<string, string> = {
  "account.created": "created the lender account",
  "account.signed_in": "signed in",
  "account.signed_out": "signed out",
};

const when = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

export default async function HomePage() {
  const person = await currentPerson();
  if (!person) redirect("/sign-in");

  const entries = await readHistory(await getDb());
  const broken = findBrokenEntry(entries);

  return (
    <>
      <h1 className="text-3xl font-semibold">Hello, {person.name}</h1>
      <p className="mt-2 text-muted">You are the lender. No loan has been added yet.</p>

      <section className="mt-10">
        <h2 className="text-xl font-semibold">History</h2>
        <p className={broken === null ? "mt-1 text-sm text-muted" : "mt-1 text-sm text-alert"}>
          {broken === null
            ? "Every entry matches the one before it."
            : `Entry ${broken} does not match. The records may have been changed outside Gawah.`}
        </p>
        <ol className="mt-4 divide-y divide-line border-y border-line">
          {entries.toReversed().map((entry) => (
            <li key={entry.seq} className="py-3">
              <p><span className="font-medium">{entry.actorName}</span> {LABELS[entry.action] ?? entry.action}</p>
              <time className="text-sm text-muted" dateTime={entry.at.toISOString()}>{when.format(entry.at)} IST</time>
            </li>
          ))}
        </ol>
      </section>

      <form action={signOutAction} className="mt-10">
        <button className="cursor-pointer font-medium text-leaf underline">Sign out</button>
      </form>
    </>
  );
}
