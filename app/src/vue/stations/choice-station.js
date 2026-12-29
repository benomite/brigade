// @ts-check

/** @typedef {import("../components/element/element.js").Fabrique} Fabrique */
/** @typedef {import("../../stations/stations.ts").StationVue} StationVue */

export const RECOMMENDED = "recommended";

/**
 * @param {string} name
 * @param {boolean} computer
 */
export const BRING_BACK = (name, computer) =>
  computer ? `open Brigade on ${name}, or log in there: its station starts with your session` : `switch ${name} on, or start its brigade-station service there: it starts with the machine`;

/**
 * @param {string} since
 * @param {string} name
 * @param {boolean} computer
 */
export const OUTSIDE_LINE_SINCE = (since, name, computer) => `${since.charAt(0).toUpperCase()}${since.slice(1)}: ${BRING_BACK(name, computer)}`;

/**
 * @param {string} name
 * @param {string} project
 */
export const AT_RETURN = (name, project) => `${name} is offline: it takes ${project} when it comes back.`;

