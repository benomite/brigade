// L'espace de « parade » quand la cuisine a garé #12 pour le chef sans lui poser de question (#6433) : pas de TODO, une ligne
// d'erreur à sa place qui dit l'échec de la cuisine et ce qu'elle fait ensuite, et sa carte dans Parked, moyenne, sans geste.
// La carte et la colonne sont celles que l'app lit de GitHub (parkedChefCard, withDesigns), sur un commentaire qui ne demande rien.
import type { Facts } from "../../../app/src/facts.ts";
import { parkedChefCard } from "../../../app/src/board/parked-chef-github.ts";
import { withDesigns } from "../../../app/src/board/card-facts.ts";
import type { BoardColumn } from "../../../app/src/board/kitchen-board.ts";
import { type Ecran, type Rendu } from "./commun.ts";
import { RENDUS as FIGEES } from "./cuisine-figee.ts";
import { avecLeSecond, ecran as espace } from "./espace-projet.ts";

const PARADE = (FIGEES.parade as Rendu).facts as Facts;
const issue = (ticket: number) => `https://github.com/chef/parade/issues/${ticket}`;
const chef = parkedChefCard([{ body: "Sent back to a cook (try 1/3): the error shows above the form, not under the field.", author_association: "OWNER" }]);
const colonnes = (PARADE.kitchenBoard?.columns ?? []).map((colonne) => ({
  ...colonne,
  cards: colonne.key === "pass" ? colonne.cards.filter(({ ticket }) => ticket !== 12) : colonne.key === "parked" ? [{ ticket: 12, title: "Validation SIRET", url: issue(12), tries: 1, pr: null, size: "large" as const, action: "Answer" as const }] : colonne.cards,
})) as BoardColumn[];

const FAITS: Facts = {
  ...PARADE,
  compteurs: { ...PARADE.compteurs, aLaPass: 1, attend: 0 },
  kitchenBoard: { ...PARADE.kitchenBoard, columns: withDesigns(colonnes, new Map(), new Set(), new Set([12])) },
  attend: [{ ticket: 12, titre: "Validation SIRET", url: issue(12), chef }],
};

export const ecran: Ecran = {
  ...espace,
  dit: "L'espace de « parade » : #12 garé pour le chef sans question, dit comme l'échec de la cuisine, hors du TODO (#6433)",
  donnees: avecLeSecond({ ...FIGEES, parade: { ...(FIGEES.parade as Rendu), facts: FAITS, status: ((FIGEES.parade as Rendu).status ?? "").replace(/^attend .*\n(?:.*\n)*?fin attend\n/m, "") } }),
};
