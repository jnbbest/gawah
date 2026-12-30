import { describe, showTime } from "@/lib/describe";
import type { HistoryEntry } from "@/lib/history";
import { loanOf, type Book } from "@/lib/loan/book";

/** The loan's name for an entry, once there is more than one loan to tell apart. */
export function loanName(entry: HistoryEntry, books: Book[]): string {
  const number = loanOf(entry);
  return number !== null && books.length > 1 ? (books.find((b) => b.number === number)?.name ?? "") : "";
}

export function Downloads({ ask }: { ask: boolean }) {
  return (
    <section className={ask ? "mt-10 rounded-lg bg-leaf-soft px-4 py-4" : "mt-10"}>
      <h2>{ask ? "Save your copy" : "Your copy"}</h2>
      <p className="mt-1 text-muted">
        {ask ? "You both agreed something new since your last download. " : ""}Keep the full history somewhere safe. It shows what you both agreed if this site is ever lost or changed.
      </p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <a className="button-second" href="/download/pdf">Download PDF</a>
        <a className="button-second" href="/download/json">Download data</a>
      </div>
    </section>
  );
}

/**
 * With `only`, shows one loan's entries. `broken` is the first entry that does not fit the one
 * before it, checked over the whole history. The demo has nothing to check and shows its own `note`.
 */
export function History({ entries, books, only, broken = null, note }: { entries: HistoryEntry[]; books: Book[]; only?: number; broken?: number | null; note?: string }) {
  const newest = entries.filter((e) => only === undefined || loanOf(e) === only).toReversed();
  const row = (entry: HistoryEntry) => (
    <li key={entry.seq} className="py-3">
      <p className="break-words"><span className="font-medium">{entry.actorName}</span> {describe(entry)}</p>
      <p className="text-sm text-muted">{entry.seq}. {showTime(entry.at)}{only === undefined && loanName(entry, books) ? ` · ${loanName(entry, books)}` : ""}</p>
    </li>
  );
  return (
    <section className="mt-10">
      <h2>{only === undefined ? "History" : "History of this loan"}</h2>
      <p className={broken === null ? "mt-1 text-sm text-muted" : "notice mt-2"}>
        {broken === null
          ? note ?? "Nothing here can be edited or deleted in Gawah. Every entry matches the one before it."
          : `Entry ${broken} does not match. The records may have been changed outside Gawah. Compare them with your last download.`}
      </p>
      <ol className="mt-3 divide-y divide-line border-y border-line">{newest.slice(0, 8).map(row)}</ol>
      {newest.length > 8 && (
        <details className="mt-2">
          <summary className="text-link">Show {newest.length - 8} older entries</summary>
          <ol className="divide-y divide-line border-b border-line">{newest.slice(8).map(row)}</ol>
        </details>
      )}
    </section>
  );
}

