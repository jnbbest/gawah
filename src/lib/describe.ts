import type { HistoryEntry } from "./history";
import { showDay } from "./loan/dates";
import { showMoney, showPercent } from "./loan/money";

export const showTime = (at: Date): string =>
  `${new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(at)} IST`;

/** One plain sentence for a history entry, without the person's name in front. */
export function describe({ action, details }: Pick<HistoryEntry, "action" | "details">): string {
  const d = details as Record<string, any>;
  const payment = () => `the ${showMoney(d.amount)} payment dated ${showDay(d.paidOn)}`;
  switch (action) {
    case "account.created": return `created the ${d.role} account`;
    case "account.signed_in": return "signed in";
    case "account.signed_out": return "signed out";
    case "account.password_reset": return `set a new password with a reset link made by ${d.linkMadeBy}`;
    case "account.recovered": return "set a new lender password with the setup code";
    case "invite.created": return `made an invite link for the borrower, valid for ${d.days} days`;
    case "reset.link_created": return `made a password reset link for ${d.for}, valid for ${d.hours} hours`;
    case "loan.proposed": return `suggested terms for a ${showMoney(d.terms.amount)} loan${d.name ? ` called “${d.name}”` : ""}${already(d.paid)}`;
    case "loan.accepted": return `accepted the terms, and the ${showMoney(d.terms.amount)} loan started${already(d.paid)}`;
    case "loan.dropped": return `${d.mine ? "withdrew" : "declined"} the suggested ${showMoney(d.amount)} loan before it started`;
    case "change.proposed":
      if (d.convert) return `suggested turning the ${showMoney(d.carriedOver)} still owed into a loan at ${showPercent(d.terms.yearlyRate)} a year, with interest from the day both agree${d.forgive ? `, forgiving ${showMoney(d.forgive)}` : ""}`;
      return `suggested new terms for the ${showMoney(d.carriedOver)} still owed${d.forgive ? `, forgiving ${showMoney(d.forgive)}` : ""}`;
    case "change.accepted":
      if (d.convert) return `agreed to the conversion, so the ${showMoney(d.terms.amount)} left to pay has interest of ${showPercent(d.terms.yearlyRate)} a year from ${showDay(d.on)}${d.forgive ? `, after forgiving ${showMoney(d.forgive)}` : ""}`;
      return `accepted the new terms, with ${showMoney(d.terms.amount)} left to pay${d.forgive ? ` after forgiving ${showMoney(d.forgive)}` : ""}`;
    case "change.declined": return "declined the suggested change of terms";
    case "change.withdrawn": return "withdrew the suggested change of terms";
    case "payment.marked":
      return `marked a ${showMoney(d.amount)} payment dated ${showDay(d.paidOn)}${d.month ? ` for the ${showDay(d.month)} instalment` : ""}${d.kind === "prepayment" ? ", with anything beyond what was due lowering the loan" : ""}${d.note ? `: “${d.note}”` : ""}`;
    case "payment.confirmed": return `confirmed ${payment()}`;
    case "payment.rejected": return `rejected ${payment()}: “${d.reason}”`;
    case "payment.withdrawn": return `withdrew ${payment()}`;
    case "payment.cancel_asked": return `asked to cancel ${payment()}: “${d.reason}”`;
    case "payment.cancel_refused": return `kept ${payment()}`;
    case "payment.cancelled": return `agreed to cancel ${payment()}`;
    case "reset.cancelled": return "cancelled the password reset link made for them";
    case "rules.applied": return describeRules(d.added, d.reversed);
    default: return action;
  }
}

/** Payments made before the loan was written down, listed one by one so the record is complete. */
function already(paid: { paidOn: string; amount: number }[] = []): string {
  if (paid.length === 0) return "";
  const total = showMoney(paid.reduce((sum, p) => sum + p.amount, 0));
  return `, with ${total} already paid: ${paid.map((p) => `${showMoney(p.amount)} on ${showDay(p.paidOn)}`).join(", ")}`;
}

const CHARGE_NAMES: Record<string, string> = {
  interest_joined: "unpaid interest joined to the loan",
  extra_interest: "interest on overdue money",
  late_fee: "late fees",
  holiday_interest: "holiday interest",
  prepay_charge: "charges for paying early",
};

function describeCharge(d: Record<string, any>): string {
  const amount = showMoney(d.amount);
  const sum = `${showMoney(d.before)} + ${amount} = ${showMoney(d.before + d.amount)}`;
  switch (d.type) {
    case "interest_joined": return `counted ${showDay(d.dueOn)} as missed and joined its ${amount} of unpaid interest to the loan: ${sum}`;
    case "extra_interest": return `added ${amount}, the interest on ${showMoney(d.before)} overdue for the month ending ${showDay(d.dueOn)}`;
    case "prepay_charge": return `took the agreed ${amount} charge for paying ${showMoney(d.before)} of the loan early`;
    case "late_fee": return `added a ${amount} late fee for the instalment due ${showDay(d.dueOn)}`;
    default: return `added ${amount} interest for the holiday month ending ${showDay(d.dueOn)}: ${sum}`;
  }
}

type Reversed = { type: string; amount: number };

/** Totals by kind, such as "₹60 of interest on overdue money and ₹200 of late fee". */
function totals(charges: Reversed[]): string {
  const sums = new Map<string, number>();
  for (const { type, amount } of charges) sums.set(type, (sums.get(type) ?? 0) + amount);
  const parts = [...sums].map(([type, amount]) => `${showMoney(amount)} of ${CHARGE_NAMES[type] ?? "charges"}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? "");
}

function describeRules(added: (Reversed & Record<string, any>)[], reversed: Reversed[]): string {
  const parts: string[] = [];
  const isNew = (c: Reversed) => c.type !== "interest_joined";
  const sum = (charges: Reversed[]) => showMoney(charges.reduce((total, c) => total + c.amount, 0));
  if (reversed.some(isNew)) parts.push(`took back ${totals(reversed.filter(isNew))}`);
  if (reversed.some((c) => !isNew(c))) parts.push(`took ${sum(reversed.filter((c) => !isNew(c)))} of unpaid interest back out of the loan`);
  if (reversed.length > 0) parts.push("worked the charges out again from the confirmed payments");
  if (added.length > 3) {
    if (added.some(isNew)) parts.push(`added ${totals(added.filter(isNew))}`);
    // Joining does not add money: it is interest already owed that now earns interest too.
    if (added.some((c) => !isNew(c))) parts.push(`joined ${sum(added.filter((c) => !isNew(c)))} of interest already owed to the loan`);
    parts.push(`${added.length} steps, listed in the data download`);
  } else parts.push(...added.map(describeCharge));
  return parts.join("; ");
}
