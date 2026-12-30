export interface Parsed {
  /** Parte entera, sin separadores de miles. */
  int: string;
  /** Decimales tal como se escribieron; vacío si no hay. */
  frac: string;
  /** Separador decimal que usó el autor: en español cambia cómo se lee. */
  point: "." | ",";
}

export type Magnitude = "thousand" | "million" | "billion";
export type Currency = "EUR" | "USD" | "GBP";
interface CalendarDate {
  day: number;
  month: number;
  year?: number;
}

/** Lo que cambia de un idioma a otro. El orden de las reglas es común y está en index.ts. */
export interface Language {
  group: "." | ",";
  dateOrder: "dmy" | "mdy";
  digits: readonly string[];
  /** Nombre de cada letra al deletrear siglas. */
  letter: (upper: string) => string;
  /** Siglas con vocales que aun así se deletrean. */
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
  /** Reglas propias, sobre el texto original y antes que ninguna otra. */
  before: (text: string) => string;
  /** `rest` es lo que sigue al número: en español decide el género. */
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

/** 1,5 mil → 1500. Devuelve null si no da un entero. */
export function thousands(n: Parsed): Parsed | null {
  if (n.frac.length > 3 || n.int.length > 12) return null;
  return integer(Number(n.int + n.frac.padEnd(3, "0")));
}

/** Los céntimos solo existen con uno o dos decimales. */
export function cents(n: Parsed): number | null {
  return n.frac.length > 2 ? null : Number(n.frac.padEnd(2, "0"));
}
