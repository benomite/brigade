// @ts-check
// L'avis « pas préparé pour Brigade » sous les colonnes, à côté du TODO — pas un ticket : le même avis et le même
// bouton que sur la page du projet (page-project/repository-not-prepare.js).

import { setOpinionOfRepository } from "../page-project/repository-not-prepare.js";

/** @typedef {import("../page-project/repository-not-prepare.js").State} State */

/** @param {import("../bricks.js").Fabrique} doc @param {State} state @param {() => void} prepare */
export const setOpinionOfTodo = (doc, state, prepare) => setOpinionOfRepository(doc, "todo", state, prepare);
