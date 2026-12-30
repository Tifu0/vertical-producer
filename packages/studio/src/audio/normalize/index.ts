import { SpokenText } from "@vs/contracts";
import { en } from "./en.js";
import { es } from "./es.js";
import type { Currency, Language, Magnitude, Parsed } from "./language.js";

const LANGUAGES = { es, en };

const NUM = String.raw`(?<![\d.,])(\d+(?:[.,]\d+)*)`;
const MAGNITUDE = String.raw`(?:\s?(k|K|M|B|bn|mil|millón|millones|thousand|million|billion)(?!\p{L}))?`;
const CURRENCY: Record<string, Currency> = {
  "€": "EUR",
  EUR: "EUR",
  euro: "EUR",
  euros: "EUR",
  $: "USD",
  USD: "USD",
  "£": "GBP",
  GBP: "GBP",
};
const DOMAIN = "com|es|io|app|dev|net|org|ai|co|me|gg|ly|tv|js";

/** With an international prefix, or in the usual groupings of Spain and the United States. */
const PHONE =
  /(?<![\d.,-])(?:\+\d{1,3}[ -]?\d(?:[ -]?\d){6,11}|[6-9]\d{2} \d{3} (?!000)\d{3}|\d{3}-\d{3}-\d{4})(?!\d|\s?[%€$£]|[ .,-]\d)/g;

/** Beyond fifteen digits precision is lost; with leading zeros it is a code. */
const isCode = (int: string) => int.length > 15 || /^0\d/.test(int);

/** `null` if it is not a number but a version or a list: 2.1.3, 1,2,3. */
function parse(token: string, group: "." | ","): Parsed | null {
  const seps = token.match(/[.,]/g) ?? [];
  const last = seps.at(-1) as "." | "," | undefined;
  if (!last) return { int: token, frac: "", point: "." };
  const other = last === "." ? "," : ".";
  const grouped = (text: string, sep: string) =>
    text.startsWith("0") ? false : new RegExp(`^\\d{1,3}(\\${sep}\\d{3})+$`).test(text);
  if (last === group && grouped(token, group)) {
    return { int: token.replaceAll(group, ""), frac: "", point: other };
  }
  const cut = token.lastIndexOf(last);
  const head = token.slice(0, cut);
  const frac = token.slice(cut + 1);
  if (seps.length === 1) return { int: head, frac, point: last };
  if (grouped(head, other)) return { int: head.replaceAll(other, ""), frac, point: last };
  return grouped(token, last) ? { int: token.replaceAll(last, ""), frac: "", point: other } : null;
}

const toMagnitude = (suffix: string): Magnitude =>
  /^(k|K|mil|thousand)$/.test(suffix)
    ? "thousand"
    : /^(M|millón|millones|million)$/.test(suffix)
      ? "million"
      : "billion";

const validDate = (day: number, month: number) => day >= 1 && day <= 31 && month >= 1 && month <= 12;

function links(text: string, { words }: Language): string {
  const domain = new RegExp(
    String.raw`(?:https?:\/\/)?(?:www\.)?((?:[\w-]+@)?[\p{L}\w-]*\p{L}[\p{L}\w-]*(?:\.[\p{L}\w-]+)*\.(?:${DOMAIN}))(?![\p{L}\w])(\/[^\s,;!?)»"]*)?`,
    "giu",
  );
  return text.replace(domain, (_, host: string, path = "") =>
    `${host}${path.replace(/[/.]+$/, "")}`
      .replaceAll(".", ` ${words.dot} `)
      .replaceAll("/", ` ${words.slash} `)
      .replaceAll("@", ` ${words.at} `),
  );
}

function datesAndTimes(text: string, lang: Language): string {
  const say = (whole: string, day: number, month: number, y?: string) => {
    const year = y === undefined ? undefined : Number(y.length === 2 ? `20${y}` : y);
    return validDate(day, month) ? lang.date({ day, month, year }) : whole;
  };
  const PERIOD = String.raw`(?:\s?(?:([ap])\.\s?m\.|([ap])m(?!\p{L})))`;
  const period = (a?: string, b?: string) => (a ?? b)?.toLowerCase() as "a" | "p" | undefined;
  return text
    .replace(/(?<!\d)24\/7(?!\d)/g, "24 7")
    .replace(/(?<![\d-])(\d{4})-(\d{2})-(\d{2})(?![\d-])/g, (w, y, m, d) => say(w, Number(d), Number(m), y))
    .replace(
      /(?<![\d./-])(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})(?![\d/-]|\.\d)/g,
      (w, a: string, sep, b: string, y: string) => {
        // "1.2.10" is a version: with dots it is only a date if the year is complete.
        if (sep === "." && y.length === 2) return w;
        const monthFirst = lang.dateOrder === "mdy" ? Number(a) <= 12 : Number(b) > 12;
        return monthFirst ? say(w, Number(b), Number(a), y) : say(w, Number(a), Number(b), y);
      },
    )
    .replace(/(?<![\d./])(\d{1,2})\/(\d{1,2})(?![\d/]|[.,]\d)/g, (_, a: string, b: string) => {
      const [x, y] = [Number(a), Number(b)];
      const looksLikeDate = a.startsWith("0") || b.startsWith("0") || x > 12 || y > 12;
      if (looksLikeDate) {
        const monthFirst = lang.dateOrder === "mdy" ? x <= 12 : y > 12;
        const [day, month] = monthFirst ? [y, x] : [x, y];
        if (validDate(day, month)) return lang.date({ day, month });
      }
      return lang.fraction(x, y);
    })
    .replace(/(?<![\d:])(\d{1,2}):([0-5]\d):([0-5]\d)(?![\d:])/g, (_, h, m, s) =>
      lang.duration(Number(h), Number(m), Number(s)),
    )
    .replace(
      new RegExp(
        String.raw`(?<![\d:.,])(\d{1,2}):([0-5]\d)(?![\d:])(?:${PERIOD}|\s?h(?:rs?|oras)?(?!\p{L}))?`,
        "giu",
      ),
      (w, h, m, a, b) => (Number(h) > 24 ? w : lang.time(Number(h), Number(m), period(a, b))),
    )
    .replace(new RegExp(String.raw`(?<![\d:.,])(\d{1,2})${PERIOD}`, "giu"), (w, h, a, b) =>
      Number(h) < 1 || Number(h) > 12 ? w : lang.time(Number(h), 0, period(a, b)),
    )
    .replace(/(?<=\d):(?=\d)/g, " ");
}

function amounts(text: string, lang: Language): string {
  const { words } = lang;
  const units = Object.keys(lang.units)
    .sort((a, b) => b.length - a.length)
    .join("|");
  const read = (token: string, then: (n: Parsed) => string, group = lang.group) => {
    const n = parse(token, group);
    return n && !isCode(n.int) ? then(n) : null;
  };
  return (
    text
      .replace(/(\d\s?[%€$£]?)(?:[-–—]| [-–—] )(?=[€$£]?\d)/g, `$1 ${words.to} `)
      .replace(/(?<![\p{L}\d])[-−](?=[€$£]?\d)/gu, `${words.minus} `)
      .replace(/(\d)\s?[x×]\s?(?=\d)/g, `$1 ${words.by} `)
      // A leading symbol is the English format: "$1,500" is fifteen hundred in Spanish too.
      .replace(
        new RegExp(String.raw`([€$£])\s?${NUM}${MAGNITUDE}`, "gu"),
        (w, c, n, m) =>
          read(
            n,
            (v) => lang.money(v, CURRENCY[c] as Currency, m && toMagnitude(m)),
            /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(n) ? "," : lang.group,
          ) ?? w,
      )
      .replace(
        new RegExp(String.raw`${NUM}${MAGNITUDE}\s?(€|\$|£|(?:EUR|USD|GBP|euros?)(?!\p{L}))`, "gu"),
        (w, n, m, c) => read(n, (v) => lang.money(v, CURRENCY[c] as Currency, m && toMagnitude(m))) ?? w,
      )
      .replace(
        new RegExp(String.raw`${NUM}\s?%`, "g"),
        (w, n) => read(n, (v) => `${lang.number(v, "")} ${words.percent}`) ?? w,
      )
      .replace(new RegExp(String.raw`${NUM}\s?(${units})(?![\p{L}\d])`, "gu"), (w, n, u) => {
        const [one, many] = lang.units[u] ?? ["", ""];
        return read(n, (v) => lang.quantity(v, one, many)) ?? w;
      })
      // 2K, 4K and 8K are resolutions, not thousands.
      .replace(
        /(?<![\d.,])(?![248]K)(\d+(?:[.,]\d+)?)(k|K|M)(?![\p{L}\d])/gu,
        (w, n, m, at: number, all: string) =>
          read(n, (v) => lang.magnitude(v, toMagnitude(m), all.slice(at + w.length))) ?? w,
      )
  );
}

function spell(text: string, lang: Language): string {
  const letters = (word: string) => [...word].map(lang.letter).join(" ");
  return text
    .replace(/(?<!\p{L})v\.?\s?(?=\d)/giu, `${lang.words.version} `)
    .replace(/#\s?(?=\d)/g, `${lang.words.number} `)
    .replace(/#(?=\p{L})/gu, "hashtag ")
    .replace(/(?<!\p{L})\p{Lu}(?=-?\d)/gu, letters)
    .replace(/(?<=\d)\p{Lu}(?!\p{L})/gu, (c) => ` ${letters(c)}`)
    .replace(/(?<=\p{L})-?(?=\d)/gu, " ")
    .replace(/(?<=\d)-?(?=\p{L})/gu, " ")
    .replace(/(?<!\p{L})(\p{Lu}{2,6})(s?)(?!\p{L})/gu, (word, caps: string, plural: string) => {
      if (/[AEIOUYÁÉÍÓÚ]/.test(caps) && !lang.spelled.has(caps)) return word;
      // Spanish acronyms do not change in the plural: «los pe de efe».
      return letters(caps) + (lang === en ? plural : "");
    });
}

function numbers(text: string, lang: Language): string {
  const digits = (code: string) => [...code].map((d) => lang.digits[Number(d)]).join(" ");
  const say = (token: string, rest: string): string => {
    const n = parse(token, lang.group);
    if (n && !isCode(n.int)) return lang.number(n, rest);
    if (n) return digits(n.int) + (n.frac && ` ${lang.words.point} ${digits(n.frac)}`);
    return token
      .split(/([.,])/)
      .map((p) => (p === "." ? ` ${lang.words.point} ` : p === "," ? ", " : say(p, "")))
      .join("");
  };
  return text.replace(/\d+(?:[.,]\d+)*/g, (token, at: number, all: string) =>
    say(token, all.slice(at + token.length)),
  );
}

/**
 * Turns a text into what the voice must say: no digits or symbols.
 * Throws if there is nothing left to say or if it does not fit in a scene.
 */
export function normalize(text: string, locale: keyof typeof LANGUAGES): string {
  const lang: Language = LANGUAGES[locale];
  let t = text
    // Thousands separated by a space. With a plain one only if it ends in 000, so it is not mistaken for a phone number.
    .replace(/(?<=\d)[\u00a0\u202f\u2009](?=\d{3}(?!\d))/g, "")
    .replace(/(?<![\d.,])\d{1,3}(?: \d{3})* 000(?![\d.,]*\d)/g, (n) => n.replaceAll(" ", ""))
    .replace(PHONE, (phone) =>
      phone
        .split(/[ -]/)
        .map((group) => group.replace(/\d/g, (d) => ` ${lang.digits[Number(d)]}`))
        .join(","),
    )
    .replace(/[™®©]/g, "")
    .replace(/\bC#/g, "C sharp")
    .replace(/(\d)([½⅓⅔¼¾])/g, `$1 ${lang.words.and} $2`);
  // NFKC turns "º" into "o" and "m²" into "m2": the language's own rules go first.
  t = lang
    .before(t)
    .replace(/(?<=\d)[²³]/g, " ")
    .normalize("NFKC")
    .replace(/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u200d|\ufe0f/gu, "")
    .replaceAll("⁄", "/");
  t = numbers(spell(amounts(datesAndTimes(links(t, lang), lang), lang), lang), lang);
  t = t
    .replace(/[€$£%&@+=×°~]/g, (s) => ` ${lang.symbols[s]} `)
    .replace(/[#/\\*_`|^<>[\]{}]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/ (?=[,.;:!?)»])/g, "")
    .trim();
  if (!/\p{L}/u.test(t)) throw new Error(`There is nothing to say in "${text}"`);
  if (!SpokenText.safeParse(t).success) {
    throw new Error(`The spoken text takes ${t.length} and the maximum is 600 characters per scene`);
  }
  return t;
}
