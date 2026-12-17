// Un projet sur GitLab (#5759), tel qu'une box le rend : « escale », dont les tickets et le code vivent sur gitlab.com — ses cartes
// pointent vers ses tickets et ses merge requests GitLab.
import type { Project } from "../../../app/src/config.ts";
import type { Facts } from "../../../app/src/facts.ts";
import type { Rendu } from "./commun.ts";

export const PROJETS_SUR_GITLAB: Project[] = [{ nom: "escale", dossier: "/Users/chef/code/escale", depot: "atelier/escale", tickets: "gitlab", code: "gitlab", couleurs: { onglet: "#6b5bd2", accent: "#6b5bd2" } }];

const ticket = (n: number) => `https://gitlab.com/atelier/escale/-/issues/${n}`;
const carte = (n: number, titre: string, mr: number | null = null) => ({ ticket: n, title: titre, url: ticket(n), tries: 0, pr: mr === null ? null : { number: mr, url: `https://gitlab.com/atelier/escale/-/merge_requests/${mr}` } });
const colonnes = (cartes: Record<string, ReturnType<typeof carte>[]>) =>
  [["backlog", "Backlog"], ["ready", "Ready"], ["cooking", "Cooking"], ["pass", "At the pass"], ["parked", "Parked"], ["served", "Served"]].map(([key, title]) => ({ key: key as "backlog", title: title as string, cards: cartes[key as string] ?? [] }));

const FAITS: Facts = {
  etat: "ouverte",
  lu: "2026-10-13T10:04:11.000Z",
  compteurs: { rail: 2, auTravail: 1, aLaPass: 1, attend: 0, livres24h: 1 },
  kitchenBoard: {
    columns: colonnes({
      ready: [carte(8, "Les horaires d'ouverture")],
      cooking: [carte(6, "La carte des vins")],
      pass: [carte(5, "Le plan de salle", 11)],
      served: [carte(3, "La page d'accueil", 9)],
    }),
  },
  attend: [],
};

const STATUS = [
  "project    escale",
  "kitchen    open",
  "",
  "rail       1 taken · 1 in pass · 1 queued",
  "  #6  taken  prio:1  by box/claude since 9 min, no progress since 2 min, lease 30 min left  La carte des vins",
  "  #8  queued  -  since 14 min  Les horaires d'ouverture",
  "  #5  in pass  -  since 6 min, cooked by box/claude  Le plan de salle",
  "",
  "cooks      1 running",
  "",
].join("\n");

export const RENDUS_GITLAB: Record<string, Rendu> = {
  escale: { facts: FAITS, status: STATUS, station: ["station    box — Debian 12, 8 cœurs", "machine    disponible · charge 1.2", "quota      tient", ""].join("\n") },
};
