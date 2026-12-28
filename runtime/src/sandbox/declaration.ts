import { isACheck } from "./verification.ts";

export const SANDBOX_DECLARATION = ".claude/brigade/bac-a-sable.json";

export type SandboxDeclaration = { ports: number[]; ecriture: string[]; verification: string[] };

export class RefusedDeclaration extends Error {}

const KEYS = ["ports", "ecriture", "verification"];

const LOOP = /^(?:127\.0\.0\.1|\[::1\]|localhost):(.*)$/i;

export const refusal = (entry: string, limit: string) => new RefusedDeclaration(`\`${SANDBOX_DECLARATION}\`, ${entry} : ${limit} — la déclaration est refusée en entier`);

function port(raw: unknown): number {
  const said = JSON.stringify(raw);
  let value: unknown = raw;
  if (typeof raw === "string") {
    const loop = LOOP.exec(raw.trim());
    if (loop === null) throw refusal(`ports ${said}`, "un port ne s'ouvre que sur la boucle locale (127.0.0.1, ::1, localhost), jamais sur 0.0.0.0 ni une adresse du réseau");
    value = /^[0-9]+$/.test(loop[1] ?? "") ? Number(loop[1]) : NaN;
  }
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > 65535) throw refusal(`ports ${said}`, "un port est un entier de 1 à 65535");
  return value;
}

function writing(raw: unknown): string {
  if (typeof raw !== "string" || raw.trim() === "") throw refusal(`ecriture ${JSON.stringify(raw)}`, "un dossier se donne en chemin non vide");
  return raw.trim();
}

function command(raw: unknown): string {
  const text = writing(raw).replace(/\s+/g, " ");
  if (!isACheck(text, [text])) throw refusal(`verification ${JSON.stringify(raw)}`, "une commande s'écrit en mots simples, le programme en tête, sans `;&|$`, redirection, guillemets, `..`, chemin absolu ou en `~`, affectation en tête");
  return text;
}

export function readSandboxDeclaration(text: string | null | undefined): SandboxDeclaration | null {
  if (text === null || text === undefined) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw refusal("le fichier", `du JSON est attendu (${error instanceof Error ? error.message : String(error)})`);
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw refusal("le fichier", "un objet est attendu, avec `ports` et `ecriture`");
  const fields = raw as Record<string, unknown>;
  const unknown = Object.keys(fields).find((key) => !KEYS.includes(key));
  if (unknown !== undefined) throw refusal(`la clé « ${unknown} »`, "clé inconnue — seules `ports`, `ecriture` et `verification` sont lues");
  for (const key of KEYS) if (fields[key] !== undefined && !Array.isArray(fields[key])) throw refusal(`la clé « ${key} »`, "une liste est attendue");
  return {
    ports: [...new Set(((fields.ports ?? []) as unknown[]).map(port))],
    ecriture: [...new Set(((fields.ecriture ?? []) as unknown[]).map(writing))],
    verification: [...new Set(((fields.verification ?? []) as unknown[]).map(command))],
  };
}
