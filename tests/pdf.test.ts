import { expect, test } from "vitest";
import { createLender } from "@/lib/accounts";
import { readHistory, record } from "@/lib/history";
import { openBooks } from "@/lib/loan/book";
import { historyPdf, pieces } from "@/lib/pdf";
import { CODE, freshDb, LENDER } from "./helpers";

test("a long history with names in Indian scripts still makes a PDF", async () => {
  const db = await freshDb();
  await createLender(db, LENDER, CODE, "a");
  const [first] = await readHistory(db);
  const names = ["आशा", "রবি", "રવિ", "ਰਵੀ", "ರವಿ", "രവി", "ରବି", "ரவி", "రవి", "روی"];
  await db.transaction(async (tx) => {
    for (const name of names) await record(tx, { id: first!.actorId, name }, "account.signed_in");
  });
  const real = await readHistory(db);
  const long = Array.from({ length: 600 }, (_, i) => ({ ...real[i % real.length]!, seq: i + 1 }));
  const pdf = await historyPdf([], long, openBooks(real), "2026-12-30");
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
});

test("long text is shared between rows without losing anything", () => {
  const notes = Array.from({ length: 200 }, (_, i) => `line ${i + 1}`).join("\n");
  const words = Array.from({ length: 300 }, (_, i) => `₹${i} on 1 Jan`).join(", ");
  for (const text of [notes, words, "x".repeat(1000)]) {
    expect(pieces(text).join("").replace(/\s/g, "")).toBe(text.replace(/\s/g, ""));
    expect(Math.max(...pieces(text).map((p) => p.length))).toBeLessThanOrEqual(600);
  }
  expect(pieces("paid 👍🏽 ok")).toEqual(["paid [emoji] ok"]);
});
