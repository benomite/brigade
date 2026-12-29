// @ts-check

export const WAIT_MAX_MS = 60_000;

export const RAIL_NOT_READ = "the rail is not read: nothing came back in a minute — check that GitHub is reachable and that a station serves this project";

/**
 * @param {Map<string, number>} since
 * @param {string} name
 * @param {number} now
 * @returns {boolean}
 */
export function waitExhausted(since, name, now) {
  const start = since.get(name) ?? now;
  since.set(name, start);
  return now - start >= WAIT_MAX_MS;
}
