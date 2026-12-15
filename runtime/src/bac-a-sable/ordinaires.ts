// Les tickets ordinaires sur une station distante — le Mac du chef. Une
// station sans cloison ne prend que les tickets qui demandent une de ses
// capacités ; déclarée `distante+ordinaires` (`stations-declarees.ts`), elle
// prend aussi ceux qui ne demandent rien, à une condition : que son poste ait
// le bac à sable de Claude Code. Son cook part alors dedans, avec la
// configuration de `configuration.ts`. Sans bac à sable, elle n'en prend
// aucun, et le dit — avec la raison.
//
// Le bac à sable se constate sur le poste (`detection.ts`), qui le dit à la
// box quand il s'annonce ou réclame (`BacASableDeLaStation`) ; la box en tire
// la configuration de chaque cook — c'est elle qui tient la liste réseau du
// projet — et la remet avec la mission, dans les arguments de `claude`.
//
// Pur : rien n'est lu ni écrit ici.
import { posix } from "node:path";
import type { Regle } from "../reseau.ts";
import { BacASableInvalide, configurer, type ConfigDeBacASable } from "./configuration.ts";
import type { Detection } from "./detection.ts";

// Ce qu'une station distante disait de son bac à sable.
type BacASableDeLaStation = { available: true; version: string; home: string; worktrees: string; caches: string[] } | { available: false; reason: string };

// Ce que la box retient d'un poste dont le bac à sable est là : de quoi
// configurer celui de chacun de ses cooks.
export type Poste = { version: string; home: string; worktrees: string; caches: string[] };

export type Constat = { disponible: true; poste: Poste } | { disponible: false; raison: string };

// La station prend les tickets ordinaires, et n'a rien dit de son bac à
// sable : une app d'avant ce réglage, qui ne le sonde pas.
export const NON_DIT = "the station did not say whether its workstation has the Claude Code sandbox — its app does not probe for it yet";

const RAISON_MAX = 300;
const texte = (valeur: unknown): valeur is string => typeof valeur === "string" && valeur.trim() !== "";
const absolu = (valeur: unknown): valeur is string => texte(valeur) && posix.isAbsolute(valeur);

// Le run d'essai d'un poste : la configuration d'un cook ne dépend de son run
// que par le nom de son worktree, un nom sans motif ni séparateur.
const ESSAI = "essai";

// Ce que la box tient du bac à sable d'une station, d'après ce qu'elle en dit.
// Disponible n'est retenu que si la configuration d'un cook s'en écrit : un
// poste qui pose ses worktrees là où un cook ne doit rien lire est
// indisponible, et la raison le dit.
export function constater(dit: unknown, hotes: Regle[]): Constat {
  if (dit === undefined || dit === null) return { disponible: false, raison: NON_DIT };
  const { available, reason, version, home, worktrees, caches } = dit as Record<string, unknown>;
  if (available === false) return { disponible: false, raison: texte(reason) ? reason.trim().slice(0, RAISON_MAX) : "the station says it is unavailable, without saying why" };
  const lisibles = Array.isArray(caches) && caches.every(absolu);
  if (available !== true || !texte(version) || !absolu(home) || !absolu(worktrees) || !lisibles) {
    return { disponible: false, raison: "what the station says about its sandbox cannot be read: it needs its `claude` version, and absolute paths for the account, the worktrees and the caches" };
  }
  const poste: Poste = { version: version.trim().slice(0, 40), home, worktrees, caches: caches as string[] };
  try {
    configurerLeCook(poste, ESSAI, hotes);
  } catch (erreur) {
    if (!(erreur instanceof BacASableInvalide)) throw erreur;
    return { disponible: false, raison: `the sandbox configuration does not hold on this workstation — ${erreur.message}`.slice(0, RAISON_MAX) };
  }
  return { disponible: true, poste };
}

// Le fichier où la station remet son ticket au cook de ce run : à côté de son
// worktree, comme son flux — hors de ce qui se commite. Dans le bac à sable,
// `gh` n'a aucun identifiant (`~/.config/gh` et le trousseau sont refusés) :
// le cook n'y lirait pas son ticket, et s'arrêterait sans rien faire.
export function ticketRemisAuCook(poste: Pick<Poste, "worktrees">, run: string): string {
  return `${posix.join(poste.worktrees, run)}.ticket.md`;
}

// La configuration du bac à sable du cook de ce run, sur ce poste : il y lit
// le ticket que la station lui remet, et rien d'autre hors de son worktree.
export function configurerLeCook(poste: Poste, run: string, hotes: Regle[]): ConfigDeBacASable {
  return configurer({ worktree: posix.join(poste.worktrees, run), caches: poste.caches, hotes, home: poste.home, lit: [ticketRemisAuCook(poste, run)] });
}

// Ce que le poste dit à la box de son bac à sable, d'après sa détection. Les
// lieux sont ceux du poste : son compte, où il pose les worktrees des cooks
// du projet, les caches du projet.
export function pourLaBox(detection: Detection, lieux: { home: string; worktrees: string; caches: string[] }): BacASableDeLaStation {
  return detection.disponible ? { available: true, version: detection.version, ...lieux } : { available: false, reason: detection.raison };
}

