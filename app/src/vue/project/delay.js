// @ts-check

/** @typedef {import("../components/element/element.js").Fabrique} Fabrique */
/** @typedef {import("../../projects/request.ts").Delay} Delay */

/** @param {number} ms */
export function durationInClear(ms) {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return "under a minute";
  const [days, hours, remaining] = [Math.floor(minutes / 1440), Math.floor((minutes % 1440) / 60), minutes % 60];
  if (days > 0) return hours === 0 ? `${days} d` : `${days} d ${hours} h`;
  if (hours > 0) return remaining === 0 ? `${hours} h` : `${hours} h ${remaining} min`;
  return `${minutes} min`;
}

