const VERSION = "v1";
const IV_BYTES = 12;

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export const newKey = () => toBase64(crypto.getRandomValues(new Uint8Array(32)));

export const importKey = (base64: string): Promise<CryptoKey> =>
  crypto.subtle.importKey("raw", fromBase64(base64), "AES-GCM", false, ["encrypt", "decrypt"]);

/** `place` says to which account and field the text belongs: moved to another row, it no longer opens. */
export async function encrypt(key: CryptoKey, text: string, place: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const additionalData = new TextEncoder().encode(place);
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData },
    key,
    new TextEncoder().encode(text),
  );
  return [VERSION, toBase64(iv), toBase64(new Uint8Array(data))].join(".");
}

export async function decrypt(key: CryptoKey, sealed: string, place: string): Promise<string> {
  const [version, iv, data] = sealed.split(".");
  if (version !== VERSION || !iv || !data) throw new Error("the stored token has an unknown format");
  const additionalData = new TextEncoder().encode(place);
  try {
    const text = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64(iv), additionalData },
      key,
      fromBase64(data),
    );
    return new TextDecoder().decode(text);
  } catch {
    throw new Error("the stored token cannot be opened with this key");
  }
}
