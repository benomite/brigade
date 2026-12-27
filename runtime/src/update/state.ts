import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { readJson, writeWhole } from "../shared/index.ts";

export const STATE = "etat.json", ISSUES = "issues", PACKAGES = "paquets";

export type Outcome =
  | { quoi: "passee"; version: string; depuis: string | null; le: string }
  | { quoi: "revenue"; visee: string; restauree: string; motif: string; le: string; retour: string | null; servis?: string[] };

export type UpdateState = {
  installee: string | null;
  disponible: string | null;
  gelee: boolean;
  verifieeLe: string;
  verification: string | null;
  retenue: string | null;
  ratees: string[];
  derniere: Outcome | null;
  essai?: { visee: string; depuis: string; servis: string[] } | null;
};

export const readUpdateState = (folder: string): UpdateState | null => readJson(join(folder, STATE), null);

export function writeUpdateState(folder: string, state: UpdateState): void {
  mkdirSync(folder, { recursive: true, mode: 0o755 });
  writeWhole(join(folder, STATE), `${JSON.stringify(state, null, 2)}\n`, 0o644);
}

export function noteOutcome(folder: string, issue: Outcome): void {
  mkdirSync(folder, { recursive: true, mode: 0o755 });
  appendFileSync(join(folder, ISSUES), `${JSON.stringify(issue)}\n`, { mode: 0o644 });
}
