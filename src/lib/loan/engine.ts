/**
 * All loan sums live here. Nothing in this file knows about the database or the screen.
 *
 * The loan is replayed from the start, one dated step at a time, using only what both
 * people confirmed. The same history therefore always gives the same balance.
 *
 * Two pots are kept apart:
 *  - the planned loan, which moves as if every instalment is paid on time;
 *  - instalments that are due, with whatever is still unpaid on them.
 * Interest on overdue money is added separately, so nothing is ever charged twice.
 */
import { addDays, addMonths, type Day } from "./dates";
import type { Paise } from "./money";
import type { Terms } from "./terms";

export type Payment = {
  /** Number of the history entry that marked it. Later entries have higher numbers. */
  seq: number;
  paidOn: Day;
  amount: Paise;
  /** Money beyond what is due is either kept for the next instalment or lowers the loan now. */
  kind: "instalment" | "prepayment";
};

/** New terms both people agreed while the loan was running. */
export type Change = { seq: number; on: Day; terms: Terms; forgive: Paise };

export type Due = {
  dueOn: Day;
  principal: Paise;
  /** The planned interest for the month. */
  interest: Paise;
  /** Interest on money that was overdue during the month. */
  extra: Paise;
  fee: Paise;
  paidPrincipal: Paise;
  paidInterest: Paise;
  paidExtra: Paise;
  paidFee: Paise;
  /** The first day after the grace period. */
  lateFrom: Day;
  isLate: boolean;
  settledOn: Day | null;
};

/** Something the agreed rules added by themselves. The key stays the same on every replay. */
export type Charge = {
  key: string;
  type: "interest_joined" | "extra_interest" | "late_fee" | "holiday_interest";
  on: Day;
  dueOn: Day;
  amount: Paise;
  /** The amount it was added to: the loan, or for extra interest the overdue money it was counted on. */
  before: Paise;
};

export type PlanRow = { dueOn: Day; principal: Paise; interest: Paise; total: Paise; balance: Paise };

export type Snapshot = {
  /** Loan amount still owed, including unpaid interest that is already due. Late fees are separate. */
  balance: Paise;
  fees: Paise;
  /** Everything unpaid with a due date of today or earlier. */
  dueNow: Paise;
  /** The part of dueNow that is past its grace period. */
  late: Paise;
  /** Paid ahead and waiting for the next instalment. */
  credit: Paise;
  /** Interest of the unfinished month, which is left out if the terms change today. */
  monthInProgress: Paise;
  /** Amount that would close the loan today. */
  toClose: Paise;
  closed: boolean;
  dues: Due[];
  charges: Charge[];
  upcoming: PlanRow[];
  terms: Terms;
  interestPaid: Paise;
};

const share = (amount: Paise, hundredths: number, parts: number): Paise => Math.round((amount * hundredths) / parts);
/** One month's interest, to the nearest paisa. */
export const monthInterest = (amount: Paise, yearlyRate: number): Paise => share(amount, yearlyRate, 12 * 100_00);

export function emiFor(amount: Paise, yearlyRate: number, instalments: number): Paise {
  if (yearlyRate === 0) return Math.max(1, Math.round(amount / instalments));
  const r = yearlyRate / (12 * 100_00);
  return Math.round((amount * r) / (1 - (1 + r) ** -instalments));
}

const unpaidInterest = (d: Due) => d.interest - d.paidInterest + (d.extra - d.paidExtra);
const unpaidPrincipal = (d: Due) => d.principal - d.paidPrincipal;
const unpaidFee = (d: Due) => d.fee - d.paidFee;
export const unpaidOn = (d: Due): Paise => unpaidInterest(d) + unpaidPrincipal(d) + unpaidFee(d);
const sum = <T,>(items: T[], of: (item: T) => number) => items.reduce((total, item) => total + of(item), 0);

class Loan {
  terms!: Terms;
  part = -1;
  /** Planned balance still to fall due. */
  planned = 0;
  /** Interest building up until the single payment at the end. */
  accrued = 0;
  holidayLeft = 0;
  left = 0;
  emi = 0;
  resetEmi = false;
  month = 0;
  periodStart: Day = "";
  periodInterest = 0;
  credit = 0;
  interestPaid = 0;
  dues: Due[] = [];
  settledDues: Due[] = [];
  charges: Charge[] = [];

  constructor(terms?: Terms) {
    if (terms) this.begin(terms, terms.amount, terms.givenOn);
  }

  copy(): Loan {
    return Object.assign(new Loan(), this, { dues: this.dues.map((d) => ({ ...d })), settledDues: [], charges: [] });
  }

  begin(terms: Terms, amount: Paise, on: Day) {
    this.terms = terms;
    this.part++;
    this.planned = amount;
    this.accrued = 0;
    this.holidayLeft = amount > 0 ? terms.holidayMonths : 0;
    this.left = terms.instalments;
    this.month = 0;
    this.emi = terms.emi ?? 0;
    this.resetEmi = !terms.emi;
    this.startPeriod(on);
  }

  get nextDueOn(): Day {
    return addMonths(this.terms.firstDueOn, this.month);
  }

  get planDone() {
    return this.planned === 0 && this.accrued === 0 && this.periodInterest === 0;
  }

  get closed() {
    return this.planDone && this.dues.every((d) => unpaidOn(d) === 0);
  }

  get balance(): Paise {
    return this.planned + this.accrued + sum(this.dues, (d) => unpaidPrincipal(d) + unpaidInterest(d));
  }

  startPeriod(on: Day) {
    this.periodStart = on;
    if (this.planned === 0) this.holidayLeft = 0;
    const free = this.holidayLeft > 0 && !this.terms.holidayInterest;
    this.periodInterest = free ? 0 : monthInterest(this.planned, this.terms.yearlyRate);
    if (this.resetEmi && this.holidayLeft === 0 && this.left > 0) {
      this.emi = emiFor(this.planned, this.terms.yearlyRate, this.left);
      this.resetEmi = false;
    }
  }

  /** The amount that earns interest: the loan itself and any unpaid interest that has already joined it. */
  get earning(): Paise {
    const joined = (d: Due) => (d.isLate && this.terms.compound ? unpaidInterest(d) : 0);
    return this.planned + this.accrued + sum(this.dues, (d) => unpaidPrincipal(d) + joined(d));
  }

  charge(type: Charge["type"], id: string, on: Day, dueOn: Day, amount: Paise, before: Paise) {
    if (amount > 0) this.charges.push({ key: `${this.part}:${type}:${id}`, type, on, dueOn, amount, before });
  }

  dueAt(dueOn: Day): Due {
    let due = this.dues.find((d) => d.dueOn === dueOn);
    if (!due) {
      due = {
        dueOn, principal: 0, interest: 0, extra: 0, fee: 0,
        paidPrincipal: 0, paidInterest: 0, paidExtra: 0, paidFee: 0,
        lateFrom: addDays(dueOn, this.terms.graceDays + 1), isLate: false, settledOn: null,
      };
      this.dues.push(due);
      this.dues.sort((a, b) => (a.dueOn < b.dueOn ? -1 : 1));
    }
    return due;
  }

  /** What an overdue instalment earns interest on: always its loan part, and its interest too if they agreed to compound. */
  overdueBase(due: Due): Paise {
    return unpaidPrincipal(due) + (this.terms.compound ? unpaidInterest(due) : 0);
  }

  monthEnds() {
    const on = this.nextDueOn;
    const { style } = this.terms;
    // Read before this month's instalment is added: only earlier, late instalments count.
    const overdue = sum(this.dues.filter((d) => d.isLate), (d) => this.overdueBase(d));
    const extra = monthInterest(overdue, this.terms.yearlyRate);

    if (this.holidayLeft > 0) {
      this.charge("holiday_interest", on, on, on, this.periodInterest, this.earning);
      this.planned += this.periodInterest;
      this.holidayLeft--;
    } else if (!this.planDone) {
      const last = this.left <= 1 || this.planned === 0;
      let principal = last ? this.planned : 0;
      let interest = this.periodInterest;
      if (style === "emi" && !last) principal = Math.min(this.planned, Math.max(0, this.emi - interest));
      if (style === "one_payment") {
        this.accrued += interest;
        interest = last ? this.accrued : 0;
        if (last) this.accrued = 0;
      }
      this.left = Math.max(0, this.left - 1);
      this.planned -= principal;
      if (principal + interest > 0) {
        const due = this.dueAt(on);
        due.principal += principal;
        due.interest += interest;
      }
    }
    if (extra > 0) {
      this.dueAt(on).extra += extra;
      this.charge("extra_interest", on, on, on, extra, overdue);
    }
    this.month++;
    this.startPeriod(on);

    const credit = this.credit;
    this.credit = 0;
    this.credit = this.payDues(credit, on);
    this.closeIfCovered(on);
  }

  graceEnds(due: Due) {
    const loanBefore = this.earning;
    due.isLate = true;
    if (unpaidOn(due) === 0) return;
    const on = due.lateFrom;
    if (this.terms.lateFee > 0 && unpaidPrincipal(due) + due.interest - due.paidInterest > 0) {
      due.fee = this.terms.lateFee;
      this.charge("late_fee", due.dueOn, on, due.dueOn, due.fee, 0);
    }
    const joining = unpaidInterest(due);
    if (this.terms.compound) this.charge("interest_joined", due.dueOn, on, due.dueOn, joining, loanBefore);

    // Interest counts from the missed due date, so add any month that ended during the grace period.
    // What it adds belongs to that later month, which compounds it when its own grace period ends.
    const base = this.overdueBase(due);
    for (let m = 0; m < this.month; m++) {
      const monthEnd = addMonths(this.terms.firstDueOn, m);
      if (monthEnd <= due.dueOn || monthEnd >= on) continue;
      const extra = monthInterest(base, this.terms.yearlyRate);
      if (extra === 0) continue;
      this.dueAt(monthEnd).extra += extra;
      this.charge("extra_interest", `${due.dueOn}:${monthEnd}`, on, monthEnd, extra, base);
    }
  }

  /** Late fees first, then interest, then the loan amount, oldest first. Returns what is left over. */
  payDues(amount: Paise, on: Day): Paise {
    let rest = amount;
    const pay = (owed: Paise) => {
      const paid = Math.min(rest, owed);
      rest -= paid;
      return paid;
    };
    for (const d of this.dues) d.paidFee += pay(unpaidFee(d));
    for (const d of this.dues) {
      const interest = pay(d.interest - d.paidInterest);
      const extra = pay(d.extra - d.paidExtra);
      d.paidInterest += interest;
      d.paidExtra += extra;
      this.interestPaid += interest + extra;
    }
    for (const d of this.dues) d.paidPrincipal += pay(unpaidPrincipal(d));
    for (const d of this.dues) d.settledOn = unpaidOn(d) === 0 ? (d.settledOn ?? on) : null;
    return rest;
  }

  prepayChargeOn(principal: Paise): Paise {
    return share(principal, this.terms.prepayCharge, 100_00);
  }

  /** Cost of ending the plan now. The month in progress is counted in full, unless it started today. */
  planToClose(on: Day): Paise {
    const month = on > this.periodStart ? this.periodInterest : 0;
    return this.planned + this.accrued + month + this.prepayChargeOn(this.planned);
  }

  /** Once money paid ahead covers everything that is left, the loan ends instead of earning more interest. */
  closeIfCovered(on: Day): boolean {
    const cost = this.planToClose(on);
    if (this.planDone || this.credit < cost || this.dues.some((d) => unpaidOn(d) > 0)) return false;
    this.interestPaid += this.accrued + (on > this.periodStart ? this.periodInterest : 0);
    this.credit -= cost;
    this.planned = 0;
    this.accrued = 0;
    this.left = 0;
    this.startPeriod(on);
    return true;
  }

  pay(payment: Payment) {
    const { paidOn } = payment;
    let rest = this.payDues(payment.amount, paidOn);
    this.credit += rest;
    if (rest === 0 || this.closeIfCovered(paidOn) || payment.kind === "instalment" || this.planDone) return;
    this.credit -= rest;
    const principal = Math.min(this.planned, Math.floor((rest * 100_00) / (100_00 + this.terms.prepayCharge)));
    rest -= principal + Math.min(rest - principal, this.prepayChargeOn(principal));
    this.planned -= principal;
    this.credit += rest;
    if (this.terms.prepayEffect === "lower") this.resetEmi = true;
    // Paid on the day a month starts, it lowers that month's interest too.
    if (paidOn === this.periodStart) this.startPeriod(paidOn);
  }

  /** Everything owed today without the unfinished month, which the new terms replace. */
  get carriedOver(): Paise {
    return Math.max(0, this.planned + this.accrued + sum(this.dues, unpaidOn) - this.credit);
  }

  change(change: Change) {
    const amount = Math.max(0, this.carriedOver - change.forgive);
    const spare = this.planned + this.accrued + sum(this.dues, unpaidOn) - this.credit;
    this.settledDues.push(...this.dues.map((d) => ({ ...d, settledOn: d.settledOn ?? change.on })));
    this.dues = [];
    this.credit = spare < 0 ? -spare : 0;
    this.begin(change.terms, amount, change.on);
  }

  /** What is still to come if everything from now on is paid on time. */
  plan(): PlanRow[] {
    const loan = this.copy();
    loan.dues = [];
    loan.credit = 0;
    const rows: PlanRow[] = [];
    while (!loan.planDone && rows.length < 1000) {
      const dueOn = loan.nextDueOn;
      loan.monthEnds();
      const due = loan.dues.pop();
      const principal = due?.principal ?? 0;
      const interest = due?.interest ?? 0;
      rows.push({ dueOn, principal, interest, total: principal + interest, balance: loan.planned + loan.accrued });
    }
    return rows;
  }
}

type Step = { on: Day; rank: number; seq: number; run: () => void };

/** Replays the loan up to and including the given day. */
export function runLoan(terms: Terms, payments: Payment[], changes: Change[], asOf: Day): Snapshot {
  const loan = new Loan(terms);
  const waiting: Step[] = [
    ...payments.map((p) => ({ on: p.paidOn, rank: 2, seq: p.seq, run: () => loan.pay(p) })),
    ...changes.map((c) => ({ on: c.on, rank: 2, seq: c.seq, run: () => loan.change(c) })),
  ].filter((step) => step.on <= asOf);

  for (;;) {
    // On the same day: a grace period ends, then a month ends, then people act.
    const steps: Step[] = [...waiting];
    for (const due of loan.dues) if (!due.isLate) steps.push({ on: due.lateFrom, rank: 0, seq: 0, run: () => loan.graceEnds(due) });
    if (!loan.closed) steps.push({ on: loan.nextDueOn, rank: 1, seq: 0, run: () => loan.monthEnds() });
    const next = steps.reduce<Step | null>((a, b) => (!a || b.on < a.on || (b.on === a.on && (b.rank < a.rank || (b.rank === a.rank && b.seq < a.seq))) ? b : a), null);
    if (!next || next.on > asOf) break;
    const index = waiting.indexOf(next);
    if (index >= 0) waiting.splice(index, 1);
    next.run();
  }

  const fees = sum(loan.dues, unpaidFee);
  const dueNow = sum(loan.dues, unpaidOn);
  return {
    balance: loan.balance,
    fees,
    dueNow,
    late: sum(loan.dues.filter((d) => d.isLate), unpaidOn),
    credit: loan.credit,
    monthInProgress: asOf > loan.periodStart ? loan.periodInterest : 0,
    toClose: Math.max(0, dueNow + (loan.planDone ? 0 : loan.planToClose(asOf)) - loan.credit),
    closed: loan.closed,
    dues: [...loan.settledDues, ...loan.dues],
    charges: loan.charges,
    upcoming: loan.plan(),
    terms: loan.terms,
    interestPaid: loan.interestPaid,
  };
}

/** What changing the terms on this day would carry into the new loan amount. */
export function amountCarriedOver(snapshot: Snapshot): Paise {
  return Math.max(0, snapshot.balance + snapshot.fees - snapshot.credit);
}

export const previewPlan = (terms: Terms): PlanRow[] => new Loan(terms).plan();

/** The equal monthly payment these terms lead to. */
export const planEmi = (terms: Terms): Paise => previewPlan(terms).find((row) => row.total > 0)?.total ?? 0;

/** The fewest months that keep the EMI within an amount, or null if 360 months are not enough. */
export function monthsForEmi(terms: Terms, emi: Paise): number | null {
  const fits = (instalments: number) => planEmi({ ...terms, emi: undefined, instalments }) <= emi;
  let low = 1;
  let high = 360;
  if (!fits(high)) return null;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (fits(middle)) high = middle;
    else low = middle + 1;
  }
  return low;
}
