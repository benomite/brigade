// @ts-check

import { buttonAction } from "../action-button/action-button.js";
import { lineError } from "../line-error/line-error.js";

/** @typedef {{ createElement(balise: string): any }} Fabrique */
/** @typedef {{ pr: string, numero: number, valeur?: string } | { fait: string } | { enCours: string } | { refus: string, detail?: string }} Says */

export const BY_PR = "a change opens a pull request, applied once merged";
export const PROPOSES = "proposed in";

/**
 * @param {Fabrique} doc
 * @param {{ nom: string, cle?: string, niveau?: any, valeur?: (any | string)[], controle?: any[], depot?: boolean, dessous?: any[], classe?: string }} reglage
 */
export function rowOfSetting(doc, { nom: name, cle: key, niveau: level, valeur: value = [], controle: control = [], depot: repository, dessous: below = [], classe }) {
  const row = doc.createElement("div");
  row.className = classe === undefined || classe === "" ? "reglage" : `reglage ${classe}`;
  if (key !== undefined) row.dataset.cle = key;
  const named = doc.createElement("span");
  named.className = "nom";
  named.textContent = name;
  if (level !== undefined) named.append(level);
  const isWorth = doc.createElement("p");
  isWorth.className = "valeur";
  isWorth.append(...value);
  const field = doc.createElement("div");
  field.className = "champ";
  field.append(...control);
  row.append(named, isWorth, field);
  if (repository ?? level?.dataset?.niveau === "project") {
    row.dataset.depot = "";
    const line = doc.createElement("p");
    line.className = "par-pr";
    line.textContent = BY_PR;
    row.append(line);
  }
  row.append(...below);
  return row;
}

/**
 * @param {Fabrique} doc
 * @param {Says | undefined} said
 * @param {{ ouvrir?: (url: string) => void }} [gestes]
 * @returns {any[]}
 */
export function saysOfSetting(doc, said, { ouvrir: open } = {}) {
  if (said === undefined) return [];
  if ("refus" in said) return said.refus === "" ? [] : [lineError(doc, said.refus, said.detail ?? "", { classe: "dit refus", alerte: true })];
  const line = doc.createElement("p");
  if ("enCours" in said) {
    line.className = "dit en-cours";
    line.textContent = said.enCours;
    return [line];
  }
  if ("fait" in said) {
    line.className = "dit fait";
    line.textContent = said.fait;
    return [line];
  }
  line.className = "dit propose";
  const text = doc.createElement("span");
  text.textContent = said.valeur === undefined || said.valeur === "" ? PROPOSES : `${said.valeur} ${PROPOSES}`;
  const link = buttonAction(doc, `pull request #${said.numero}`, () => open?.(said.pr), { sorte: "discret" });
  link.className = "action ouvrir-la-pr";
  if (link.children[0] !== undefined) link.children[0].title = said.pr;
  line.append(text, link);
  return [line];
}
