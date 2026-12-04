// L'espace d'un projet qui cuit sur ce Mac quand la station de ce Mac tourne mais refuse de le cuire (#5267) : la page dit
// que la cuisine ne cuit pas, et le motif s'ouvre dessous.
import { configuration, demarrage, type Ecran, MAINTENANT } from "./commun.ts";
import { PROJETS } from "./cuisine-figee.ts";

const MOTIF = "no agent launched: on macOS every agent runs inside Claude Code's sandbox, and it is not usable — the escape probe could not conclude (claude failed: network unreachable)";

export const ecran: Ecran = {
  dit: "L'espace de « parade », qui cuit sur ce Mac, dont la station tourne mais refuse le projet : une ligne le dit, son motif s'ouvre dessous (#5267)",
  largeur: 1440,
  hauteur: 900,
  etapes: [{ cliquer: '#projets > button[title^="parade"]' }, { cliquer: "#rail details > summary" }],
  donnees: () => ({
    maintenant: MAINTENANT,
    reponses: {
      demarrage: demarrage(configuration(PROJETS), (nom) => nom === "parade", true, (projet) => projet.nom !== "parade", (nom) => (nom === "parade" ? { line: "This computer's kitchen does not cook this project.", detail: MOTIF } : null)),
      espace: [],
    },
    envois: { regarder: {} },
  }),
};
