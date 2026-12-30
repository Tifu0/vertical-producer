import { type Currency, cents, integer, type Language, type Parsed, thousands } from "./language.js";

const SMALL =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " ",
  );
const TENS = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const MONTHS = "January February March April May June July August September October November December".split(
  " ",
);
const IRREGULAR: Record<string, string> = {
  one: "first",
  two: "second",
  three: "third",
  five: "fifth",
  eight: "eighth",
  nine: "ninth",
  twelve: "twelfth",
};

function cardinal(n: number): string {
  if (n < 20) return SMALL[n] ?? "";
  if (n < 100) return `${TENS[Math.floor(n / 10) - 2]}${n % 10 ? `-${SMALL[n % 10]}` : ""}`;
  for (const [size, name] of [
    [1e12, "trillion"],
    [1e9, "billion"],
    [1e6, "million"],
    [1000, "thousand"],
    [100, "hundred"],
  ] as const) {
    if (n >= size) {
      const rest = n % size;
      return `${cardinal(Math.floor(n / size))} ${name}${rest ? ` ${cardinal(rest)}` : ""}`;
    }
  }
  return "";
}

const ordinal = (n: number) =>
  cardinal(n).replace(/[a-z]+$/, (last) => IRREGULAR[last] ?? `${last.replace(/y$/, "ie")}th`);

/** 2026 → «twenty twenty-six», 1905 → «nineteen oh five», 2005 → «two thousand five». */
function year(n: number): string {
  if (n < 1100 || n > 2099 || (n >= 2000 && n < 2010)) return cardinal(n);
  const rest = n % 100;
  const tail = rest === 0 ? "hundred" : rest < 10 ? `oh ${cardinal(rest)}` : cardinal(rest);
  return `${cardinal(Math.floor(n / 100))} ${tail}`;
}

const decade = (n: number) =>
  year(n)
    .replace(/y$/, "ies")
    .replace(/(hundred|thousand|ten)$/, "$1s");

const spoken = (n: Parsed) =>
  `${cardinal(Number(n.int))}${n.frac ? ` point ${[...n.frac].map((d) => SMALL[Number(d)]).join(" ")}` : ""}`;

const quantity: Language["quantity"] = (n, singular, plural) =>
  `${spoken(n)} ${!n.frac && Number(n.int) === 1 ? singular : plural}`;

const CURRENCIES: Record<Currency, [string, string, string, string]> = {
  EUR: ["euro", "euros", "cent", "cents"],
  USD: ["dollar", "dollars", "cent", "cents"],
  GBP: ["pound", "pounds", "penny", "pence"],
};

const magnitude: Language["magnitude"] = (n, m) => {
  const whole = m === "thousand" ? thousands(n) : null;
  return whole ? spoken(whole) : `${spoken(n)} ${m}`;
};

function time(hour: number, minute: number, period?: "a" | "p"): string {
  // En inglés hablado se usan 12 horas: a partir de las 13, o a las 0, hace falta decir AM o PM.
  const suffix = period ?? (hour === 0 || hour === 24 ? "a" : hour > 12 ? "p" : undefined);
  const base = cardinal(hour % 12 || 12);
  const clock = minute ? `${base} ${minute < 10 ? "oh " : ""}${cardinal(minute)}` : base;
  if (suffix) return `${clock} ${suffix.toUpperCase()} M`;
  return minute ? clock : `${clock} o'clock`;
}

const date: Language["date"] = (d) =>
  `${MONTHS[d.month - 1]} ${ordinal(d.day)}${d.year === undefined ? "" : `, ${year(d.year)}`}`;

const MONTH_DAY = new RegExp(
  String.raw`\b(${MONTHS.map((m) => (m === "May" ? m : `${m}|${m.slice(0, 3)}`)).join("|")})\.? (\d{1,2})(?:st|nd|rd|th)?(?![\d\p{L}]|[.,:/]\d)(?:,? (\d{4})(?!\d))?`,
  "gu",
);

export const en: Language = {
  group: ",",
  dateOrder: "mdy",
  digits: SMALL.slice(0, 10),
  letter: (c) => c,
  spelled: new Set("AI API URL USB CPU GPU UI UX SEO CEO IP ID EU UK USA IOT".split(" ")),
  words: {
    point: "point",
    dot: "dot",
    slash: "slash",
    at: "at",
    minus: "minus",
    to: "to",
    by: "by",
    version: "version",
    number: "number",
    percent: "percent",
    and: "and",
  },
  symbols: {
    "€": "euros",
    $: "dollars",
    "£": "pounds",
    "%": "percent",
    "&": "and",
    "@": "at",
    "+": "plus",
    "=": "equals",
    "×": "by",
    "°": "degrees",
    "~": "about",
  },
  units: {
    km: ["kilometer", "kilometers"],
    m: ["meter", "meters"],
    cm: ["centimeter", "centimeters"],
    mm: ["millimeter", "millimeters"],
    mi: ["mile", "miles"],
    ft: ["foot", "feet"],
    km2: ["square kilometer", "square kilometers"],
    m2: ["square meter", "square meters"],
    m3: ["cubic meter", "cubic meters"],
    "km/h": ["kilometer per hour", "kilometers per hour"],
    mph: ["mile per hour", "miles per hour"],
    kg: ["kilogram", "kilograms"],
    g: ["gram", "grams"],
    mg: ["milligram", "milligrams"],
    lb: ["pound", "pounds"],
    lbs: ["pound", "pounds"],
    oz: ["ounce", "ounces"],
    l: ["liter", "liters"],
    L: ["liter", "liters"],
    ml: ["milliliter", "milliliters"],
    h: ["hour", "hours"],
    x: ["time", "times"],
    min: ["minute", "minutes"],
    s: ["second", "seconds"],
    sec: ["second", "seconds"],
    ms: ["millisecond", "milliseconds"],
    KB: ["kilobyte", "kilobytes"],
    MB: ["megabyte", "megabytes"],
    GB: ["gigabyte", "gigabytes"],
    TB: ["terabyte", "terabytes"],
    Hz: ["hertz", "hertz"],
    kHz: ["kilohertz", "kilohertz"],
    MHz: ["megahertz", "megahertz"],
    GHz: ["gigahertz", "gigahertz"],
    W: ["watt", "watts"],
    kW: ["kilowatt", "kilowatts"],
    kWh: ["kilowatt hour", "kilowatt hours"],
    fps: ["frame per second", "frames per second"],
    px: ["pixel", "pixels"],
    "°C": ["degree Celsius", "degrees Celsius"],
    "°F": ["degree Fahrenheit", "degrees Fahrenheit"],
    "°": ["degree", "degrees"],
  },
  before: (text) =>
    text
      .replace(/\be\.g\./gi, "for example")
      .replace(/\bi\.e\./gi, "that is")
      .replace(/\bvs\b\.?/gi, "versus")
      .replace(/\bno\.\s?(?=\d)/gi, "number ")
      .replace(MONTH_DAY, (whole, name, day, y) => {
        const d = Number(day);
        if (d < 1 || d > 31) return whole;
        const month = MONTHS.findIndex((m) => m.startsWith(name)) + 1;
        return date({ day: d, month, year: y && Number(y) });
      })
      .replace(/\b((?:1[1-9]|20)\d0)s\b/g, (_, n) => decade(Number(n)))
      .replace(/\b(the) '?([2-9]0)s\b/gi, (_, the, n) => `${the} ${cardinal(Number(n)).replace(/y$/, "ies")}`)
      .replace(/\b(\d{1,9})(?:st|nd|rd|th)\b/g, (_, n) => ordinal(Number(n)))
      .replace(/\/\s?(month|year|day|week|hour|person|user|minute|second)\b/g, " per $1")
      .replace(/\/\s?mo\b/g, " per month"),
  number: (n) => {
    const value = Number(n.int);
    // Entre 1900 y 2099 casi siempre es un año; las cantidades de ese tamaño suelen llevar coma.
    return !n.frac && value >= 1900 && value <= 2099 ? year(value) : spoken(n);
  },
  quantity,
  magnitude,
  money: (n, currency, m) => {
    const [one, many, cent, centMany] = CURRENCIES[currency];
    if (m) return `${magnitude(n, m, "")} ${many}`;
    const small = cents(n);
    if (small === null) return quantity(n, one, many);
    const units = quantity(integer(Number(n.int)), one, many);
    if (!small) return units;
    const change = quantity(integer(small), cent, centMany);
    return Number(n.int) ? `${units} and ${change}` : change;
  },
  date,
  time,
  duration: (h, m, s) =>
    `${quantity(integer(h), "hour", "hours")}, ${quantity(integer(m), "minute", "minutes")} and ${quantity(integer(s), "second", "seconds")}`,
  fraction: (num, den) => {
    const names: Record<number, [string, string]> = {
      2: ["half", "halves"],
      3: ["third", "thirds"],
      4: ["quarter", "quarters"],
    };
    const name = names[den];
    if (!name || num >= den) return `${cardinal(num)} out of ${cardinal(den)}`;
    return `${cardinal(num)} ${name[num === 1 ? 0 : 1]}`;
  },
};
