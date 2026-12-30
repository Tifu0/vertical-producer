export interface Parsed {
  /** Integer part, without thousands separators. */
  int: string;
  /** Decimals exactly as written; empty if there are none. */
  frac: string;
  /** Decimal separator the author used: in Spanish it changes how it is read. */
  point: "." | ",";
}

export type Magnitude = "thousand" | "million" | "billion";
export type Currency = "EUR" | "USD" | "GBP";
interface CalendarDate {
  day: number;
  month: number;
  year?: number;
}

/** What changes from one language to another. The order of the rules is shared and lives in index.ts. */
export interface Language {
  group: "." | ",";
  dateOrder: "dmy" | "mdy";
  digits: readonly string[];
  /** Name of each letter when spelling out acronyms. */
  letter: (upper: string) => string;
  /** Acronyms with vowels that are spelled out anyway. */
  spelled: ReadonlySet<string>;
  words: {
    point: string;
    dot: string;
    slash: string;
    at: string;
    minus: string;
    to: string;
    by: string;
    version: string;
    number: string;
    percent: string;
    and: string;
  };
  symbols: Readonly<Record<string, string>>;
  units: Readonly<Record<string, readonly [singular: string, plural: string]>>;
  /** The language's own rules, applied to the original text before any other. */
  before: (text: string) => string;
  /** `rest` is what follows the number: in Spanish it decides the gender. */
  number: (n: Parsed, rest: string) => string;
  quantity: (n: Parsed, singular: string, plural: string) => string;
  magnitude: (n: Parsed, m: Magnitude, rest: string) => string;
  money: (n: Parsed, currency: Currency, m?: Magnitude) => string;
  date: (d: CalendarDate) => string;
  time: (hour: number, minute: number, period?: "a" | "p") => string;
  duration: (h: number, m: number, s: number) => string;
  fraction: (num: number, den: number) => string;
}

export const integer = (n: number): Parsed => ({ int: String(n), frac: "", point: "." });

/** 1,5 mil → 1500. Returns null if the result is not an integer. */
export function thousands(n: Parsed): Parsed | null {
  if (n.frac.length > 3 || n.int.length > 12) return null;
  return integer(Number(n.int + n.frac.padEnd(3, "0")));
}

/** Cents only exist with one or two decimals. */
export function cents(n: Parsed): number | null {
  return n.frac.length > 2 ? null : Number(n.frac.padEnd(2, "0"));
}
