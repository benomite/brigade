// @ts-check

import { button } from "../components/button/button.js";
import { created } from "../components/element/element.js";

/** @typedef {import("../components/element/element.js").Fabrique} Fabrique */
/** @typedef {import("../../projects/request.ts").AccessBlocked} Access */
/** @typedef {import("../../projects/request.ts").Refusal} Refusal */
/** @typedef {import("../../projects/request.ts").FailureOfClone} Clone */

export const OPEN_COOKS = "open Cooks";

const DETAIL_OF_GIT = /\s*\(git: ([^)]*)\)\.?$/;

/**
 * @param {Fabrique} doc
 * @param {{ refusee: boolean, acces: Access | null, clone?: Clone | null, refus: Refusal | null, ouvrir: () => void }} options
 */
export function lineOfAlert(doc, { refusee: refused, acces: access, clone = null, refus: refusal, ouvrir: open }) {
  const causes = [
    ...(access === null ? [] : [access.raison.replace(DETAIL_OF_GIT, "").replace(/\.$/, "")]),
    ...(access !== null || clone === null ? [] : [clone.raison.replace(/\.$/, "")]),
    ...(refusal === null || refused || clone !== null ? [] : [refusal.message.replace(/\.$/, "")]),
  ];
  if (causes.length === 0) return null;
  const pose = created(doc, "p");
  pose.className = "alerte-de-cuisine";
  pose.role = "alert";
  const said = created(doc, "span", `${causes.join(" · ")}.`);
  const link = button(doc, OPEN_COOKS, open);
  link.className = "lien";
  pose.append(said, link);
  return pose;
}
