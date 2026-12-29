// @ts-check

import { created } from "../components/element/element.js";
import { folded } from "../components/folded/folded.js";
import { lineEmpty } from "../components/line-empty/line-empty.js";

/** @typedef {{ createElement(balise: string): any }} Fabrique */
/** @typedef {{ station: string, projet: string, typeAppel: string, nombre: number }} Call */
/** @typedef {{ limite: string, pauseJusqua?: string | null, utilise: number, maximum: number, renouvellement?: string | null, parStationEtProjet?: readonly Call[] }} QuotaGithub */

export const THRESHOLD_OF_ALERT = 0.8;
export const TITLE = "GitHub quota";
export const WITHOUT_DATA = "No GitHub calls recorded over the last hour.";
export const UNREADABLE = "GitHub quota unreadable";
export const DETAIL = "Calls over the last hour";
export const DETAIL_RESUME = "per station and per project";
const LIMITS = /** @type {Record<string, string>} */ ({ core: "reads and writes", ecriture: "writes" });

const numberFinished = (/** @type {unknown} */ n) => typeof n === "number" && Number.isFinite(n);
const hourHM = (/** @type {string} */ iso) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
const instant = (/** @type {unknown} */ v) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : undefined);

/** @param {QuotaGithub} quota */
export function readOfQuota(quota) {
  const { utilise, maximum } = quota;
  if (!numberFinished(utilise) || !numberFinished(maximum) || maximum <= 0 || utilise < 0) return { lisible: false };
  const part = Math.min(utilise / maximum, 1);
  const renewal = instant(quota.renouvellement);
  const what = Object.hasOwn(LIMITS, quota.limite) ? ` (${LIMITS[quota.limite]})` : "";
  return {
    lisible: true,
    part,
    ton: utilise / maximum >= THRESHOLD_OF_ALERT ? "alerte" : "normal",
    ligne: `${utilise} / ${maximum} calls used${what}`,
    renouvellement: renewal === undefined ? "renewal time unknown" : `renews around ${hourHM(renewal)}`,
  };
}

/** @param {readonly Call[]} calls */
export function linesOfTheUsage(calls) {
  return calls
    .filter((a) => typeof a === "object" && a !== null && numberFinished(a.nombre) && a.nombre > 0 && typeof a.station === "string" && typeof a.projet === "string")
    .toSorted((a, b) => b.nombre - a.nombre)
    .map((a) => `${a.station}, ${a.projet}: ${a.nombre} ${a.typeAppel}`);
}

let detailOpen = false;

/** @param {Fabrique} doc @param {QuotaGithub} quota */
export function setTheQuota(doc, quota) {
  const root = created(doc, "section");
  root.className = "quota-github";
  root.ariaLabel = TITLE;
  const shows = readOfQuota(quota);
  if (!shows.lisible) {
    root.dataset.ton = "illisible";
    root.append(lineEmpty(doc, UNREADABLE, { classe: "quota-illisible" }));
    return root;
  }
  root.dataset.ton = shows.ton;
  const head = created(doc, "p");
  head.className = "quota-ligne";
  head.append(created(doc, "strong", TITLE), created(doc, "span", `${shows.ligne} · ${shows.renouvellement}`));
  const bar = created(doc, "div");
  bar.className = "quota-barre";
  bar.role = "meter";
  bar.ariaLabel = `${quota.utilise} of ${quota.maximum} GitHub calls used`;
  const filled = created(doc, "div");
  filled.className = "quota-rempli";
  filled.style.setProperty("--part", `${Math.round((shows.part ?? 0) * 100)}%`);
  bar.append(filled);
  root.append(head, bar);
  if (quota.parStationEtProjet === undefined) return root;
  const lines = linesOfTheUsage(Array.isArray(quota.parStationEtProjet) ? quota.parStationEtProjet : []);
  const content = created(doc, "div");
  content.className = "quota-usage";
  if (lines.length === 0) content.append(lineEmpty(doc, WITHOUT_DATA, { classe: "quota-sans-donnees" }));
  else {
    const list = created(doc, "ul");
    for (const line of lines) list.append(created(doc, "li", line));
    content.append(list);
  }
  root.append(folded(doc, { titre: DETAIL, resume: DETAIL_RESUME, ouvert: detailOpen, basculer: (opened) => void (detailOpen = opened) }, [content]));
  return root;
}
