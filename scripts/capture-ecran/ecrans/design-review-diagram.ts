import { donnees, seen } from "./design-review-commun.ts";
import { OUVRIR } from "./design-review.ts";
import type { Ecran } from "./commun.ts";

export const DIAGRAM = {
  before: {
    parts: [
      { id: "reader", name: "Reader", files: ["src/read.ts"], change: "changed" as const },
      { id: "cache", name: "Old cache", files: ["src/cache.ts"], change: "removed" as const },
      { id: "store", name: "Store", files: [] },
    ],
    links: [
      { from: "reader", to: "cache" },
      { from: "cache", to: "store" },
    ],
  },
  after: {
    parts: [
      { id: "reader", name: "Reader", files: ["src/read.ts"], change: "changed" as const },
      { id: "diagram", name: "Diagram", files: ["src/diagram.ts"], change: "added" as const },
      { id: "store", name: "Store", files: [] },
    ],
    links: [
      { from: "reader", to: "diagram" },
      { from: "diagram", to: "store" },
    ],
  },
  question: { text: "Is the saved card read through the new diagram?", recommended: "Yes, as drawn", why: "The old cache kept cards the store already holds.", others: ["No, keep the old cache"] },
};

export const ecran: Ecran = {
  dit: "La carte de revue sur le bureau : elle s'ouvre sur le schéma avant/après et la question",
  largeur: 1440,
  hauteur: 900,
  etapes: OUVRIR,
  donnees: donnees(seen(undefined, DIAGRAM)),
};
