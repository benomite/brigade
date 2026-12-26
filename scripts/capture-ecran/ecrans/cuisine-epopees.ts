// « parade » with two open epics (#4827): « Pay by card », whose PR is open and which waits for the chef, and « Dark mode »;
// two not split yet (#5634): « Refunds » on the rail, « Invoices » off it;
// a ready card and a backlog card say which open tickets they wait for (#4837); three children name them, one served child is not released yet, two tickets are lone. Same box output as `cuisine-figee.ts`.
import type { Facts } from "../../../app/src/facts.ts";
export { PROJETS } from "./cuisine-figee.ts";
import { RENDUS as FIGEES } from "./cuisine-figee.ts";
import type { Rendu } from "./commun.ts";

const issue = (ticket: number) => `https://github.com/chef/parade/issues/${ticket}`;
const pull = (n: number) => ({ number: n, url: `https://github.com/chef/parade/pull/${n}` });
const carte = (ticket: number, title: string, more: object = {}) => ({ ticket, title, url: issue(ticket), tries: 0, pr: null, ...more });

const FAITS: Facts = {
  etat: "ouverte",
  lu: "2026-10-13T10:04:11.000Z",
  compteurs: { rail: 2, auTravail: 1, aLaPass: 1, attend: 1, livres24h: 2 },
  kitchenBoard: {
    columns: [
      { key: "backlog", title: "Backlog", cards: [carte(40, "A lone idea"), carte(47, "Ask the bank", { epic: 30 }), carte(48, "Wire the bank", { epic: 30, waitsFor: [47] })] },
      { key: "ready", title: "Ready", cards: [carte(41, "Card form", { epic: 10 }), carte(42, "3-D Secure", { epic: 10 }), carte(22, "A lone ticket", { waitsFor: [40, 47] })] },
      { key: "cooking", title: "Cooking", cards: [carte(43, "Dark palette", { epic: 20 })] },
      { key: "pass", title: "At the pass", cards: [carte(30, "The green pass", { pr: pull(32) })] },
      { key: "parked", title: "Parked", cards: [] },
      { key: "served", title: "Served", cards: [carte(44, "Payment API", { epic: 10, notReleased: true, pr: pull(33) }), carte(9, "The measures report", { pr: pull(19) })] },
    ],
    epics: [
      { number: 10, title: "Epic: Pay by card", url: issue(10), children: 4, done: 1, backlog: 1, ready: 2, cooking: 0, pass: 0, parked: 0, left: [{ ticket: 45, why: "idle" }], pr: pull(90), forTheChef: true, isParked: false },
      { number: 30, title: "Epic: Bank transfers", url: issue(30), children: 16, done: 14, backlog: 2, ready: 0, cooking: 0, pass: 0, parked: 0, left: [{ ticket: 47, why: "human" }, { ticket: 48, why: "depends", on: 47 }], pr: null, forTheChef: false, isParked: false },
      { number: 32, title: "Epic: Refunds", url: issue(32), children: 0, done: 0, backlog: 0, ready: 0, cooking: 0, pass: 0, parked: 0, left: [], pr: null, forTheChef: false, isParked: false, onTheRail: true },
      { number: 31, title: "Epic: Invoices", url: issue(31), children: 0, done: 0, backlog: 0, ready: 0, cooking: 0, pass: 0, parked: 0, left: [], pr: null, forTheChef: false, isParked: false },
      { number: 20, title: "Epic: Dark mode", url: issue(20), children: 2, done: 0, backlog: 0, ready: 0, cooking: 1, pass: 0, parked: 0, left: [], pr: null, forTheChef: false, isParked: false },
    ],
  },
  attend: [{ ticket: 10, titre: "Epic: Pay by card", url: issue(10), chef: { sorte: "parked-chef", texte: "Should card payment open to every customer at once, or behind a setting first?\n- [resume] Every customer at once\n- [resume] Behind a setting first" } }],
};

export const RENDUS: Record<string, Rendu> = { ...FIGEES, parade: { ...(FIGEES.parade as Rendu), facts: FAITS } };
