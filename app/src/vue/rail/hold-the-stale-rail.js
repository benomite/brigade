// @ts-check
import { created } from "../components/element/element.js";
import { staleSentence } from "./age-of-rail.js";
import { tellTheRead, setTheRead } from "./read-stale.js";

const REDRAW_MS = 15_000;

/**
 * @typedef {object} EnvOfStaleRail
 * @property {Document} document
 * @property {HTMLElement} rail
 * @property {() => { nom: string } | undefined} current
 * @property {Map<string, unknown>} heldOnes
 * @property {() => boolean} panelAFicher
 * @property {(project: any) => void} setRail
 * @property {(poll: () => void, ms: number) => unknown} every
 */

/** @param {EnvOfStaleRail} env */
export function holdTheStaleRail(env) {
  /** @type {Map<string, number>} */
  const waitsOfRail = new Map();

  /** @param {number | string} readOne */
  function freshness(readOne) {
    const stale = staleSentence(readOne, Date.now());
    return stale === undefined ? [] : [created(env.document, "p", stale, "fraicheur")];
  }

  /**
 * @param {{ depuis: string, raison: string }} stale
 * @param {number | string} readOne
 */
  function signStale({ raison: reason }, readOne) {
    const saidOne = tellTheRead({ reading: true, readAt: readOne, stale: true, refusal: { kind: "other" } }, { maintenant: Date.now(), pourquoi: reason, panneauVisible: env.panelAFicher() });
    return setTheRead(env.document, saidOne);
  }

  env.every(() => {
    const current = env.current();
    if (current !== undefined && (env.heldOnes.has(current.nom) || waitsOfRail.has(current.nom)) && !env.rail.hidden) env.setRail(current);
  }, REDRAW_MS);

  return { freshness, signStale, waitsOfRail };
}
