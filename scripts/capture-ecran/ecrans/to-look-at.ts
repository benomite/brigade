// The card « to look at » of a merged screen change (todo/look.js): in the project's TODO area, never counted, with the ticket, the merged
// PR, the screens before and after, `Dismiss` and a remark field.
import type { DesignSeen } from "../../../app/src/design-review/read-review.ts";
import type { Facts } from "../../../app/src/facts.ts";
import { configuration, cuisine, demarrage, type Donnees, type Ecran, MAINTENANT, type Rendu } from "./commun.ts";
import { PROJETS } from "./cuisine-figee.ts";
import { picture } from "./design-review-commun.ts";

const seen = {
  kind: "review",
  request: { kind: "review", pr: 7, head: "", images: "b".repeat(64), change: "none" },
  title: "Saved cards",
  asked: "",
  prUrl: "https://github.com/chef/parade/pull/7",
  reasons: "",
  screens: [{ name: "Saved cards", note: "", build: null, before: picture([90, 120, 200], 2), after: picture([242, 153, 74], 3), reference: null, sample: null }],
} as unknown as DesignSeen;

function rendu(): Rendu {
  const facts: Facts = {
    etat: "ouverte",
    lu: "2026-10-13T10:04:11.000Z",
    compteurs: { rail: 0, auTravail: 0, aLaPass: 0, attend: 0, livres24h: 0 },
    kitchenBoard: { columns: [] },
    attend: [],
    toLookAt: [{ ticket: 41, titre: "Saved cards", url: "https://github.com/chef/parade/issues/41", pr: 7, prUrl: "https://github.com/chef/parade/pull/7", hash: "b".repeat(64), said: "To look at: PR #7 merged: it changes 1 screen, whose captures were made and which the pass judged right. Look at it when you can; nothing waits for you.", images: [] }],
  };
  return { facts, status: ["project    parade", "kitchen    open", "", "rail       none", ""].join("\n"), station: "" };
}

export const ecran: Ecran = {
  dit: "The card to look at of a merged screen change: ticket, merged PR, screens before and after, Dismiss, and a remark that files a new ticket",
  largeur: 1440,
  hauteur: 900,
  etapes: [{ cliquer: '#projets > button[title^="parade — "]' }],
  donnees: (): Donnees => ({
    maintenant: MAINTENANT,
    reponses: { demarrage: demarrage(configuration(PROJETS)), readLook: seen, dismissLook: { sent: "#41 dismissed" }, remarkOnLook: { sent: "remark filed" } },
    envois: cuisine({ parade: rendu() }),
  }),
};
