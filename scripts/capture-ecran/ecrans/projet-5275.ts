// Ce que les captures de l'épopée #5275 partagent (ce fichier n'est pas un écran) : « parade » avec son tableau entier — six colonnes,
// des cartes des trois tailles, une clé de fait chacune —, ses trois groupes d'épopées, et la question du chef. Données fictives.
import { actionsOfCard } from "../../../app/src/card-actions.ts";
import { totalOfRoles, type TokensByRole } from "../../../app/src/board/tokens-by-role.ts";
import { tokensTag } from "../../../app/src/board/card-facts.ts";
import { holdFacts } from "../../../app/src/facts.ts";
import type { Facts } from "../../../app/src/facts.ts";
import type { Terminal } from "../../../app/src/terminals.ts";
import { carteDe, configuration, cuisine, demarrage, type Ecran, type Envoi, MAINTENANT, type Rendu } from "./commun.ts";
import { PROJETS as BASE, RENDUS as FIGEES } from "./cuisine-figee.ts";
import { RENDUS as EPOPEES } from "./cuisine-epopees.ts";

const SECOND: Terminal = { id: 1, projet: "parade", genre: "second", titre: "second · claude", note: "thread resumed: yesterday's session", arrete: false };
const MIN = 60_000;
const il_y_a = (ms: number) => Date.parse(MAINTENANT) - ms;
const issue = (n: number) => `https://github.com/chef/parade/issues/${n}`;
const pull = (n: number) => ({ number: n, url: `https://github.com/chef/parade/pull/${n}` });
const carte = (ticket: number, title: string, more: object = {}) => ({ ticket, title, url: issue(ticket), tries: 0, pr: null, ...more });
const tags = (...list: ([string] | [string, true])[]) => ({ facts: list.map(([text, yellow]) => ({ text, ...(yellow === true ? { yellow: true as const } : {}) })) });

const DEPART = (EPOPEES.parade as Rendu).facts;
const QUESTION_12 = { ticket: 12, titre: "Validation SIRET", url: issue(12), chef: { sorte: "parked:chef", texte: "Which SIRET format do we accept, with or without spaces?\n- [resume] Accept both\n\nThe check refuses a number typed with spaces." } };
// A ticket on the TODO list opens its sheet as « On the rail » (vue.js, cardOnTheRail): to show the sheet of #12 with its column, the question is #13's there.
const QUESTION_13 = { ticket: 13, titre: "Receipt wording", url: issue(13), chef: { sorte: "parked:chef", texte: "Which wording on the receipt, formal or friendly?\n- [resume] Formal\n\nThe bank prefers the formal one." } };
const faitsDe = (feuille: boolean): Facts => ({ ...FAITS, attend: [feuille ? QUESTION_13 : QUESTION_12] });
const FAITS: Facts = {
  ...DEPART,
  kitchenBoard: {
    epics: DEPART.kitchenBoard?.epics ?? [],
    columns: [
      { key: "backlog", title: "Backlog", cards: [
        carte(47, "Idea: a ticket's life told as a story, from filing to merge", { size: "small", kind: "idea", summary: "Show every step of a ticket in one readable thread.", facts: [] }),
        carte(51, "Refund total is off by one cent on amounts with VAT", { size: "small", kind: "bug", durationMs: 3 * 24 * 60 * MIN, summary: "Rounding happens before the tax, not after.", ...tags(["3d in column"]) }),
        carte(48, "Windows WSL trial: run the kitchen in a Linux box", { size: "small", kind: "need", summary: "Try the kitchen on a Windows machine, through WSL.", waitsFor: [47] }),
        carte(40, "Idea: let the second answer by voice", { size: "small", kind: "idea", summary: "Speak to the second instead of typing." }),
        carte(52, "The receipt PDF opens blank on Safari", { size: "small", kind: "bug", durationMs: 24 * 60 * MIN, summary: "The font file is not found when the PDF is built.", ...tags(["1d in column"]) }),
        carte(53, "Notify the chef by email when a delivery waits more than a day", { size: "small", kind: "need", durationMs: 5 * 60 * MIN, summary: "One mail a day, never more.", ...tags(["5h in column"]) }),
        carte(54, "How the quota is shared between two projects", { size: "small", kind: "information", summary: "Notes from the call with the bank, nothing to build yet." }),
        carte(55, "Idea: a dark palette per project, picked from the logo", { size: "small", kind: "idea", summary: "Each project would pick its accent by itself." }),
        carte(56, "Add a plain ticket with no kind", { size: "small", summary: "Work waiting to start, with no label." }),
      ] },
      { key: "ready", title: "Ready", cards: [carte(41, "Card form with inline validation of the number and the expiry", { size: "medium", epic: 10, urgent: true, durationMs: 2 * 60 * MIN, summary: "Each error shows under its field, not above the form.", ...tags(["2h in column"], ["urgent"]) }), carte(42, "3-D Secure challenge for the cards of banks that ask for it", { size: "medium", epic: 10, durationMs: 5 * 60 * MIN, summary: "Open the bank's page in a sheet and come back.", ...tags(["5h in column"]) }), carte(22, "Export the ledger as CSV for the accountant", { size: "small", waitsFor: [40], summary: "One file per month, semicolon separated." })] },
      { key: "cooking", title: "Cooking", cards: [carte(43, "Dark palette for the whole app, buttons and fields included", { size: "medium", epic: 20, durationMs: 80 * MIN, summary: "Warm neutrals, one accent per project.", ...tags(["1h 20m in column"], ["longer than usual", true]) }), carte(46, "Receipt layout on a narrow phone, with the long names", { size: "medium", tries: 2, durationMs: 14 * MIN, summary: "The amount must never wrap under the label.", ...tags(["14m in column"], ["last try · 3 of 3", true]) })] },
      { key: "pass", title: "Pass", cards: [carte(30, "The green pass before every merge on the main branch", { size: "medium", pr: pull(32), lines: { added: 120, removed: 14 }, durationMs: 25 * MIN, summary: "Refuse a merge when main is red.", ...tags(["25m in column"], ["PR #32"], ["+120 −14"]) })] },
      { key: "parked", title: "Parked", cards: [carte(12, "Validation SIRET", { size: "large", forTheChef: true, action: "Answer", summary: "Which SIRET format do we accept, with or without spaces?", ...tags(["3d in column"]) }), carte(13, "Receipt wording", { size: "large", action: "Choose a direction", summary: "Formal or friendly, the bank prefers the formal one.", ...tags(["1d in column"]) }), carte(14, "Refund screen", { size: "large", action: "Review and merge", pr: pull(34), lines: { added: 40, removed: 6 }, summary: "A refund in two taps from the receipt.", ...tags(["6h in column"], ["PR #34"], ["+40 −6"]) })] },
      { key: "served", title: "Served", cards: [carte(9, "The measures report, weekly, by email to the chef", { size: "small", pr: pull(19), mergedAt: il_y_a(25 * MIN), summary: "Merged 25 min ago.", ...tags(["PR #19"]) }), carte(7, "Quota guard for the shared station", { size: "small", pr: pull(8), mergedAt: il_y_a(5 * 3_600_000), summary: "Merged 5 h ago.", ...tags(["PR #8"]) })] },
    ],
  },
};

const SPLITS: Record<number, TokensByRole> = {
  12: { cook: 310_000, pass: 90_000, manager: 25_000, supervisor: 0, closer: 0 },
  43: { cook: 180_000, pass: 0, manager: 20_000, supervisor: 0, closer: 0 },
  30: { cook: 220_000, pass: 60_000, manager: 15_000, supervisor: 5_000, closer: 0 },
  9: { cook: 140_000, pass: 40_000, manager: 10_000, supervisor: 0, closer: 5_000 },
};
const withSplits = (facts: Facts): Facts => ({
  ...facts,
  kitchenBoard: {
    ...FAITS.kitchenBoard!,
    columns: FAITS.kitchenBoard!.columns.map((column) => ({
      ...column,
      cards: column.cards.map((one) => {
        const byRole = SPLITS[one.ticket];
        return byRole === undefined ? one : { ...one, byRole, tokens: totalOfRoles(byRole), facts: [...(one.facts ?? []), { text: tokensTag(totalOfRoles(byRole)) }] };
      }),
    })),
  },
});
const rendu = (feuille: boolean, jetons = false): Rendu => ({ ...(FIGEES.parade as Rendu), facts: jetons ? withSplits(faitsDe(feuille)) : faitsDe(feuille), status: feuille ? (EPOPEES.parade as Rendu).status.replace("  #12  depuis", "  #13  depuis") : (EPOPEES.parade as Rendu).status });
export const projets = (couleur: string) => [{ ...BASE[0]!, couleurs: { onglet: couleur, accent: couleur } }, BASE[1]!];

type Options = { dit: string; couleur?: string; replie?: true; main?: "green" | "checking" | "red"; ratee?: true; feuille?: "lue" | "illisible"; jetons?: true };
const LIMITE = "GitHub refused to read the board of chef/parade (HTTP 403): API rate limit exceeded for user ID 1.";
const HISTOIRE = { history: [{ event: "filed", at: "2026-10-09T09:12:00Z" }, { event: "taken", at: "2026-10-10T08:00:00Z" }, { event: "sent back", at: "2026-10-11T14:30:00Z", try: 1 }, { event: "taken", at: "2026-10-12T08:05:00Z" }], asks: "The SIRET field refuses a number that fails the Luhn check, and says why under the field.", refusal: "The error shows above the form, not under the field.", waitsFor: [9] };

export function ecranDe({ dit, couleur = "#f2994a", main = "green", ratee, feuille, replie, jetons }: Options): Ecran {
  return {
    dit,
    largeur: 1440,
    hauteur: 900,
    etapes: [{ cliquer: '#projets > button[title^="parade — "]' }, ...(replie === undefined ? [] : [{ cliquer: "#replier-second" }]), ...(feuille === undefined ? [] : [{ cliquer: '[data-ticket="12"] .board-card-title' }])],
    donnees: () => {
      const RENDU = rendu(feuille !== undefined, jetons !== undefined);
      const envois = cuisine({ ...FIGEES, parade: RENDU }, main);
      // Une lecture ratée vient après une lecture d'il y a quatre minutes : la vue garde la dernière, atténuée, avec son heure.
      const ancienne = (liste: Envoi[]) => liste.map((envoi) => (envoi.sur === "surFaits" ? { ...envoi, args: [{ ...(envoi.args[0] as object), a: new Date(il_y_a(4 * MIN)).toISOString() }] } : envoi));
      const manquee: Envoi = { sur: "surFaits", args: [holdFacts().recevoir({ projet: "parade", demande: 0, a: MAINTENANT, erreur: LIMITE, atteinte: true, cas: null, duTableau: true })], demande: "faits" };
      const regarder = ratee === undefined ? envois.regarder : Object.fromEntries(Object.entries(envois.regarder).map(([p, liste]) => [p, p === "parade" ? [...ancienne(liste), manquee] : ancienne(liste)]));
      return {
        maintenant: MAINTENANT,
        reponses: { demarrage: demarrage(configuration(projets(couleur))), espace: [SECOND], ...(feuille === undefined ? {} : { gestesDeFiche: actionsOfCard({ ...carteDe(rendu(false), "parade", 12), attendu: false }), lireDetailsDeFiche: feuille === "lue" ? HISTOIRE : { __rejet: "GitHub answered HTTP 502" } }) },
        envois: ratee === undefined ? { ...envois, regarder } : { ...envois, faits: [...ancienne(envois.faits), manquee], regarder },
      };
    },
  };
}
