import { AsyncEntry } from "@napi-rs/keyring";

/** `token-key` seals the tokens of the accounts; the rest belong to the apps that Germán registers. */
export type SecretName =
  | "token-key"
  | "cloudflare-token"
  | "youtube-client-id"
  | "youtube-client-secret"
  | "tiktok-client-id"
  | "tiktok-client-secret";

export type Secrets = {
  get: (name: SecretName) => Promise<string | null>;
  set: (name: SecretName, value: string) => Promise<void>;
};

const entry = (name: SecretName) => new AsyncEntry("vertical-studio", name);

/** The Windows Credential Manager. */
export const systemSecrets: Secrets = {
  get: (name) => entry(name).getPassword(),
  set: (name, value) => entry(name).setPassword(value),
};
