import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { readJson, writeWhole } from "../shared/index.ts";

export const ETAT = "etat.json", ISSUES = "issues", PAQUETS = "paquets";

export type Issue =
  | { quoi: "passee"; version: string; depuis: string | null; le: string }
  | { quoi: "revenue"; visee: string; restauree: string; motif: string; le: string; retour: string | null; servis?: string[] };

export type EtatMiseAJour = {
  installee: string | null;
  disponible: string | null;
  gelee: boolean;
  verifieeLe: string;
  verification: string | null;
  retenue: string | null;
  ratees: string[];
  derniere: Issue | null;
  essai?: { visee: string; depuis: string; servis: string[] } | null;
};

export const lireEtatMiseAJour = (dossier: string): EtatMiseAJour | null => readJson(join(dossier, ETAT), null);

export function ecrireEtatMiseAJour(dossier: string, etat: EtatMiseAJour): void {
  mkdirSync(dossier, { recursive: true, mode: 0o755 });
  writeWhole(join(dossier, ETAT), `${JSON.stringify(etat, null, 2)}\n`, 0o644);
}

export function noterIssue(dossier: string, issue: Issue): void {
  mkdirSync(dossier, { recursive: true, mode: 0o755 });
  appendFileSync(join(dossier, ISSUES), `${JSON.stringify(issue)}\n`, { mode: 0o644 });
}
