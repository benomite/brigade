// What the review card scenarios share (#5983): the review of PR #7 of « parade » with one kind of proof, the card in TODO for the chef
// or under « Awaiting others » for another human, and the review opened from it.
import type { DesignSeen } from "../../../app/src/design-review/read-review.ts";
import type { Facts } from "../../../app/src/facts.ts";
import { configuration, cuisine, demarrage, type Donnees, type Ecran, type Etape, MAINTENANT, type Rendu } from "./commun.ts";
import { PROJETS } from "./cuisine-figee.ts";
import { picture } from "./design-review-commun.ts";

const AFTER = picture([242, 153, 74], 3);
const BEFORE = picture([90, 120, 200], 2);
const REFERENCE = picture([120, 170, 120], 3);
const NONE = { before: null, after: null, reference: null, sample: null, build: null };

export const PREUVES = {
  captures: [{ name: "Saved cards", note: "A card now shows its last four digits.", ...NONE, before: BEFORE, after: AFTER }, { name: "Card form", note: "New screen: each error sits under its field.", ...NONE, after: AFTER }],
  reference: [{ name: "Saved cards", note: "The capture sits next to the reference image the review declares.", ...NONE, after: AFTER, reference: REFERENCE }],
  sample: [{ name: "Welcome voice", note: "The new voice line, to hear.", ...NONE, sample: { data: "data:audio/mpeg;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU4Ljc2LjEwMAAAAAAAAAAAAAAA" } }],
  build: [{ name: "Android build", note: "The build to try on a phone.", ...NONE, build: "https://builds.example/parade/pr-7" }],
};

const seen = (screens: unknown[]): DesignSeen => ({
  kind: "review",
  request: { kind: "review", pr: 7, head: "a".repeat(40), images: "b".repeat(64), change: "none" },
  title: "Saved cards",
  asked: "Show the last four digits of a saved card, and keep the form errors under their field.",
  prUrl: "https://github.com/chef/parade/pull/7",
  reasons: "Protected files: app/src/colors.ts",
  screens,
} as DesignSeen);

const carte = { ticket: 41, titre: "Saved cards", url: "https://github.com/chef/parade/issues/41", chef: { sorte: "parked:chef", texte: "Review the design of PR #7\nProtected files: app/src/colors.ts", design: "review" as const } };

function rendu(qui: string[] | null): Rendu {
  const facts: Facts = {
    etat: "ouverte",
    lu: "2026-10-13T10:04:11.000Z",
    compteurs: { rail: 0, auTravail: 0, aLaPass: 0, attend: qui === null ? 1 : 0, livres24h: 0 },
    kitchenBoard: { columns: [] },
    attend: qui === null ? [carte] : [],
    ...(qui === null ? {} : { attendAutres: [{ ...carte, qui }] }),
  };
  return { facts, status: ["project    parade", "kitchen    open", "", "rail       none", ""].join("\n"), station: "" };
}

export function ecranDeReview(dit: string, preuve: keyof typeof PREUVES, { qui = null, etapes = [], largeur = 1440, hauteur = 900 }: { qui?: string[] | null; etapes?: Etape[]; largeur?: number; hauteur?: number } = {}): Ecran {
  return {
    dit,
    largeur,
    hauteur,
    etapes: [{ cliquer: '#projets > button[title^="parade — "]' }, ...etapes],
    donnees: (): Donnees => ({
      maintenant: MAINTENANT,
      reponses: { demarrage: demarrage(configuration(PROJETS)), readDesign: seen(PREUVES[preuve]), answerDesign: { sent: true } },
      envois: cuisine({ parade: rendu(qui) }),
    }),
  };
}
