import { type Currency, cents, integer, type Language, type Parsed, thousands } from "./language.js";

type Form = "uno" | "un" | "una";

const SMALL =
  "cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis diecisiete dieciocho diecinueve veinte veintiuno veintidós veintitrés veinticuatro veinticinco veintiséis veintisiete veintiocho veintinueve".split(
    " ",
  );
const TENS = ["treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"];
const HUNDREDS =
  "ciento doscientos trescientos cuatrocientos quinientos seiscientos setecientos ochocientos novecientos".split(
    " ",
  );
const MONTHS =
  "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split(" ");
const ORDINALS =
  "primero segundo tercero cuarto quinto sexto séptimo octavo noveno décimo undécimo duodécimo decimotercero decimocuarto decimoquinto decimosexto decimoséptimo decimoctavo decimonoveno vigésimo".split(
    " ",
  );
const LETTERS: Record<string, string> = Object.fromEntries(
  "A:a B:be C:ce D:de E:e F:efe G:ge H:hache I:i J:jota K:ka L:ele M:eme N:ene Ñ:eñe O:o P:pe Q:cu R:erre S:ese T:te U:u V:uve W:uve_doble X:equis Y:i_griega Z:zeta"
    .split(" ")
    .map((pair) => pair.replace("_", " ").split(":") as [string, string]),
);

function belowThousand(n: number, form: Form): string {
  if (n === 100) return "cien";
  if (n > 100) {
    const hundred = HUNDREDS[Math.floor(n / 100) - 1] ?? "";
    const rest = n % 100;
    return `${form === "una" ? hundred.replace(/os$/, "as") : hundred}${rest ? ` ${belowThousand(rest, form)}` : ""}`;
  }
  if (n >= 30) {
    const ten = TENS[Math.floor(n / 10) - 3] ?? "";
    return n % 10 ? `${ten} y ${belowThousand(n % 10, form)}` : ten;
  }
  if (n === 1) return form;
  if (n === 21) return form === "un" ? "veintiún" : `veinti${form}`;
  return SMALL[n] ?? "";
}

function cardinal(n: number, form: Form = "uno"): string {
  if (n === 0) return "cero";
  const parts: string[] = [];
  const scale = (value: number, one: string, many: string) => {
    if (value) parts.push(value === 1 ? one : `${cardinal(value, "un")} ${many}`);
  };
  scale(Math.floor(n / 1e12), "un billón", "billones");
  scale(Math.floor((n % 1e12) / 1e6), "un millón", "millones");
  const thousand = Math.floor((n % 1e6) / 1000);
  if (thousand)
    parts.push(thousand === 1 ? "mil" : `${belowThousand(thousand, form === "una" ? "una" : "un")} mil`);
  if (n % 1000) parts.push(belowThousand(n % 1000, form));
  return parts.join(" ");
}

function withDecimals(n: Parsed): string {
  const digits = [...n.frac].map((d) => SMALL[Number(d)]).join(" ");
  const frac = n.frac.length <= 2 && !n.frac.startsWith("0") ? cardinal(Number(n.frac)) : digits;
  return `${cardinal(Number(n.int))} ${n.point === "," ? "coma" : "punto"} ${frac}`;
}

/** «un millón de euros», but «un millón doscientos mil euros». */
const link = (n: Parsed) => (!n.frac && Number(n.int) >= 1e6 && Number(n.int) % 1e6 === 0 ? " de" : "");

const NOT_A_NOUN = new Set(
  "a al ante bajo con contra coma cada como cuando de del desde donde e el ella en entre es era eran están está fue ha han hasta hay la las lo los más me menos muy ni no o para pero por porque punto que se según si sí sin sobre son su sus te tras u un una uno y ya".split(
    " ",
  ),
);
const FEMININE_WORDS =
  /^(?:apis?|fotos?|motos?|manos?|pymes?|url|urls|app|apps|web|webs|vez|veces|imagen|imágenes|red|redes|clase|clases|clave|claves|noche|noches|tarde|tardes|parte|partes|voz|voces|calle|calles|serie|series|base|bases|frase|frases|llave|llaves|variante|variantes|fuente|fuentes)$/;
const FEMININE_ENDING = /(?:as?|[cgstx]i[oó]n(?:es)?|dad(?:es)?|tud(?:es)?)$/;
const MASCULINE_IN_A =
  /^(?:días?|mapas?|planetas?|(?:.*(?:problema|programa|sistema|idioma|diagrama|esquema|síntoma|dilema|poema|clima|aroma|diploma)|tema|lema)s?)$/;

/** Form of «uno» required by what follows: «veintiuna fotos», «veintiún vídeos», «uno de cada diez». */
function formFor(rest: string): Form {
  const beyondRange = rest.replace(/^ (?:a|o|u|y) [\d.,]+(?= )/, "");
  const noun = /^ (?:mil )?(\p{L}+)/u.exec(beyondRange)?.[1]?.toLowerCase();
  if (!noun || NOT_A_NOUN.has(noun)) return "uno";
  const feminine = FEMININE_WORDS.test(noun) || (FEMININE_ENDING.test(noun) && !MASCULINE_IN_A.test(noun));
  if (feminine) return "una";
  return beyondRange === rest ? "un" : "uno";
}

/** The feminine ones among the units and currencies in this file. */
const isFeminine = (noun: string) => /^(?:hora|libra|vez)$/.test(noun);

function quantity(n: Parsed, singular: string, plural: string): string {
  if (n.frac) return `${withDecimals(n)} ${plural}`;
  const value = Number(n.int);
  const form = isFeminine(singular) ? "una" : "un";
  return `${cardinal(value, form)}${link(n)} ${value === 1 ? singular : plural}`;
}

const CURRENCIES: Record<Currency, [string, string, string, string]> = {
  EUR: ["euro", "euros", "céntimo", "céntimos"],
  USD: ["dólar", "dólares", "centavo", "centavos"],
  GBP: ["libra", "libras", "penique", "peniques"],
};

const magnitude: Language["magnitude"] = (n, m, rest) => {
  if (m === "thousand") {
    const whole = thousands(n);
    return whole ? cardinal(Number(whole.int), formFor(rest)) : `${withDecimals(n)} mil`;
  }
  const number = n.frac ? withDecimals(n) : cardinal(Number(n.int), "un");
  if (m === "billion") return `${!n.frac && Number(n.int) === 1 ? "" : `${number} `}mil millones`;
  return `${number} ${!n.frac && Number(n.int) === 1 ? "millón" : "millones"}`;
};

function roman(text: string): number {
  const values: Record<string, number> = { I: 1, V: 5, X: 10, L: 50 };
  const digits = [...text].map((c) => values[c] ?? 0);
  return digits.reduce((sum, v, i) => sum + (v < (digits[i + 1] ?? 0) ? -v : v), 0);
}

function ordinal(n: number, suffix: string): string {
  const word = ORDINALS[n - 1];
  if (!word) return cardinal(n, suffix === "ª" ? "una" : "uno");
  if (suffix === "ª") return word.replace(/o$/, "a");
  return suffix === "º" ? word : word.replace(/(primer|tercer)o$/, "$1");
}

export const es: Language = {
  group: ".",
  dateOrder: "dmy",
  digits: SMALL.slice(0, 10),
  letter: (c) => LETTERS[c] ?? c,
  spelled: new Set(["IA", "URL", "USB", "CPU", "GPU", "UE", "UI", "UX", "IP", "ID", "ADN"]),
  words: {
    point: "punto",
    dot: "punto",
    slash: "barra",
    at: "arroba",
    minus: "menos",
    to: "a",
    by: "por",
    version: "versión",
    number: "número",
    percent: "por ciento",
    and: "y",
  },
  symbols: {
    "€": "euros",
    $: "dólares",
    "£": "libras",
    "%": "por ciento",
    "&": "y",
    "@": "arroba",
    "+": "más",
    "=": "es igual a",
    "×": "por",
    "°": "grados",
    "~": "aproximadamente",
  },
  units: {
    km: ["kilómetro", "kilómetros"],
    m: ["metro", "metros"],
    cm: ["centímetro", "centímetros"],
    mm: ["milímetro", "milímetros"],
    km2: ["kilómetro cuadrado", "kilómetros cuadrados"],
    m2: ["metro cuadrado", "metros cuadrados"],
    m3: ["metro cúbico", "metros cúbicos"],
    "km/h": ["kilómetro por hora", "kilómetros por hora"],
    kg: ["kilogramo", "kilogramos"],
    g: ["gramo", "gramos"],
    mg: ["miligramo", "miligramos"],
    l: ["litro", "litros"],
    L: ["litro", "litros"],
    ml: ["mililitro", "mililitros"],
    h: ["hora", "horas"],
    x: ["vez", "veces"],
    min: ["minuto", "minutos"],
    s: ["segundo", "segundos"],
    seg: ["segundo", "segundos"],
    ms: ["milisegundo", "milisegundos"],
    KB: ["kilobyte", "kilobytes"],
    MB: ["megabyte", "megabytes"],
    GB: ["gigabyte", "gigabytes"],
    TB: ["terabyte", "terabytes"],
    Hz: ["hercio", "hercios"],
    kHz: ["kilohercio", "kilohercios"],
    MHz: ["megahercio", "megahercios"],
    GHz: ["gigahercio", "gigahercios"],
    W: ["vatio", "vatios"],
    kW: ["kilovatio", "kilovatios"],
    kWh: ["kilovatio hora", "kilovatios hora"],
    fps: ["fotograma por segundo", "fotogramas por segundo"],
    px: ["píxel", "píxeles"],
    "°C": ["grado centígrado", "grados centígrados"],
    "°F": ["grado Fahrenheit", "grados Fahrenheit"],
    "°": ["grado", "grados"],
  },
  before: (text) =>
    text
      .replace(/\bEE\.?\s?UU\.?/g, "Estados Unidos")
      .replace(/\bp\.\s?ej\./gi, "por ejemplo")
      .replace(/\baprox\./gi, "aproximadamente")
      .replace(/\bvs\b\.?/gi, "versus")
      .replace(/\bn\.?[º°]\s?(?=\d)/gi, "número ")
      .replace(/\b(\d{1,2})\.?([ºª])/g, (_, n, suffix) => ordinal(Number(n), suffix))
      .replace(/\b(\d{1,2})\.?er\b/g, (_, n) => ordinal(Number(n), "er"))
      .replace(/\b(siglo) ([IVXL]+)\b/gi, (_, word, n) => `${word} ${cardinal(roman(n.toUpperCase()))}`)
      .replace(/\/\s?(mes|año|día)(?!\p{L})/gu, " al $1")
      .replace(/\/\s?semana\b/g, " a la semana")
      .replace(/(?<=[\d€$£]\s?)\/\s?(hora|persona|usuario|minuto|segundo)\b/g, " por $1"),
  number: (n, rest) => {
    if (n.frac) return withDecimals(n);
    const form = formFor(rest);
    return `${cardinal(Number(n.int), form)}${form === "uno" ? "" : link(n)}`;
  },
  quantity,
  magnitude,
  money: (n, currency, m) => {
    const [one, many, cent, centMany] = CURRENCIES[currency];
    if (m === "thousand") {
      const whole = thousands(n);
      return whole ? quantity(whole, one, many) : `${withDecimals(n)} mil ${many}`;
    }
    if (m) return `${magnitude(n, m, "")} de ${many}`;
    const small = cents(n);
    if (small === null) return quantity(n, one, many);
    const units = quantity(integer(Number(n.int)), one, many);
    if (!small) return units;
    const change = quantity(integer(small), cent, centMany);
    return Number(n.int) ? `${units} con ${change}` : change;
  },
  date: ({ day, month, year }) =>
    `${cardinal(day)} de ${MONTHS[month - 1]}${year === undefined ? "" : ` de ${cardinal(year)}`}`,
  time: (hour, minute, period) => {
    const spoken = `${cardinal(hour, "una")}${minute ? ` ${minute < 10 ? "cero " : ""}${cardinal(minute)}` : ""}`;
    if (!period) return spoken;
    if (period === "a") return `${spoken} de la ${hour === 12 ? "noche" : "mañana"}`;
    if (hour === 12) return `${spoken} del mediodía`;
    return `${spoken} de la ${hour >= 8 && hour < 12 ? "noche" : "tarde"}`;
  },
  duration: (h, m, s) =>
    `${quantity(integer(h), "hora", "horas")}, ${quantity(integer(m), "minuto", "minutos")} y ${quantity(integer(s), "segundo", "segundos")}`,
  fraction: (num, den) => {
    const names: Record<number, string> = { 2: "medio", 3: "tercio", 4: "cuarto" };
    const name = names[den];
    if (!name || num >= den) return `${cardinal(num)} sobre ${cardinal(den)}`;
    return `${cardinal(num, "un")} ${name}${num === 1 ? "" : "s"}`;
  },
};
