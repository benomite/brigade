// Les identifiants de Claude dans ce qu'un cook dit : leur forme est masquée
// dans tout texte que le runtime garde ou publie. Ce
// module ne lit rien — ni fichier, ni environnement —, et la règle de
// `claude.ts` (le runtime n'ouvre jamais les identifiants du compte) reste
// entière. Il ne compare qu'aux valeurs qu'on lui a remises : celles du jeton
// longue durée que le runtime donne lui-même à `claude` (`engine/claude/token.ts`),
// masquées quelle que soit leur forme. Une copie transformée — encodée,
// chiffrée, découpée — passe.

// Un jeton de Claude : `sk-ant-`, un type et deux chiffres (`oat01` l'accès du
// compte, `ort01` son renouvellement, `api03` une clé d'API), puis le jeton.
// En dessous de `LONGUEUR_MIN_DU_JETON` caractères, c'est un exemple tronqué.
export const LONGUEUR_MIN_DU_JETON = 40;
export const DEBUT_DE_JETON = "sk-ant-";
const TYPE_MAX = 8;
const JETON = new RegExp(`${DEBUT_DE_JETON}[a-z]{2,${TYPE_MAX}}\\d{2}-[A-Za-z0-9_-]{${LONGUEUR_MIN_DU_JETON},}`);
// Ce qui précède le jeton lui-même, au plus long : le début, le type, deux
// chiffres et le tiret.
const LONGUEUR_MAX_DE_L_ENTETE = DEBUT_DE_JETON.length + TYPE_MAX + 3;
// Le plus long début de jeton qui n'en est pas encore un : l'en-tête la plus
// longue, et un caractère de moins que le jeton le plus court.
const DEBUT_MAX = LONGUEUR_MAX_DE_L_ENTETE + LONGUEUR_MIN_DU_JETON - 1;
// Ce qui suit `sk-ant-` dans un jeton qui n'est pas fini d'écrire.
const SUITE_DU_DEBUT = new RegExp(`^(?:[a-z]{0,${TYPE_MAX}}|[a-z]{2,${TYPE_MAX}}\\d(?:\\d(?:-.*)?)?)$`);
const debutPossible = (fin: string) =>
  fin.length <= DEBUT_DE_JETON.length ? DEBUT_DE_JETON.startsWith(fin) : fin.startsWith(DEBUT_DE_JETON) && SUITE_DU_DEBUT.test(fin.slice(DEBUT_DE_JETON.length));

// Dans une suite de caractères de jeton que rien ne termine encore, où
// commence ce qui peut devenir un jeton si la suite continue — `undefined`
// quand rien ne le peut : la suite porte déjà un jeton entier, qui la prendra
// jusqu'à son bout, ou aucune de ses fins n'en est le début.
export function jetonEnSuspens(suite: string): number | undefined {
  if (JETON.test(suite)) return undefined;
  for (let debut = Math.max(0, suite.length - DEBUT_MAX); debut < suite.length; debut++) {
    if (debutPossible(suite.slice(debut))) return debut;
  }
  return undefined;
}

// Un octet qu'un jeton peut porter, de son début à sa fin : `[A-Za-z0-9_-]`.
// Qui coupe un texte hors d'une suite de ces octets ne coupe aucun jeton.
export const octetDeJeton = (octet: number) =>
  (octet >= 0x30 && octet <= 0x39) || (octet >= 0x41 && octet <= 0x5a) || (octet >= 0x61 && octet <= 0x7a) || octet === 0x5f || octet === 0x2d;

// Ce qui tient la place d'un jeton dans un texte que le runtime garde ou
// publie : ni la valeur, ni rien d'elle — pas même sa longueur.
export const JETON_MASQUE = "[jeton Claude masqué]";

const JETONS = new RegExp(JETON.source, "g");
// L'objet que la clé du compte ouvre, puis chaque jeton qui y a une valeur.
const STRUCTURES = /claudeAiOauth\\*"?\s*:\s*\{[^{}]*/g;
const VALEURS = /((?:access|refresh)Token\\*"\s*:\s*\\*")[^"\\\s]{20,}/g;

// Les valeurs du jeton longue durée que ce process a eues en main : celle
// qu'il remet aux `claude` qu'il lance, celles qu'elle a remplacées, et un
// `CLAUDE_CODE_OAUTH_TOKEN` venu d'ailleurs. Masquées par leur valeur, même
// sans la forme `sk-ant-…`. La plus longue d'abord : une valeur qui en
// contient une autre est masquée entière.
const JETONS_CONNUS: string[] = [];

// En dessous, une valeur n'est pas un jeton : la masquer rongerait les
// comptes-rendus.
export const LONGUEUR_MIN_D_UNE_VALEUR = 8;

// Retient une valeur du jeton : dès lors, elle est masquée dans tout texte
// que le runtime garde ou publie. Sans effet sur une valeur absente ou trop
// courte.
export function retenirJeton(valeur: string | undefined): void {
  const jeton = valeur?.trim();
  if (!jeton || jeton.length < LONGUEUR_MIN_D_UNE_VALEUR) return;
  // Telle quelle, et telle qu'un flux JSON la cite.
  for (const forme of new Set([jeton, JSON.stringify(jeton).slice(1, -1)])) {
    if (!JETONS_CONNUS.includes(forme)) JETONS_CONNUS.push(forme);
  }
  JETONS_CONNUS.sort((a, b) => b.length - a.length);
}

// Le texte, où ce qui a la forme d'un jeton de Claude, ou la valeur d'un
// jeton retenu, a laissé sa place à `JETON_MASQUE` — et combien de fois. Seul
// le jeton part : ce qui l'entoure se lit comme avant, et un faux positif ne
// coûte qu'un mot au compte-rendu.
// Le remplaçant ne porte ni guillemet ni antislash : une ligne de flux JSON
// reste une ligne de flux JSON. La structure se reconnaît sur une ligne
// quand le texte arrive ligne à ligne : étalée sur plusieurs, seuls ses
// jetons `sk-ant-…` sont masqués.
export function masquerIdentifiants(texte: string): { texte: string; masques: number } {
  let masques = 0;
  const masque = () => {
    masques += 1;
    return JETON_MASQUE;
  };
  // Les valeurs retenues d'abord, puis les formes : masqués, ils n'ont plus la
  // forme d'une valeur de la structure, et ne se comptent pas deux fois.
  const sansValeur = JETONS_CONNUS.reduce((reste, valeur) => (reste.includes(valeur) ? reste.replaceAll(valeur, masque) : reste), texte);
  const masquee = sansValeur.replace(JETONS, masque).replace(STRUCTURES, (objet) => objet.replace(VALEURS, (_, cle: string) => `${cle}${masque()}`));
  return { texte: masquee, masques };
}
