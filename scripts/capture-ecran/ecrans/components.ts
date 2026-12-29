// The gallery's page of components: every folder of app/src/vue/components/, in all its states, from the real modules.
import { type Ecran, MAINTENANT } from "./commun.ts";

export const ecran: Ecran = {
  dit: "Every component of app/src/vue/components/ in all its states",
  largeur: 4000,
  hauteur: 2900,
  etapes: [],
  page: "components.html",
  donnees: () => ({ maintenant: MAINTENANT, reponses: {}, envois: {} }),
};
