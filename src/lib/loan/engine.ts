/**
 * All loan sums live here. Nothing in this file knows about the database or the screen.
 *
 * The loan is replayed from the start, one dated step at a time, using only what both
 * people confirmed. The same history therefore always gives the same balance.
 *
 * An instalment stays open for its grace period. If something is still unpaid when that ends, the
 * month was missed: the unpaid part goes back into the loan from the due date, as if it had never
 * been asked for, and the loan runs longer. Nothing about it is charged anywhere else.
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
  /** The due date of the instalment it is for. Without one, it pays the oldest open instalment first. */
  month?: Day | null;
};

/** New terms both people agreed while the loan was running. */
export type Change = { seq: number; on: Day; terms: Terms; forgive: Paise };

export type Due = {
  dueOn: Day;
  principal: Paise;
  /** The planned interest for the month. */
  interest: Paise;
  fee: Paise;
  paidPrincipal: Paise;
  paidInterest: Paise;
  paidFee: Paise;
  /** What was unpaid when the grace period ended, and went back into the loan. */
  missedPrincipal: Paise;
  missedInterest: Paise;
  /** The loan before that month's unpaid interest joined it. */
  loanBefore: Paise;
  /** The first day after the grace period. */
  lateFrom: Day;
  isLate: boolean;
  settledOn: Day | null;
};

/** Something the agreed rules added by themselves. The key stays the same on every replay. */
export type Charge = {
  key: string;
  type: "interest_joined" | "extra_interest" | "late_fee" | "holiday_interest" | "prepay_charge";
  on: Day;
  dueOn: Day;
  amount: Paise;
  /** The amount it was added to: the loan, or the overdue money or early payment it was counted on. */
  before: Paise;
};

export type PlanRow = {
  dueOn: Day;
  principal: Paise;
  /** Interest to pay on this date. */
  interest: Paise;
  /** Interest counted for this month, even when it joins the loan or is paid later. */
  monthInterest: Paise;
  total: Paise;
  balance: Paise;
};

export type Snapshot = {
  /** Loan amount still owed, including unpaid interest that is already due. Late fees are separate. */
  balance: Paise;
  fees: Paise;
  /** Everything unpaid with a due date of today or earlier. */
  dueNow: Paise;
  /** The part of dueNow that is overdue: late fees, and everything once the last date was missed. */
  late: Paise;
  /** Paid ahead and waiting for the next instalment. */
  credit: Paise;
  /** Interest of the unfinished month, which is left out if the terms change today. */
  monthInProgress: Paise;
  /** Amount that would close the loan today. */
  toClose: Paise;
  /** The part of toClose that is the agreed charge for paying early. */
  closingCharge: Paise;
  closed: boolean;
  dues: Due[];
  charges: Charge[];
  upcoming: PlanRow[];
  /** Holiday months still to come. They are part of upcoming too. */
  holidayLeft: number;
  /** The last date passed without full payment, so everything left is due. */
  pastEnd: boolean;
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

const unpaidInterest = (d: Due) => d.interest - d.paidInterest - (d.isLate ? d.missedInterest : 0);
const unpaidPrincipal = (d: Due) => d.principal - d.paidPrincipal - (d.isLate ? d.missedPrincipal : 0);
const unpaidFee = (d: Due) => d.fee - d.paidFee;
export const unpaidOn = (d: Due): Paise => unpaidInterest(d) + unpaidPrincipal(d) + unpaidFee(d);
const sum = <T,>(items: T[], of: (item: T) => number) => items.reduce((total, item) => total + of(item), 0);

type Miss = { principal: Paise; interest: Paise };
/** Counted once in the loan already, although its grace period has not ended yet in this replay. */
const alreadyBack = (d: Due) => (d.isLate ? 0 : d.missedPrincipal + d.missedInterest);

/** How many more instalments a loan needs, or null if this instalment would not repay it. */
function monthsNeeded(amount: Paise, yearlyRate: number, emi: Paise): number | null {
  let left = amount;
  for (let n = 1; n <= 360; n++) {
    const interest = monthInterest(left, yearlyRate);
    // A last bit under 1% of an instalment joins the one before it.
    if (left + interest <= emi + Math.floor(emi / 100)) return n;
    if (emi <= interest) return null;
    left -= emi - interest;
  }
  return null;
}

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
  /** Paid ahead for no month in particular. */
  free = 0;
  /** Paid ahead for one month, by its due date. */
  held = new Map<Day, Paise>();
  pastEnd = false;
  pastEndFrom: Day = "";
  /** Missed money that is back in the loan and not made up yet. Paying it is never "early". */
  toMakeUp = 0;
  interestPaid = 0;
  dues: Due[] = [];
  settledDues: Due[] = [];
  charges: Charge[] = [];

  constructor(terms?: Terms, /** Months already known to be missed, by part and due date. */ readonly misses = new Map<string, Miss>()) {
    if (terms) this.begin(terms, terms.amount, terms.givenOn);
  }

  copy(): Loan {
    return Object.assign(new Loan(), this, { misses: new Map(), held: new Map(), dues: [], settledDues: [], charges: [], free: 0 });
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
    this.pastEnd = false;
    this.toMakeUp = 0;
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

  get credit(): Paise {
    return this.free + sum([...this.held.values()], (amount) => amount);
  }

  /** Forgets which month money was kept for. */
  release() {
    this.free = this.credit;
    this.held.clear();
  }

  get balance(): Paise {
    return this.planned + this.accrued + sum(this.dues, (d) => unpaidPrincipal(d) + unpaidInterest(d) - alreadyBack(d));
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

  charge(type: Charge["type"], id: string, on: Day, dueOn: Day, amount: Paise, before: Paise) {
    if (amount > 0) this.charges.push({ key: `${this.part}:${type}:${id}`, type, on, dueOn, amount, before });
  }

  dueAt(dueOn: Day): Due {
    let due = this.dues.find((d) => d.dueOn === dueOn);
    if (!due) {
      due = {
        dueOn, principal: 0, interest: 0, fee: 0, paidPrincipal: 0, paidInterest: 0, paidFee: 0,
        missedPrincipal: 0, missedInterest: 0, loanBefore: 0,
        lateFrom: addDays(dueOn, this.terms.graceDays + 1), isLate: false, settledOn: null,
      };
      this.dues.push(due);
      this.dues.sort((a, b) => (a.dueOn < b.dueOn ? -1 : 1));
    }
    return due;
  }

  monthEnds() {
    const on = this.nextDueOn;
    if (this.pastEnd) this.overdueMonthEnds(on);
    else if (this.holidayLeft > 0) {
      this.charge("holiday_interest", on, on, on, this.periodInterest, this.planned);
      this.planned += this.periodInterest;
      this.holidayLeft--;
    } else if (!this.planDone) this.instalmentFallsDue(on);
    this.month++;
    this.startPeriod(on);

    const kept = this.held.get(on) ?? 0;
    this.held.delete(on);
    if (this.planDone) this.release();
    const free = this.free;
    this.free = 0;
    this.free = this.payDues(kept, on, on) + this.payDues(free, on);
  }

  instalmentFallsDue(on: Day) {
    const { style } = this.terms;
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
    if (principal + interest === 0) return;
    const due = this.dueAt(on);
    due.principal += principal;
    due.interest += interest;

    const miss = this.misses.get(`${this.part}:${on}`);
    if (!miss) return;
    const over = this.planned === 0 && this.accrued === 0;
    due.missedPrincipal = miss.principal;
    due.missedInterest = miss.interest;
    due.loanBefore = this.planned + miss.principal;
    this.planned += miss.principal + miss.interest;
    this.toMakeUp += miss.principal + miss.interest;
    if (over) {
      this.pastEnd = this.planned > 0;
      this.pastEndFrom = due.lateFrom;
    } else if (style === "emi") {
      // The instalment stays the same, so the loan runs longer. If the instalment is too small
      // to ever repay it, whatever is left falls due on the original last date.
      this.left = Math.max(this.left, monthsNeeded(this.planned, this.terms.yearlyRate, this.emi) ?? 0);
    }
  }

  /** After the last date there are no more instalments: everything left is overdue and earns interest each month. */
  overdueMonthEnds(on: Day) {
    const interest = this.periodInterest;
    this.charge("extra_interest", on, on > this.pastEndFrom ? on : this.pastEndFrom, on, interest, this.planned);
    if (this.terms.compound) {
      this.planned += interest;
      this.toMakeUp += interest;
    } else if (interest > 0) {
      const due = this.dueAt(on);
      due.interest += interest;
      due.isLate = true;
    }
  }

  /**
   * Returns false if the month turns out to be missed by an amount this replay did not know about.
   * The loan is then replayed with it, because later months were worked out as if it had been paid.
   */
  graceEnds(due: Due): boolean {
    const principal = unpaidPrincipal(due);
    const unpaid = unpaidInterest(due);
    const interest = this.terms.compound ? unpaid : 0;
    if (principal !== due.missedPrincipal || interest !== due.missedInterest) {
      this.misses.set(`${this.part}:${due.dueOn}`, { principal, interest });
      return false;
    }
    due.isLate = true;
    if (principal + unpaid === 0) return true;
    if (this.terms.lateFee > 0) {
      due.fee = this.terms.lateFee;
      this.charge("late_fee", due.dueOn, due.lateFrom, due.dueOn, due.fee, 0);
    }
    this.charge("interest_joined", due.dueOn, due.lateFrom, due.dueOn, interest, due.loanBefore);
    return true;
  }

  /**
   * Pays the chosen month first, then open instalments from the oldest, and only then what is left
   * of missed months, such as late fees. A fee can therefore never make the next instalment short.
   */
  payDues(amount: Paise, on: Day, month: Day | null = null): Paise {
    let rest = amount;
    const pay = (owed: Paise) => {
      const paid = Math.min(rest, owed);
      rest -= paid;
      return paid;
    };
    const rank = (d: Due) => (d.dueOn === month && !d.isLate ? 0 : d.isLate ? 2 : 1);
    for (const d of this.dues.toSorted((a, b) => rank(a) - rank(b))) {
      if (rest === 0) break;
      const interest = pay(unpaidInterest(d));
      d.paidInterest += interest;
      this.interestPaid += interest;
      d.paidPrincipal += pay(unpaidPrincipal(d));
      d.paidFee += pay(unpaidFee(d));
      d.settledOn = unpaidOn(d) === 0 ? (d.settledOn ?? on) : null;
    }
    return rest;
  }

  /** The charge for paying this much early. Making up missed months is not early. */
  prepayChargeOn(principal: Paise): Paise {
    return share(Math.max(0, principal - this.toMakeUp), this.terms.prepayCharge, 100_00);
  }

  /** Cost of ending the plan now. The month in progress is counted in full, unless it started today. */
  planToClose(on: Day): Paise {
    const month = on > this.periodStart ? this.periodInterest : 0;
    return this.planned + this.accrued + month + this.prepayChargeOn(this.planned);
  }

  get dueNow(): Paise {
    return sum(this.dues, (d) => unpaidOn(d) - alreadyBack(d)) + (this.pastEnd ? this.planned : 0);
  }

  toClose(on: Day): Paise {
    return Math.max(0, this.dueNow + (this.planDone || this.pastEnd ? 0 : this.planToClose(on)) - this.credit);
  }

  /** The most a payment can be, if this one is too large. Otherwise null. */
  limitFor({ amount, kind, paidOn }: Pick<Payment, "amount" | "kind" | "paidOn">): Paise | null {
    // Money kept for later instalments can cover all of them, including interest that closing would save.
    const most = kind === "prepayment"
      ? this.toClose(paidOn)
      : Math.max(0, this.dueNow + sum(this.plan(), (r) => r.total) - this.credit);
    return amount > most ? most : null;
  }

  /** Ends the loan if an early payment, with any money already paid ahead, covers everything that is left. */
  closeIfCovered(on: Day, seq: number): boolean {
    const cost = this.planToClose(on);
    if (this.planDone || this.credit < cost || this.dues.some((d) => unpaidOn(d) > 0)) return false;
    this.interestPaid += this.accrued + (on > this.periodStart ? this.periodInterest : 0);
    this.release();
    this.free -= cost;
    this.charge("prepay_charge", String(seq), on, on, this.prepayChargeOn(this.planned), this.planned);
    this.planned = 0;
    this.accrued = 0;
    this.left = 0;
    this.toMakeUp = 0;
    this.startPeriod(on);
    return true;
  }

  pay(payment: Payment) {
    const { paidOn, kind, month = null } = payment;
    if (kind === "instalment" && month && month >= this.nextDueOn && !this.pastEnd) {
      this.held.set(month, (this.held.get(month) ?? 0) + payment.amount);
      return;
    }
    let rest = this.payDues(payment.amount, paidOn, kind === "instalment" ? month : null);
    if (this.pastEnd) {
      const paid = Math.min(rest, this.planned);
      this.planned -= paid;
      this.toMakeUp = Math.max(0, this.toMakeUp - paid);
      this.free += rest - paid;
      // Overdue money earns interest on monthly dates, on what is still unpaid then.
      this.periodInterest = monthInterest(this.planned, this.terms.yearlyRate);
      return;
    }
    this.free += rest;
    if (rest === 0 || kind === "instalment" || this.planDone || this.closeIfCovered(paidOn, payment.seq)) return;
    this.free -= rest;
    const madeUp = Math.min(rest, this.toMakeUp, this.planned);
    const early = Math.min(this.planned - madeUp, Math.floor(((rest - madeUp) * 100_00) / (100_00 + this.terms.prepayCharge)));
    const charge = Math.min(rest - madeUp - early, share(early, this.terms.prepayCharge, 100_00));
    this.charge("prepay_charge", String(payment.seq), paidOn, paidOn, charge, early);
    rest -= madeUp + early + charge;
    this.planned -= madeUp + early;
    this.toMakeUp -= madeUp;
    this.free += rest;
    if (this.terms.prepayEffect === "lower") this.resetEmi = true;
    // Paid on the day a month starts, it lowers that month's interest too.
    if (paidOn === this.periodStart) this.startPeriod(paidOn);
  }

  get spareOrOwed(): Paise {
    return this.planned + this.accrued + sum(this.dues, (d) => unpaidOn(d) - alreadyBack(d)) - this.credit;
  }

  /** Everything owed today without the unfinished month, which the new terms replace. */
  get carriedOver(): Paise {
    return Math.max(0, this.spareOrOwed);
  }

  change(change: Change) {
    const amount = Math.max(0, this.carriedOver - change.forgive);
    const spare = this.spareOrOwed;
    this.settledDues.push(...this.dues.map((d) => ({ ...d, settledOn: d.settledOn ?? change.on })));
    this.dues = [];
    this.held.clear();
    this.free = spare < 0 ? -spare : 0;
    // If the money has not been given yet, interest still starts only on the day it is.
    this.begin(change.terms, amount, change.terms.givenOn > change.on ? change.terms.givenOn : change.on);
  }

  /** What is still to come if everything from now on is paid on time. */
  plan(): PlanRow[] {
    if (this.pastEnd) return [];
    const loan = this.copy();
    const rows: PlanRow[] = [];
    while (!loan.planDone && rows.length < 1000) {
      const dueOn = loan.nextDueOn;
      const monthInterest = loan.periodInterest;
      loan.monthEnds();
      const due = loan.dues.pop();
      const principal = due?.principal ?? 0;
      const interest = due?.interest ?? 0;
      rows.push({ dueOn, principal, interest, monthInterest, total: principal + interest, balance: loan.planned + loan.accrued });
    }
    return rows;
  }
}

/** Replays the loan up to and including the given day. */
export function runLoan(terms: Terms, payments: Payment[], changes: Change[], asOf: Day, beforePay?: (loan: Loan, payment: Payment) => void): Snapshot {
  const misses = new Map<string, Miss>();
  // Each round finds the next missed month, so there are about as many rounds as missed months.
  while (!replay(new Loan(terms, misses), payments, changes, asOf));
  const loan = new Loan(terms, misses);
  replay(loan, payments, changes, asOf, beforePay);
  return snapshot(loan, asOf);
}

/** Returns false if a month was missed by an amount not known at the start. */
function replay(loan: Loan, payments: Payment[], changes: Change[], asOf: Day, beforePay?: (loan: Loan, payment: Payment) => void): boolean {
  // On the same day: a grace period ends, then a month ends, then people act.
  const acts = [
    ...payments.map((p) => ({ on: p.paidOn, seq: p.seq, run: () => { beforePay?.(loan, p); loan.pay(p); } })),
    ...changes.map((c) => ({ on: c.on, seq: c.seq, run: () => loan.change(c) })),
  ].filter((act) => act.on <= asOf).sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : a.seq - b.seq));

  for (let next = 0; ; ) {
    const act = acts[next];
    // Instalments are kept in date order, and so are the ends of their grace periods.
    const open = loan.dues.find((d) => !d.isLate);
    const monthEnd = loan.closed ? null : loan.nextDueOn;
    const day = [act?.on, open?.lateFrom, monthEnd].reduce<Day | null>((a, b) => (b && (!a || b < a) ? b : a), null);
    if (!day || day > asOf) return true;
    if (open?.lateFrom === day) {
      if (!loan.graceEnds(open)) return false;
    } else if (monthEnd === day) loan.monthEnds();
    else {
      act!.run();
      next++;
    }
  }
}

function snapshot(loan: Loan, asOf: Day): Snapshot {
  const fees = sum(loan.dues, unpaidFee);
  return {
    balance: loan.balance,
    fees,
    dueNow: loan.dueNow,
    late: sum(loan.dues.filter((d) => d.isLate), unpaidOn) + (loan.pastEnd ? loan.planned : 0),
    credit: loan.credit,
    monthInProgress: asOf > loan.periodStart ? loan.periodInterest : 0,
    toClose: loan.toClose(asOf),
    closingCharge: loan.prepayChargeOn(loan.planned),
    closed: loan.closed,
    dues: [...loan.settledDues, ...loan.dues],
    charges: loan.charges,
    upcoming: loan.plan(),
    holidayLeft: loan.holidayLeft,
    pastEnd: loan.pastEnd,
    terms: loan.terms,
    interestPaid: loan.interestPaid,
  };
}

/** What changing the terms on this day would carry into the new loan amount. */
export function amountCarriedOver(snapshot: Snapshot): Paise {
  return Math.max(0, snapshot.balance + snapshot.fees - snapshot.credit);
}

/** The due date of an instalment, counting from 1. Missed months can take the count past the planned end. */
export function instalmentDate(terms: Terms, number: number): Day {
  const first = previewPlan(terms).find((row) => row.total > 0)?.dueOn ?? terms.firstDueOn;
  let month = 0;
  while (addMonths(terms.firstDueOn, month) < first) month++;
  return addMonths(terms.firstDueOn, month + number - 1);
}

/** The monthly date after this one, keeping to the day of the month they agreed. */
export function instalmentAfter(terms: Terms, dueOn: Day): Day {
  let month = 0;
  while (addMonths(terms.firstDueOn, month) <= dueOn) month++;
  return addMonths(terms.firstDueOn, month);
}

export const previewPlan = (terms: Terms): PlanRow[] => new Loan(terms).plan();

/** The equal monthly payment these terms lead to. */
export const planEmi = (terms: Terms): Paise => previewPlan(terms).find((row) => row.total > 0)?.total ?? 0;

/**
 * How many months a chosen EMI takes, or null if 360 are not enough. The last payment is whatever
 * is left, which is normally smaller. Leftover paise join it instead of needing a month of their own.
 */
export function monthsForEmi(terms: Terms, emi: Paise): number | null {
  const plan = (instalments: number) => previewPlan({ ...terms, emi, instalments }).filter((row) => row.total > 0);
  const [first] = plan(360);
  if (!first) return null;
  if (first.balance === 0) return 1;
  // It must pay back some of the loan each month, not only the interest.
  if (first.principal <= 0) return null;

  // The amount borrowed once any holiday is over is what the EMI has to repay.
  const amount = first.principal + first.balance;
  const fits = (instalments: number) => emiFor(amount, terms.yearlyRate, instalments) <= emi;
  if (!fits(360)) return null;
  let low = 1;
  let high = 360;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (fits(middle)) high = middle;
    else low = middle + 1;
  }
  const small = (part: Paise) => part <= emi / 100;
  const last = (instalments: number) => plan(instalments).at(-1)!.total;
  // On long loans, rounding every month can add up to more than a small difference.
  while (low < 360 && !small(last(low) - emi)) low++;
  return low > 1 && last(low) <= 100 && small(last(low)) ? low - 1 : low;
}

/** The smallest EMI that repays the loan within 360 months. */
export function leastEmi(terms: Terms): Paise {
  let emi = planEmi({ ...terms, emi: undefined, instalments: 360 });
  while (monthsForEmi(terms, emi) === null) emi++;
  return emi;
}

/** Payments larger than the loan could take on the day they were made, with the most that was possible. */
export function firstTooLarge(terms: Terms, payments: Payment[], asOf: Day): { payment: Payment; most: Paise } | null {
  let found: { payment: Payment; most: Paise } | null = null;
  runLoan(terms, payments, [], asOf, (loan, payment) => {
    const most = found ? null : loan.limitFor(payment);
    if (most !== null) found = { payment, most };
  });
  return found;
}

/** The most that can be recorded as one payment on a day with this position. */
export const mostToPay = (s: Snapshot, kind: Payment["kind"]): Paise =>
  kind === "prepayment" ? s.toClose : Math.max(0, s.dueNow + sum(s.upcoming, (r) => r.total) - s.credit);

/** True when closing the loan now would cost less than keeping this money for later instalments. */
export const couldClose = (s: Snapshot, amount: Paise): boolean =>
  s.toClose > s.dueNow && amount >= s.toClose && s.toClose < mostToPay(s, "instalment");
