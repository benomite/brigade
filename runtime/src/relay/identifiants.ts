export const LONGUEUR_MIN_DU_JETON = 40, DEBUT_DE_JETON = "sk-ant-";
const TYPE_MAX = 8;
const JETON = new RegExp(`${DEBUT_DE_JETON}[a-z]{2,${TYPE_MAX}}\\d{2}-[A-Za-z0-9_-]{${LONGUEUR_MIN_DU_JETON},}`);
const DEBUT_MAX = DEBUT_DE_JETON.length + TYPE_MAX + 3 + LONGUEUR_MIN_DU_JETON - 1;
const SUITE_DU_DEBUT = new RegExp(`^(?:[a-z]{0,${TYPE_MAX}}|[a-z]{2,${TYPE_MAX}}\\d(?:\\d(?:-.*)?)?)$`);
const debutPossible = (fin: string) =>
  fin.length <= DEBUT_DE_JETON.length ? DEBUT_DE_JETON.startsWith(fin) : fin.startsWith(DEBUT_DE_JETON) && SUITE_DU_DEBUT.test(fin.slice(DEBUT_DE_JETON.length));

export function jetonEnSuspens(suite: string): number | undefined {
  if (JETON.test(suite)) return undefined;
  for (let debut = Math.max(0, suite.length - DEBUT_MAX); debut < suite.length; debut++) if (debutPossible(suite.slice(debut))) return debut;
  return undefined;
}

export const octetDeJeton = (octet: number) =>
  (octet >= 0x30 && octet <= 0x39) || (octet >= 0x41 && octet <= 0x5a) || (octet >= 0x61 && octet <= 0x7a) || octet === 0x5f || octet === 0x2d;

export const JETON_MASQUE = "[jeton Claude masqué]";

const JETONS = new RegExp(JETON.source, "g");
const STRUCTURES = /claudeAiOauth\\*"?\s*:\s*\{[^{}]*/g;
const VALEURS = /((?:access|refresh)Token\\*"\s*:\s*\\*")[^"\\\s]{20,}/g;

const JETONS_CONNUS: string[] = [];

export const LONGUEUR_MIN_D_UNE_VALEUR = 8;

export function retenirJeton(valeur: string | undefined): void {
  const jeton = valeur?.trim();
  if (!jeton || jeton.length < LONGUEUR_MIN_D_UNE_VALEUR) return;
  for (const forme of new Set([jeton, JSON.stringify(jeton).slice(1, -1)])) if (!JETONS_CONNUS.includes(forme)) JETONS_CONNUS.push(forme);
  JETONS_CONNUS.sort((a, b) => b.length - a.length);
}

export function masquerIdentifiants(texte: string): { texte: string; masques: number } {
  let masques = 0;
  const masque = () => (masques++, JETON_MASQUE);
  const sansValeur = JETONS_CONNUS.reduce((reste, valeur) => (reste.includes(valeur) ? reste.replaceAll(valeur, masque) : reste), texte);
  const masquee = sansValeur.replace(JETONS, masque).replace(STRUCTURES, (objet) => objet.replace(VALEURS, (_, cle: string) => `${cle}${masque()}`));
  return { texte: masquee, masques };
}
