// @ts-check

import { durationInClear } from "./project/delay.js";

/** @typedef {import("./components/element/element.js").Fabrique} Fabrique */
/**
 * @typedef {{ kind: "rate-limit", resetAt: number | string } | { kind: "other" } | null} Refusal
 * @typedef {{ reading: unknown, readAt: number | string | null, stale: boolean, refusal: Refusal }} StateOfRead
 */

/** @param {number | string} instant */
const hour = (instant) => new Date(instant).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(/\s[AP]M$/, "");

/**
 * @param {StateOfRead} state
 * @param {{ maintenant: number, essaiA?: number | string, titre?: string, pourquoi?: string, panneauVisible: boolean }} contexte `titre` : ce que la lecture ratée a dit d'elle-même ; `pourquoi` : ce que l'app a obtenu, en une phrase
 * @returns {{ sorte: "rien" } | { sorte: "rail", ligne: string, survol?: string } | { sorte: "erreur", ligne: string }}
 */
export function tellTheRead(state, { maintenant: now, essaiA: trialA, titre: title, pourquoi: why, panneauVisible: panelVisible }) {
  const { reading, readAt, stale, refusal } = state;
  const detail = panelVisible && why !== undefined && why.trim() !== "" ? why.trim() : undefined;
  if (reading === null || reading === undefined || readAt === null) {
    if (refusal === null && !stale) return { sorte: "rien" };
    const limit = refusal?.kind === "rate-limit" ? `GitHub limits this account's requests until ${hour(refusal.resetAt)}` : title ?? "GitHub did not give the rail";
    const trial = trialA === undefined ? "" : ` — tried at ${hour(trialA)}`;
    return { sorte: "erreur", ligne: `the rail is not drawn: ${limit}${trial}${detail === undefined ? "" : `. ${detail}`}` };
  }
  if (!stale) return { sorte: "rien" };
  const age = `read ${durationInClear(now - new Date(readAt).getTime())} ago`;
  const shows = `the rail shows the ${hour(readAt)} reading`;
  const cause = refusal?.kind === "rate-limit" ? `GitHub limits this account's requests until ${hour(refusal.resetAt)}` : "The last reading of GitHub failed";
  return { sorte: "rail", ligne: `${cause} — ${shows} · ${age}`, ...(detail === undefined ? {} : { survol: detail }) };
}

/**
 * @param {Fabrique} doc
 * @param {ReturnType<typeof tellTheRead>} saidOne
 * @returns {any[]}
 */
export function setTheRead(doc, saidOne) {
  if (saidOne.sorte === "rien") return [];
  const line = doc.createElement(saidOne.sorte === "erreur" ? "h3" : "p");
  line.textContent = saidOne.ligne;
  if (saidOne.sorte === "rail") {
    line.className = "fraicheur perime";
    if (saidOne.survol !== undefined) line.title = saidOne.survol;
  }
  return [line];
}
