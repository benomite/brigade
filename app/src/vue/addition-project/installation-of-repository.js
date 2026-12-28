// @ts-check

import { RETRY } from "../lexicon/lexicon.js";

/** @typedef {import("../components/element/element.js").Fabrique} Fabrique */
/** @typedef {{ ready: boolean, missingBindings?: readonly string[] | boolean, missingLabels?: readonly string[] | boolean }} StateOfRepository */

export const READY = (/** @type {string} */ repository) => `${repository} is set up for brigade.`;
export const PREPARE = (/** @type {string} */ repository) => `${repository} is now set up for brigade.`;
export const IN_PROGRESS = (/** @type {string} */ repository) => `Setting up ${repository} for brigade…`;
export const FAILURE = (/** @type {string} */ repository) => `${repository} could not be set up.`;
export const UNREADABLE = (/** @type {string} */ repository) => `${repository} could not be checked.`;
export { RETRY };

