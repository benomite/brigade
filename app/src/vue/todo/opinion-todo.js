// @ts-check

import { setOpinionOfRepository } from "../project/repository-not-prepared.js";

/** @typedef {import("../project/repository-not-prepared.js").State} State */

/**
 * @param {import("../components/element/element.js").Fabrique} doc
 * @param {State} state
 * @param {() => void} prepare
 */
export const setOpinionOfTodo = (doc, state, prepare) => setOpinionOfRepository(doc, "todo", state, prepare);
