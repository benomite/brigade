// La carte de la question de long terme (#6386) : « cantine », sans second ouvert, au rail et au backlog vides, dont le doc produit
// a un `## Direction` sans prochain jalon. La question est celle que l'app tire du doc (board/direction-card.ts), « ask the second » son seul geste.
import type { Facts } from "../../../app/src/facts.ts";
import { directionQuestion } from "../../../app/src/board/direction-card.ts";
import { configuration, cuisine, demarrage, type Ecran, MAINTENANT, type Rendu } from "./commun.ts";
import { PROJETS, RENDUS } from "./cuisine-figee.ts";

const DOC = ["# Cantine", "", "## Direction", "", "### Milestones", "", "- [x] The lunch menu", "- [x] Allergens on every dish", "", "### Next milestones", ""].join("\n");

const FAITS: Facts = {
  etat: "ouverte",
  lu: "2026-10-13T10:04:10.000Z",
  compteurs: { rail: 0, auTravail: 0, aLaPass: 0, attend: 0, livres24h: 0 },
  kitchenBoard: { columns: ["backlog", "ready", "cooking", "pass", "parked", "served"].map((key) => ({ key: key as "backlog", title: key, cards: [] })) },
  attend: [],
  questionDeDirection: directionQuestion(DOC) ?? undefined,
};
const cantine: Rendu = { ...(RENDUS.cantine as Rendu), facts: FAITS, status: ["project    cantine", "kitchen    open", "", "rail       empty", "", "cooks      none running", ""].join("\n") };

export const ecran: Ecran = {
  dit: "La carte de la question de long terme (#6386) : un projet sans travail ni prochain jalon, sa question et « ask the second »",
  largeur: 1440,
  hauteur: 900,
  etapes: [{ cliquer: '#projets > button[title^="cantine — "]' }],
  donnees: () => ({ maintenant: MAINTENANT, reponses: { demarrage: demarrage(configuration(PROJETS)) }, envois: cuisine({ ...RENDUS, cantine }) }),
};
