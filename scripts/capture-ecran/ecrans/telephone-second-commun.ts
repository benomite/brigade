// L'écran Second d'un projet sur le téléphone (#6407) : la conversation avec son second, lue dans le gist du canal du projet.
// Le téléphone connecté, « parade » ouverte, son onglet Second ; ce que le canal dit arrive par `surSecond`, après `regarderLeSecond`.
import type { SecondOfPhone } from "../../../app/src/account/second/second-phone.ts";
import { configuration, cuisine, type Ecran, MAINTENANT } from "./commun.ts";
import { PROJETS, RENDUS } from "./cuisine-figee.ts";
import { demarrageDuTelephone, HAUTEUR, LARGEUR } from "./telephone-commun.ts";

const IL_Y_A = (minutes: number) => new Date(Date.parse(MAINTENANT) - minutes * 60_000).toISOString();
const QUESTION = "Why was #12 sent back? What would you change first?";

export const ETATS: Record<"vide" | "attente" | "fil" | "erreur" | "sansStation", SecondOfPhone> = {
  vide: { projet: "parade", lue: true, messages: [], attend: false, sansStation: false },
  attente: { projet: "parade", lue: true, attend: true, sansStation: false, messages: [{ id: "a", de: "chef", ou: "phone", at: IL_Y_A(1), texte: QUESTION, etat: "waiting" }] },
  fil: {
    projet: "parade",
    lue: true,
    attend: false,
    sansStation: false,
    messages: [
      { id: "a", de: "chef", ou: "computer", at: IL_Y_A(190), texte: QUESTION, etat: "answered" },
      { id: "b", de: "second", ou: "station", at: IL_Y_A(186), texte: "The refusal says the message sits **above** the form. I would:\n\n- move it under the SIRET input\n- keep the Luhn check as is\n\nTwo files: `form.ts` and its test. The ticket is https://github.com/chef/parade/issues/12." },
      { id: "c", de: "chef", ou: "phone", at: IL_Y_A(40), texte: "Go, and keep the wording of the message.", etat: "answered" },
      { id: "d", de: "second", ou: "station", at: IL_Y_A(36), texte: "Done on my side: the message now sits under the field, same wording. I did not touch the Luhn check." },
    ],
  },
  erreur: { projet: "parade", lue: true, attend: false, sansStation: false, messages: [{ id: "a", de: "chef", ou: "phone", at: IL_Y_A(12), texte: QUESTION, etat: "failed", raison: "the engine exited with code 1: its login has expired" }] },
  sansStation: { projet: "parade", lue: true, attend: true, sansStation: true, messages: [{ id: "a", de: "chef", ou: "phone", at: IL_Y_A(2), texte: QUESTION, etat: "waiting" }] },
};

export function ecranDuSecond(dit: string, etat: SecondOfPhone): Ecran {
  return {
    dit,
    largeur: LARGEUR,
    hauteur: HAUTEUR,
    etapes: [{ cliquer: '#projets > button[aria-label^="parade"]' }, { cliquer: "#onglets-du-projet > button:last-child" }],
    donnees: () => ({
      maintenant: MAINTENANT,
      reponses: { demarrage: { ...demarrageDuTelephone({ github: { compte: "benomite" } }), configuration: configuration(PROJETS) } },
      envois: { ...cuisine(RENDUS), apres: { regarderLeSecond: [{ sur: "surSecond", args: ["parade", etat] }] } },
    }),
  };
}
