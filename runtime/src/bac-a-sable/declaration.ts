import { estUneVerification } from "./verification.ts";

export const DECLARATION_BAC_A_SABLE = ".claude/brigade/bac-a-sable.json";

export type DeclarationBacASable = { ports: number[]; ecriture: string[]; verification: string[] };

export class DeclarationRefusee extends Error {}

const CLES = ["ports", "ecriture", "verification"];

const BOUCLE = /^(?:127\.0\.0\.1|\[::1\]|localhost):(.*)$/i;

const refus = (entree: string, limite: string) => new DeclarationRefusee(`\`${DECLARATION_BAC_A_SABLE}\`, ${entree} : ${limite} — la déclaration est refusée en entier`);

function port(brut: unknown): number {
  const dit = JSON.stringify(brut);
  let valeur: unknown = brut;
  if (typeof brut === "string") {
    const boucle = BOUCLE.exec(brut.trim());
    if (boucle === null) throw refus(`ports ${dit}`, "un port ne s'ouvre que sur la boucle locale (127.0.0.1, ::1, localhost), jamais sur 0.0.0.0 ni une adresse du réseau");
    valeur = /^[0-9]+$/.test(boucle[1] ?? "") ? Number(boucle[1]) : NaN;
  }
  if (typeof valeur !== "number" || !Number.isSafeInteger(valeur) || valeur < 1 || valeur > 65535) throw refus(`ports ${dit}`, "un port est un entier de 1 à 65535");
  return valeur;
}

function ecriture(brut: unknown): string {
  if (typeof brut !== "string" || brut.trim() === "") throw refus(`ecriture ${JSON.stringify(brut)}`, "un dossier se donne en chemin non vide");
  return brut.trim();
}

function commande(brut: unknown): string {
  const texte = ecriture(brut).replace(/\s+/g, " ");
  if (!estUneVerification(texte, [texte])) throw refus(`verification ${JSON.stringify(brut)}`, "une commande s'écrit en mots simples, le programme en tête, sans `;&|$`, redirection, guillemets, `..`, chemin absolu ou en `~`, affectation en tête");
  return texte;
}

export function lireDeclarationBacASable(texte: string | null | undefined): DeclarationBacASable | null {
  if (texte === null || texte === undefined) return null;
  let brut: unknown;
  try {
    brut = JSON.parse(texte);
  } catch (erreur) {
    throw refus("le fichier", `du JSON est attendu (${erreur instanceof Error ? erreur.message : String(erreur)})`);
  }
  if (typeof brut !== "object" || brut === null || Array.isArray(brut)) throw refus("le fichier", "un objet est attendu, avec `ports` et `ecriture`");
  const champs = brut as Record<string, unknown>;
  const inconnue = Object.keys(champs).find((cle) => !CLES.includes(cle));
  if (inconnue !== undefined) throw refus(`la clé « ${inconnue} »`, "clé inconnue — seules `ports`, `ecriture` et `verification` sont lues");
  for (const cle of CLES) if (champs[cle] !== undefined && !Array.isArray(champs[cle])) throw refus(`la clé « ${cle} »`, "une liste est attendue");
  return {
    ports: [...new Set(((champs.ports ?? []) as unknown[]).map(port))],
    ecriture: [...new Set(((champs.ecriture ?? []) as unknown[]).map(ecriture))],
    verification: [...new Set(((champs.verification ?? []) as unknown[]).map(commande))],
  };
}
