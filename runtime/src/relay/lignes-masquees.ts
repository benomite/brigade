import { JETON_MASQUE, jetonEnSuspens, octetDeJeton } from "./identifiants.ts";

export const ATTENTE_MAX = 1 << 20;

export type LignesMasquees = {
  recevoir(morceau: Buffer): void;
  vider(): void;
};

function couper(attente: Buffer): { coupe: number; dansUnJeton: boolean } {
  const fin = attente.length;
  let suite = fin;
  while (suite > 0 && octetDeJeton(attente[suite - 1] ?? 0)) suite--;
  if (suite === 0) return { coupe: jetonEnSuspens(attente.toString("latin1")) ?? fin, dansUnJeton: true };
  if (suite < fin) return { coupe: suite, dansUnJeton: false };
  let dernier = fin - 1;
  while (dernier > 0 && ((attente[dernier] ?? 0) & 0xc0) === 0x80) dernier--;
  const tete = attente[dernier] ?? 0;
  const longueur = tete >= 0xf0 ? 4 : tete >= 0xe0 ? 3 : tete >= 0xc0 ? 2 : 1;
  return { coupe: fin - dernier < longueur ? dernier : fin, dansUnJeton: false };
}

export function lignesMasquees(masquer: (texte: string) => string, ecrire: (texte: string) => void, borne = ATTENTE_MAX): LignesMasquees {
  let attente: Buffer[] = [], taille = 0;
  let jetonEnCours = false;
  const sortir = (octets: Buffer, dansUnJeton = false) => {
    let debut = 0;
    if (jetonEnCours) {
      while (debut < octets.length && octetDeJeton(octets[debut] ?? 0)) debut++;
      if (debut === octets.length && dansUnJeton) return;
      jetonEnCours = false;
    }
    if (debut === octets.length) return;
    const texte = masquer(octets.subarray(debut).toString());
    if (dansUnJeton) jetonEnCours = texte.endsWith(JETON_MASQUE);
    ecrire(texte);
  };
  const garder = (reste: Buffer) => {
    attente = reste.length === 0 ? [] : [reste];
    taille = reste.length;
  };
  return {
    recevoir(morceau) {
      const ligne = morceau.lastIndexOf(0x0a) + 1;
      if (ligne > 0) {
        sortir(Buffer.concat([...attente, morceau.subarray(0, ligne)]));
        garder(morceau.subarray(ligne));
      } else if (morceau.length > 0) {
        attente.push(morceau);
        taille += morceau.length;
      }
      if (taille < borne) return;
      const tout = Buffer.concat(attente);
      const { coupe, dansUnJeton } = couper(tout);
      sortir(tout.subarray(0, coupe), dansUnJeton);
      garder(tout.subarray(coupe));
    },
    vider() {
      sortir(Buffer.concat(attente));
      garder(Buffer.alloc(0));
    },
  };
}
