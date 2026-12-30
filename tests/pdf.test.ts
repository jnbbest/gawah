import { expect, test } from "vitest";
import { createLender } from "@/lib/accounts";
import { readHistory, record } from "@/lib/history";
import { openBook } from "@/lib/loan/book";
import { historyPdf } from "@/lib/pdf";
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
  const pdf = await historyPdf([], long, openBook(real), "2026-12-30");
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
});
