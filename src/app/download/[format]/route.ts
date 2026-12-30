import { getDb } from "@/db/client";
import { bothPeople, type Person } from "@/lib/accounts";
import { dataFile, noteDownload } from "@/lib/download";
import { openLoans } from "@/lib/loan/actions";
import { todayInIndia } from "@/lib/loan/dates";
import { historyPdf } from "@/lib/pdf";
import { currentPerson } from "@/lib/request";

export async function GET(request: Request, { params }: { params: Promise<{ format: string }> }) {
  const { format } = await params;
  if (format !== "pdf" && format !== "json") return new Response("Not found", { status: 404 });
  const person = await currentPerson();
  if (!person) return Response.redirect(new URL("/sign-in", request.url), 303);

  const db = await getDb();
  const today = todayInIndia();
  const { entries, books } = await openLoans(db, today);
  const { lender, borrower } = await bothPeople(db);
  const people = [lender, borrower].filter((p): p is Person => Boolean(p));

  const body = format === "json"
    ? JSON.stringify(dataFile(people, entries, books, today), null, 2)
    : new Uint8Array(await historyPdf(people, entries, books, today));
  await noteDownload(db, person, entries);
  return new Response(body, {
    headers: {
      "Content-Type": format === "json" ? "application/json; charset=utf-8" : "application/pdf",
      "Content-Disposition": `attachment; filename="gawah-${today}.${format}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
