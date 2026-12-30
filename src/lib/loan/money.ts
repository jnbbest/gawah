/** Money is always a whole number of paise. */
export type Paise = number;

export function showMoney(paise: Paise): string {
  const whole = paise % 100 === 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

/** Reads "₹1,00,000.50" without ever using decimals for the sum. Returns null if it is not an amount. */
export function readMoney(text: string): Paise | null {
  const match = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(text.replace(/[₹,\s]/g, ""));
  return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : null;
}

/** Reads a percentage such as "12.5" as hundredths of a percent (1250). */
export function readPercent(text: string): number | null {
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text.replace(/[%\s]/g, ""));
  return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : null;
}

export const showPercent = (hundredths: number): string => `${Number((hundredths / 100).toFixed(2))}%`;
