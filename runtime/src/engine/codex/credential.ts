import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readText } from "../../shared/index.ts";
import { holdToken } from "../../relay/index.ts";
import { KEY_VARIABLES, rulesFile } from "./launch.ts";

export const CREDENTIAL_FILE = "BRIGADE_CODEX_CREDENTIAL_FILE";
export const KEY_VARIABLE = "CODEX_API_KEY";

const read = (file: string | undefined): string | null => (file ? readText(file).trim() || null : null);

export function retain(env: Record<string, string | undefined>): void {
  for (const name of KEY_VARIABLES) holdToken(env[name]);
  const value = read(env[CREDENTIAL_FILE]);
  if (value === null) return;
  holdToken(value);
  try {
    const walk = (node: unknown): void => {
      if (typeof node === "string") holdToken(node);
      else if (node !== null && typeof node === "object") Object.values(node).forEach(walk);
    };
    walk(JSON.parse(value));
  } catch { }
}

export function privateHome(privateTemp: string, denied: readonly string[]): string {
  const home = join(privateTemp, "codex-home");
  mkdirSync(join(home, "rules"), { recursive: true, mode: 0o700 });
  writeFileSync(join(home, "rules", "brigade.rules"), rulesFile(denied), { mode: 0o600 });
  return home;
}

export function withCredential(base: NodeJS.ProcessEnv, env: Record<string, string | undefined>, privateTemp: string, denied: readonly string[]): NodeJS.ProcessEnv {
  retain(env);
  const home = privateHome(privateTemp, denied);
  const value = read(env[CREDENTIAL_FILE]);
  if (value === null) return { ...base, CODEX_HOME: home };
  if (!value.startsWith("{")) return { ...base, CODEX_HOME: home, [KEY_VARIABLE]: value };
  writeFileSync(join(home, "auth.json"), value, { mode: 0o600 });
  return { ...base, CODEX_HOME: home };
}
