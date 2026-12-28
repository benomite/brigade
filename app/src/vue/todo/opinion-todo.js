// @ts-check

import { setOpinionOfRepository } from "../page-project/repository-not-prepare.js";

/** @typedef {import("../page-project/repository-not-prepare.js").State} State */

/** @param {import("../components/element/element.js").Fabrique} doc @param {State} state @param {() => void} prepare */
export const setOpinionOfTodo = (doc, state, prepare) => setOpinionOfRepository(doc, "todo", state, prepare);
