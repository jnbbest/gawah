import path from "node:path";
import { Document, Font, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";
import { termRows } from "@/components/terms-view";
import type { Person } from "./accounts";
import { describe, showTime } from "./describe";
import { findBrokenEntry, type HistoryEntry } from "./history";
import { positionOn, type Book } from "./loan/book";
import { showDay, type Day } from "./loan/dates";
import { showMoney } from "./loan/money";

const font = (file: string) => path.join(process.cwd(), "assets", "fonts", file);
Font.register({ family: "Noto", fonts: [{ src: font("NotoSans-Regular.ttf") }, { src: font("NotoSans-SemiBold.ttf"), fontWeight: 600 }] });
// Names and notes can be in any of these scripts. Each letter uses the first font that has it.
const SCRIPTS = ["Devanagari", "Bengali", "Gujarati", "Gurmukhi", "Kannada", "Malayalam", "Oriya", "Tamil", "Telugu", "Arabic"];
for (const script of SCRIPTS) Font.register({ family: script, src: font(`NotoSans${script}-Regular.ttf`) });
Font.registerHyphenationCallback((word) => [word]);

const s = StyleSheet.create({
  page: { fontFamily: ["Noto", ...SCRIPTS], fontSize: 9.5, lineHeight: 1.45, color: "#1d2a26", paddingTop: 44, paddingBottom: 56, paddingHorizontal: 44 },
  h1: { fontSize: 20, lineHeight: 1.3, fontWeight: 600, marginBottom: 4 },
  h2: { fontSize: 12.5, fontWeight: 600, marginTop: 18, marginBottom: 6 },
  muted: { color: "#55635d" },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderColor: "#d9d6ca", paddingVertical: 4 },
  name: { width: 140, color: "#55635d", paddingRight: 8 },
  grow: { flex: 1 },
  small: { fontSize: 6.5, color: "#55635d" },
  // Placed from the top: placing it from the bottom fails on documents of many pages.
  footer: { position: "absolute", top: 804, left: 44, right: 44, fontSize: 7.5, color: "#55635d", flexDirection: "row", justifyContent: "space-between" },
});

const Row = ({ name, value }: { name: string; value: string }) => (
  <View style={s.row} wrap={false}><Text style={s.name}>{name}</Text><Text style={s.grow}>{value}</Text></View>
);

const STATUS = { waiting: "waiting for an answer", confirmed: "confirmed", rejected: "rejected", withdrawn: "withdrawn", cancelled: "cancelled" };

export async function historyPdf(people: Person[], entries: HistoryEntry[], book: Book, today: Day): Promise<Buffer> {
  const position = positionOn(book, today);
  const terms = position?.terms ?? book.proposal?.terms;
  const broken = findBrokenEntry(entries);
  const nameOf = (role: Person["role"]) => people.find((p) => p.role === role)?.name ?? "Not joined yet";

  return renderToBuffer(
    <Document title="Gawah loan record" author="Gawah" language="en-IN">
      <Page size="A4" style={s.page}>
        <Text style={s.h1}>Loan record</Text>
        <Text style={s.muted}>Downloaded {showTime(new Date())}. {entries.length} history entries.</Text>

        <Text style={s.h2}>People</Text>
        <Row name="Lender" value={nameOf("lender")} />
        <Row name="Borrower" value={nameOf("borrower")} />

        {position && (
          <>
            <Text style={s.h2}>Position on {showDay(today)}</Text>
            <Row name="Loan still owed" value={position.closed ? "Nothing. The loan is fully paid." : showMoney(position.balance)} />
            {position.fees > 0 && <Row name="Late fees owed" value={showMoney(position.fees)} />}
            <Row name="Due now" value={showMoney(position.dueNow)} />
            {position.credit > 0 && <Row name={position.closed ? "Paid beyond what was owed" : "Paid ahead"} value={showMoney(position.credit)} />}
          </>
        )}
        {terms && (
          <>
            <Text style={s.h2}>{position ? "Agreed terms" : "Suggested terms, not accepted yet"}</Text>
            {termRows(terms).map(([name, value]) => <Row key={name} name={name} value={value} />)}
          </>
        )}
        {book.payments.length > 0 && (
          <>
            <Text style={s.h2}>Payments</Text>
            {book.payments.map((p) => (
              <Row key={p.seq} name={showDay(p.paidOn)} value={`${showMoney(p.amount)}, ${STATUS[p.status]}, marked by ${p.byName}${p.note ? ` (${p.note})` : ""}`} />
            ))}
          </>
        )}

        <Text style={s.h2}>Full history</Text>
        <Text style={s.muted}>
          {broken === null ? "Every entry matched the one before it when this was downloaded." : `Warning: entry ${broken} did not match when this was downloaded.`}
        </Text>
        {entries.map((entry) => (
          <View key={entry.seq} style={s.row} wrap={false}>
            <Text style={s.name}>{entry.seq}. {showTime(entry.at)}</Text>
            <View style={s.grow}>
              <Text><Text style={{ fontWeight: 600 }}>{entry.actorName}</Text> {describe(entry)}</Text>
              <Text style={s.small}>{entry.hash}</Text>
            </View>
          </View>
        ))}
        <View style={s.footer} fixed>
          <Text>Gawah is a record, not legal advice, a promissory note or a guarantee of payment.</Text>
          <Text render={({ pageNumber, totalPages }) => `${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>,
  );
}
