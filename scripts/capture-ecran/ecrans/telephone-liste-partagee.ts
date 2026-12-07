// La liste des projets du téléphone, lue du gist partagé (#5368) : l'ordre et les couleurs du `look`, et un dépôt que le compte ne
// lit pas, montré avec son refus.
import type { Project } from "../../../app/src/config.ts";
import { configuration, type Ecran, MAINTENANT } from "./commun.ts";
import { demarrageDuTelephone, HAUTEUR, LARGEUR } from "./telephone-commun.ts";

const PROJETS: Project[] = [
  { nom: "widgets", dossier: "", depot: "acme/widgets", couleurs: { onglet: "#f2994a", accent: "#f2994a" } },
  { nom: "gadgets", dossier: "", depot: "acme/gadgets", couleurs: { onglet: "#25c0c5", accent: "#25c0c5" } },
  { nom: "repository-1002", dossier: "", refus: "Your GitHub access cannot read repository 1002 (HTTP 404), so its name and its rail are not shown. It is still in your shared list." },
];

export const ecran: Ecran = {
  dit: "Le téléphone, sa liste de projets lue du gist partagé : l'ordre et les couleurs partagés, et un dépôt illisible (404) montré",
  largeur: LARGEUR,
  hauteur: HAUTEUR,
  etapes: [],
  donnees: () => {
    const debut = demarrageDuTelephone({ github: { compte: "acme-chef" }, liste: { a: new Date(MAINTENANT).toISOString(), lue: true } } as never);
    return { maintenant: MAINTENANT, reponses: { demarrage: { ...debut, configuration: { ...debut.configuration, projets: configuration(PROJETS).projets } } }, envois: {} };
  },
};
