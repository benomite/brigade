import { donnees, seen } from "./design-review-commun.ts";
import { OUVRIR } from "./design-review.ts";
import type { Ecran } from "./commun.ts";

const SECURITY = {
  before: {
    parts: [
      { id: "agent", name: "Agent", files: [] },
      { id: "data", name: "Project data", files: [] },
      { id: "text", name: "Ticket text", files: [] },
      { id: "out", name: "Network", files: ["runtime/src/gate.ts"], change: "changed" as const },
    ],
    links: [
      { from: "text", to: "agent" },
      { from: "agent", to: "data" },
      { from: "agent", to: "out" },
    ],
  },
  after: {
    parts: [
      { id: "agent", name: "Agent", files: [] },
      { id: "data", name: "Project data", files: [] },
      { id: "text", name: "Ticket text", files: [] },
      { id: "out", name: "Network", files: ["runtime/src/gate.ts"], change: "changed" as const },
    ],
    links: [
      { from: "text", to: "agent" },
      { from: "agent", to: "data" },
    ],
  },
  question: { text: "Should the agent lose its way out to the network?", recommended: "Yes, close it", why: "The agent reaches project data, and the ticket text it reads may not be trusted.", others: ["No, keep it"] },
};

export const ecran: Ecran = {
  dit: "La carte de revue d'une sécurité : le schéma montre l'agent, ses données, le texte qui l'atteint et ses sorties, la branche changée marquée",
  largeur: 1440,
  hauteur: 900,
  etapes: OUVRIR,
  donnees: donnees(seen(undefined, SECURITY)),
};
