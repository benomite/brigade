// Ce que les captures de la carte « play the build » (#6629) partagent (ce fichier n'est pas un écran) : « parade », sans question en attente,
// dont la branche de base a bougé depuis le dernier lancement ; la carte montre les titres fusionnés, « Play the build » et le champ de réponse.
import type { Facts } from "../../../app/src/facts.ts";
import { configuration, cuisine, demarrage, type Ecran, type Etape, MAINTENANT, type Rendu } from "./commun.ts";
import { PROJETS, RENDUS as FIGEES } from "./cuisine-figee.ts";
import { RENDUS as EPOPEES } from "./cuisine-epopees.ts";

const CARTE = { commit: "bbbbbbb1", merged: ["#6625 — Choice of direction card", "#6628 — The app launches the current build", "#6630 — The new project trial"], neverPlayed: false };

type Options = { dit: string; etapes?: Etape[]; lancement?: { launched: true } | { launched: false; reason: string } };

export function ecranDeLaCarteJouer({ dit, etapes = [], lancement }: Options): Ecran {
  const facts: Facts = { ...(EPOPEES.parade as Rendu).facts, attend: [], carteJouer: CARTE };
  const rendu: Rendu = { ...(FIGEES.parade as Rendu), facts, status: (EPOPEES.parade as Rendu).status };
  return {
    dit,
    largeur: 1440,
    hauteur: 900,
    etapes: [{ cliquer: '#projets > button[title^="parade — "]' }, ...etapes],
    donnees: () => ({
      maintenant: MAINTENANT,
      reponses: { demarrage: demarrage(configuration(PROJETS)), ...(lancement === undefined ? {} : { jouer: lancement }) },
      envois: cuisine({ ...FIGEES, parade: rendu }, "green"),
    }),
  };
}
