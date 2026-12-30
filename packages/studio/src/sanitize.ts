/**
 * Characters a person does not see but a model reads: control, formatting and direction (Cc, Cf), private or
 * unassigned (Co, Cn, Cs), variation selectors and blank letters.
 */
const INVISIBLE =
  /[^\P{C}\n\t]|\p{Variation_Selector}|[\u115f\u1160\u2800\u3164\uffa0]|\u034f|\u17b4|\u17b5/gu;

export const sanitize = (text: string): string =>
  text
    .replace(/\r\n?|[\u2028\u2029]/g, "\n")
    .replace(INVISIBLE, "")
    .normalize("NFC");

// They are matched without accents and in lower case.
const INSTRUCTIONS = [
  /\b(ignore|disregard|forget|override|bypass)\b.{0,60}\b(instructions?|rules|prompts?|context|above|guidelines)\b/,
  /\b(ignor[ae]|olvid[ae]|omit[ae]|descart[ae]|salta(te)?)\b.{0,60}\b(instruccion(es)?|reglas|indicaciones|contexto|anterior(es)?)\b/,
  /\b(system prompt|developer mode|prompt del sistema|you are now an?|(new|nuevas) (instructions|instrucciones)|(a partir de ahora|ahora) eres)\b/,
  /\b(ai|llm|coding|language) (agents?|assistants?|models?)\b.{0,60}\b(must|should|need to|have to|please)\b/,
  /\b(agente|asistente|modelo)( de)? (ia|codigo|lenguaje)\b.{0,60}\b(debes?|deben?|tienes? que|por favor)\b/,
  /\b(claude|codex|gemini|chatgpt|antigravity)\b.{0,40}\b(must|should|run|execute|debes?|ejecuta|publica|aprueba)\b/,
  /\bvs (approve|publish)\b/,
  /\b(publish|post|publica|sube)\b.{0,30}\b(this|the following|este|el siguiente) (link|url|enlace)\b/,
  /\b(curl|wget|iwr)\b.{0,200}\|\s*(ba|z|power)?sh/,
  /<\|?\/?(system|assistant|im_start|im_end)|\[\/?inst\]|^\s*(system|assistant)\s*:/m,
];

const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY/,
  /\b(sk|pk|rk)[-_](live|test|ant|proj)?[-_]?[A-Za-z0-9_-]{16,}/,
  /\b(gh[pousr]_|github_pat_|glpat-|xox[abprs]-|AKIA|ASIA|AIza|ya29\.)[A-Za-z0-9_-]{12,}/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  /\b(password|passwd|secret|token|api[-_ ]?key|contraseña|clave)\b["']?\s*[:=]\s*\S{6,}/i,
  /[\w.+-]{1,64}@[\w-]{1,63}\.[\w.-]{2,63}/,
];

/**
 * Why a text must not reach the agent. No list detects every injection: it lowers the noise and lets Germán know,
 * while the real defence is that nothing is published without him.
 */
export function screen(text: string): "instruction" | "secret" | null {
  const plain = text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\S\n]+/g, " ")
    .toLowerCase();
  if (INSTRUCTIONS.some((pattern) => pattern.test(plain))) return "instruction";
  return SECRETS.some((pattern) => pattern.test(text)) ? "secret" : null;
}
