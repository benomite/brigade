// Codex's credential: an OpenAI key, or the `auth.json` of a ChatGPT login, kept alone in the file that `BRIGADE_CODEX_CREDENTIAL_FILE`
// names (readable by the service account only). It is read again at each launch and handed to that agent only: a key as `CODEX_API_KEY`,
// a login as the `auth.json` of a private `CODEX_HOME` under the agent's own temporary root.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { retenirJeton } from "../../identifiants.ts";
import { KEY_VARIABLES, rulesFile } from "./launch.ts";

export const CREDENTIAL_FILE = "BRIGADE_CODEX_CREDENTIAL_FILE";
export const KEY_VARIABLE = "CODEX_API_KEY";

const read = (file: string | undefined): string | null => {
  if (!file) return null;
  try { return readFileSync(file, "utf8").trim() || null; } catch { return null; }
};

// What the file holds is retained (masked everywhere), and for a login each secret field of the JSON too.
export function retain(env: Record<string, string | undefined>): void {
  for (const name of KEY_VARIABLES) retenirJeton(env[name]);
  const value = read(env[CREDENTIAL_FILE]);
  if (value === null) return;
  retenirJeton(value);
  try {
    const walk = (node: unknown): void => {
      if (typeof node === "string") retenirJeton(node);
      else if (node !== null && typeof node === "object") Object.values(node).forEach(walk);
    };
    walk(JSON.parse(value));
  } catch { /* a key, not a login */ }
}

// `base` with a private `CODEX_HOME` (rules refusing `denied`, and the login if the file holds one) and the credential read now from
// the file `env` names.
export function withCredential(base: NodeJS.ProcessEnv, env: Record<string, string | undefined>, privateTemp: string, denied: readonly string[]): NodeJS.ProcessEnv {
  retain(env);
  const home = join(privateTemp, "codex-home");
  mkdirSync(join(home, "rules"), { recursive: true, mode: 0o700 });
  writeFileSync(join(home, "rules", "brigade.rules"), rulesFile(denied), { mode: 0o600 });
  const value = read(env[CREDENTIAL_FILE]);
  if (value === null) return { ...base, CODEX_HOME: home };
  if (!value.startsWith("{")) return { ...base, CODEX_HOME: home, [KEY_VARIABLE]: value };
  writeFileSync(join(home, "auth.json"), value, { mode: 0o600 });
  return { ...base, CODEX_HOME: home };
}
