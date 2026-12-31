// @ts-check

import { created } from "../element/element.js";
import { folded } from "../folded/folded.js";
import { blockOfAction } from "../card/todo-action.js";

/** @typedef {import("../element/element.js").Fabrique} Fabrique */

export const ADD_A_SERVER = "Add a server";
export const INSTALL_COMMAND = "curl -fsSL https://github.com/benomite/brigade/releases/download/station/installer-station.sh | sh";
export const WHAT_IT_ADDS = "a station on an always-on machine";
export const WHERE_TO_RUN = "paste this line in a terminal on an always-on Linux server or Mac, then sign it in to this same GitHub account:";
export const ONCE_INSTALLED = "Once it is installed, it shows here within a minute, and one click makes it cook this project.";

/**
 * @param {Fabrique} doc
 * @param {{ ouvert: boolean, basculer: (opened: boolean) => void, copier: (command: string) => Promise<unknown> | undefined }} etat
 */
export function addServer(doc, { ouvert: opened, basculer: toggle, copier: copy }) {
  const after = created(doc, "p", ONCE_INSTALLED);
  after.className = "apres";
  const root = folded(doc, { titre: ADD_A_SERVER, resume: WHAT_IT_ADDS, ouvert: opened, basculer: toggle }, [blockOfAction(doc, { avant: WHERE_TO_RUN, commande: INSTALL_COMMAND }, copy), after]);
  root.className = "replie ajout-de-serveur";
  return root;
}
