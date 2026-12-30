import path from "node:path";
import { Document, Font, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";
import { loanName } from "@/components/record-view";
import { termRows } from "@/components/terms-view";
import type { Person } from "./accounts";
import { describe, showTime } from "./describe";
import { findBrokenEntry, type HistoryEntry } from "./history";
import { liveBooks, positionOn, type Book } from "./loan/book";
import { showDay, type Day } from "./loan/dates";
import { showMoney } from "./loan/money";

const font = (file: string) => path.join(process.cwd(), "assets", "fonts", file);
Font.register({ family: "Noto", fonts: [{ src: font("NotoSans-Regular.ttf") }, { src: font("NotoSans-SemiBold.ttf"), fontWeight: 600 }] });
// Names and notes can be in any of these scripts. Each letter uses the first font that has it.
const SCRIPTS = ["Devanagari", "Bengali", "Gujarati", "Gurmukhi", "Kannada", "Malayalam", "Oriya", "Tamil", "Telugu", "Arabic"];
for (const script of SCRIPTS) Font.register({ family: script, src: font(`NotoSans${script}-Regular.ttf`) });
Font.registerHyphenationCallback((word) => [word]);

const s = StyleSheet.create({
  page: { fontFamily: "Noto", fontSize: 9.5, lineHeight: 1.45, color: "#1d2a26", paddingTop: 44, paddingBottom: 56, paddingHorizontal: 44 },
  h1: { fontSize: 20, lineHeight: 1.3, fontWeight: 600, marginBottom: 4 },
  h2: { fontSize: 12.5, fontWeight: 600, marginTop: 18, marginBottom: 6 },
  loan: { fontSize: 15, fontWeight: 600, marginTop: 22 },
  muted: { color: "#55635d" },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderColor: "#d9d6ca", paddingVertical: 4 },
  name: { width: 140, color: "#55635d", paddingRight: 8 },
  grow: { flex: 1 },
  small: { fontSize: 6.5, color: "#55635d" },
  // Placed from the top: placing it from the bottom fails on documents of many pages.
  footer: { position: "absolute", top: 804, left: 44, right: 44, fontSize: 7.5, color: "#55635d", flexDirection: "row", justifyContent: "space-between" },
});

/** Looking through every font for every letter is slow, so each text gets only the fonts it needs. */
const RANGES: Record<string, RegExp> = {
  Devanagari: /[\u0900-\u097f]/, Bengali: /[\u0980-\u09ff]/, Gurmukhi: /[\u0a00-\u0a7f]/, Gujarati: /[\u0a80-\u0aff]/, Oriya: /[\u0b00-\u0b7f]/,
  Tamil: /[\u0b80-\u0bff]/, Telugu: /[\u0c00-\u0c7f]/, Kannada: /[\u0c80-\u0cff]/, Malayalam: /[\u0d00-\u0d7f]/, Arabic: /[\u0600-\u06ff]/,
};
const fontsFor = (text: string) => ({ fontFamily: ["Noto", ...SCRIPTS.filter((script) => RANGES[script]!.test(text))] });

/** The fonts have no emoji, so they are named instead of vanishing. */
const readable = (text: string) => text.replace(/(?![\u00a9\u00ae\u2122])\p{Extended_Pictographic}(?:[\ufe0f\u{1f3fb}-\u{1f3ff}]|\u200d\p{Extended_Pictographic})*/gu, "[emoji]");

/** A row that does not fit on a page would be cut off, so long text is shared between several rows. */
export function pieces(text: string, longest = 600, lines = 12): string[] {
  const parts: string[] = [];
  let part = "";
  let count = 1;
  for (const word of readable(text).split(/(?<=[ \n])/).flatMap((w) => w.match(/[\s\S]{1,60}/gu) ?? [])) {
    if (part && (part.length + word.length > longest || count > lines)) {
      parts.push(part.trimEnd());
      part = "";
      count = 1;
    }
    part += word;
    if (word.endsWith("\n")) count++;
  }
  return [...parts, part.trimEnd()];
}

const Row = ({ name, value }: { name: string; value: string }) =>
  pieces(value).map((piece, index) => (
    <View key={index} style={s.row} wrap={false}><Text style={s.name}>{index === 0 ? name : ""}</Text><Text style={[s.grow, fontsFor(piece)]}>{piece}</Text></View>
  ));

/** Laying out one very long run of pages gets slower and slower, so the history is split into sections. */
const PER_SECTION = 75;

const historyRows = (entries: HistoryEntry[], books: Book[]) =>
  entries.flatMap((entry) => {
    const name = readable(entry.actorName);
    const loan = loanName(entry, books);
    const parts = pieces(`${describe(entry)}${loan ? ` [${loan}]` : ""}`);
    return parts.map((part, index) => (
      <View key={`${entry.seq}-${index}`} style={s.row} wrap={false}>
        <Text style={s.name}>{entry.seq}. {index === 0 ? showTime(entry.at) : "continued"}</Text>
        <View style={s.grow}>
          <Text style={fontsFor(name + part)}>{index === 0 && <Text style={{ fontWeight: 600 }}>{name} </Text>}{part}</Text>
          {index === parts.length - 1 && <Text style={s.small}>{entry.hash}</Text>}
        </View>
      </View>
    ));
  });

const Footer = () => (
  <View style={s.footer} fixed>
    <Text>Gawah is a record, not legal advice, a promissory note or a guarantee of payment.</Text>
    <Text render={({ pageNumber, totalPages }) => `${pageNumber} of ${totalPages}`} />
  </View>
);

const STATUS = { waiting: "waiting for an answer", confirmed: "confirmed", rejected: "rejected", withdrawn: "withdrawn", cancelled: "cancelled" };

/** Where one loan stands, its terms and its payments. */
function LoanPart({ book, today, several }: { book: Book; today: Day; several: boolean }) {
  const position = positionOn(book, today);
  const terms = position?.terms ?? book.proposal?.terms;
  const name = readable(book.name);
  return (
    <>
      {(several || name !== `Loan ${book.number}`) && <Text style={[s.loan, fontsFor(name)]} minPresenceAhead={80}>{name}</Text>}
        {position && (
          <>
            <Text style={s.h2} minPresenceAhead={40}>Position on {showDay(today)}</Text>
            <Row name="Loan still owed" value={position.closed ? "Nothing. The loan is fully paid." : position.terms.givenOn > today ? `Nothing yet. ${showMoney(position.balance)} is to be given on ${showDay(position.terms.givenOn)}.` : showMoney(position.balance)} />
            {position.fees > 0 && <Row name="Late fees owed" value={showMoney(position.fees)} />}
            <Row name="Due now" value={showMoney(position.dueNow)} />
            {position.credit > 0 && <Row name={position.closed ? "Paid beyond what was owed" : "Paid ahead"} value={showMoney(position.credit)} />}
          </>
        )}
        {terms && (
          <>
            <Text style={s.h2} minPresenceAhead={40}>{position ? "Agreed terms" : "Suggested terms, not accepted yet"}</Text>
            {termRows(terms).map(([name, value]) => <Row key={name} name={name} value={value} />)}
          </>
        )}
        {book.loan && [book.loan.terms, ...book.changes.map((c) => c.terms)].slice(0, -1).map((old, index) => (
          <View key={index}>
            <Text style={s.h2} minPresenceAhead={40}>{index === 0 ? "First terms, before they were changed" : `Terms from change ${index}, before the next change`}</Text>
            {termRows(old).map(([name, value]) => <Row key={name} name={name} value={value} />)}
          </View>
        ))}
        {book.payments.length > 0 && (
          <>
            <Text style={s.h2} minPresenceAhead={40}>Payments</Text>
            {book.payments.map((p) => (
              <Row key={p.seq} name={showDay(p.paidOn)} value={`${showMoney(p.amount)}, ${STATUS[p.status]}, ${p.month ? `for ${showDay(p.month)}, ` : ""}marked by ${p.byName}${p.note ? ` (${p.note})` : ""}`} />
            ))}
          </>
        )}
    </>
  );
}

export async function historyPdf(people: Person[], entries: HistoryEntry[], books: Book[], today: Day): Promise<Buffer> {
  const live = liveBooks(books);
  const broken = findBrokenEntry(entries);
  const later: HistoryEntry[][] = [];
  for (let from = PER_SECTION; from < entries.length; from += PER_SECTION) later.push(entries.slice(from, from + PER_SECTION));
  const nameOf = (role: Person["role"]) => people.find((p) => p.role === role)?.name ?? "Not joined yet";

  return renderToBuffer(
    <Document title="Gawah loan record" author="Gawah" language="en-IN">
      <Page size="A4" style={s.page}>
        <Text style={s.h1}>Loan record</Text>
        <Text style={s.muted}>Downloaded {showTime(new Date())}. {entries.length} history entries.</Text>

        <Text style={s.h2} minPresenceAhead={40}>People</Text>
        <Row name="Lender" value={nameOf("lender")} />
        <Row name="Borrower" value={nameOf("borrower")} />

        {live.map((book) => <LoanPart key={book.number} book={book} today={today} several={live.length > 1} />)}

        <Text style={s.h2} minPresenceAhead={40}>Full history</Text>
        <Text style={s.muted}>
          {broken === null ? "Every entry matched the one before it when this was downloaded." : `Warning: entry ${broken} did not match when this was downloaded.`}
        </Text>
        {historyRows(entries.slice(0, PER_SECTION), books)}
        <Footer />
      </Page>
      {later.map((section) => (
        <Page key={section[0]!.seq} size="A4" style={s.page}>
          {historyRows(section, books)}
          <Footer />
        </Page>
      ))}
    </Document>,
  );
}
