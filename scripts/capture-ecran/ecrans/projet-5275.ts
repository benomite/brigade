// Ce que les captures de l'épopée #5275 partagent (ce fichier n'est pas un écran) : « parade » avec son tableau entier — six colonnes,
// des cartes des trois tailles, une clé de fait chacune —, ses trois groupes d'épopées, et la question du chef. Données fictives.
import { actionsOfCard } from "../../../app/src/card-actions.ts";
import { holdFacts } from "../../../app/src/facts.ts";
import type { Facts } from "../../../app/src/facts.ts";
import type { Terminal } from "../../../app/src/terminals.ts";
import { carteDe, configuration, cuisine, demarrage, type Ecran, type Envoi, MAINTENANT, type Rendu } from "./commun.ts";
import { PROJETS as BASE, RENDUS as FIGEES } from "./cuisine-figee.ts";
import { RENDUS as EPOPEES } from "./cuisine-epopees.ts";

const SECOND: Terminal = { id: 1, projet: "parade", genre: "second", titre: "second · claude", note: "fil repris : la session d'hier", arrete: false };
const MIN = 60_000;
const il_y_a = (ms: number) => Date.parse(MAINTENANT) - ms;
const issue = (n: number) => `https://github.com/chef/parade/issues/${n}`;
const pull = (n: number) => ({ number: n, url: `https://github.com/chef/parade/pull/${n}` });
const carte = (ticket: number, title: string, more: object = {}) => ({ ticket, title, url: issue(ticket), tries: 0, pr: null, ...more });
const fait = (text: string, yellow = false) => ({ fact: { text, ...(yellow ? { yellow: true as const } : {}) } });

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
      { key: "backlog", title: "Backlog", cards: [carte(47, "Ask the bank", { size: "small", epic: 30 }), carte(48, "Wire the bank", { size: "small", epic: 30, waitsFor: [47] }), carte(40, "A lone idea", { size: "small" })] },
      { key: "ready", title: "Ready", cards: [carte(41, "Card form", { size: "medium", epic: 10, urgent: true, ...fait("Urgent") }), carte(42, "3-D Secure", { size: "medium", epic: 10 }), carte(22, "A lone ticket", { size: "small", waitsFor: [40] })] },
      { key: "cooking", title: "Cooking", cards: [carte(43, "Dark palette", { size: "medium", epic: 20, durationMs: 80 * MIN, ...fait("1h 20m, longer than usual", true) }), carte(46, "Receipt layout", { size: "medium", tries: 2, ...fait("Last try, 3 of 3", true) })] },
      { key: "pass", title: "Pass", cards: [carte(30, "The green pass", { size: "medium", pr: pull(32), lines: { added: 120, removed: 14 }, ...fait("PR #32, +120 −14") })] },
      { key: "parked", title: "Parked", cards: [carte(12, "Validation SIRET", { size: "large", forTheChef: true, action: "Answer", ...fait("Waits for you") }), carte(13, "Receipt wording", { size: "large", action: "Choose a direction", ...fait("Waits for you") }), carte(14, "Refund screen", { size: "large", action: "Review and merge", pr: pull(34), ...fait("PR #34, +40 −6") })] },
      { key: "served", title: "Served", cards: [carte(9, "The measures report", { size: "small", pr: pull(19), mergedAt: il_y_a(25 * MIN) }), carte(7, "Quota guard", { size: "small", pr: pull(8), mergedAt: il_y_a(5 * 3_600_000) })] },
    ],
  },
};

const rendu = (feuille: boolean): Rendu => ({ ...(FIGEES.parade as Rendu), facts: faitsDe(feuille), status: feuille ? (EPOPEES.parade as Rendu).status.replace("  #12  depuis", "  #13  depuis") : (EPOPEES.parade as Rendu).status });
export const projets = (couleur: string) => [{ ...BASE[0]!, couleurs: { onglet: couleur, accent: couleur } }, BASE[1]!];

type Options = { dit: string; couleur?: string; main?: "green" | "checking" | "red"; ratee?: true; feuille?: "lue" | "illisible" };
const LIMITE = "GitHub refused to read the board of chef/parade (HTTP 403): API rate limit exceeded for user ID 1.";
const HISTOIRE = { history: [{ event: "filed", at: "2026-10-09T09:12:00Z" }, { event: "taken", at: "2026-10-10T08:00:00Z" }, { event: "sent back", at: "2026-10-11T14:30:00Z", try: 1 }, { event: "taken", at: "2026-10-12T08:05:00Z" }], asks: "The SIRET field refuses a number that fails the Luhn check, and says why under the field.", refusal: "The error shows above the form, not under the field.", waitsFor: [9] };

export function ecranDe({ dit, couleur = "#f2994a", main = "green", ratee, feuille }: Options): Ecran {
  return {
    dit,
    largeur: 1440,
    hauteur: 900,
    etapes: [{ cliquer: '#projets > button[title^="parade — "]' }, ...(feuille === undefined ? [] : [{ cliquer: '[data-ticket="12"] .board-card-title' }])],
    donnees: () => {
      const RENDU = rendu(feuille !== undefined);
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
