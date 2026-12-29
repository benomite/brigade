// @ts-check

import { durationInClear } from "../project/delay.js";

/** @typedef {import("../../details-github.ts").Event} Event */
/** @typedef {{ createElement(balise: string): any }} Fabrique */

const WORDS = { filed: "filed", qualified: "ready to cook", taken: "taken by a cook", delivered: "delivered", "sent back": "sent back", approved: "approved by the pass", parked: "parked", answered: "answered", merged: "merged", released: "released" };
const chosen = new Map();

/** @param {number} tokens */
const tokensText = (tokens) => (tokens >= 1_000_000 ? `${(tokens / 1_000_000).toFixed(1)}M` : `${Math.max(1, Math.round(tokens / 1000))}k`);
/**
 * @param {Event} step
 * @param {number | null} lasted
 */
const sentence = ({ event, at, try: n, tokens }, lasted) =>
  [`${at.slice(0, 10)} ${at.slice(11, 16)}`, `${WORDS[event]}${n === undefined ? "" : `, try ${n}`}`, ...(lasted === null ? [] : [durationInClear(lasted)]), ...(tokens === undefined ? [] : [`${tokensText(tokens)} tokens`])].join(" · ");

const LEGEND = [["a step", "legende-marque"], ["sent back by the pass", "legende-marque", "sent back"], ["as long as its step lasted", "legende-trait"]];

/**
 * @param {Fabrique} doc
 * @param {Event[]} steps
 */
function legendOf(doc, steps) {
  const legend = Object.assign(doc.createElement("ul"), { className: "legende", ariaLabel: "legend of the ticket's life" });
  for (const [text, className, event] of LEGEND.filter(([, , event]) => event === undefined || steps.some((step) => step.event === event))) {
    const mark = Object.assign(doc.createElement("span"), { className, ariaHidden: "true" });
    if (event !== undefined) mark.dataset.event = event;
    const item = doc.createElement("li");
    item.append(mark, text);
    legend.append(item);
  }
  return legend;
}

/**
 * @param {Fabrique} doc
 * @param {string} key
 * @param {Event[]} steps
 */
export function renderTimeline(doc, key, steps) {
  const lasted = steps.map(({ at }, rank) => Date.parse(steps[rank + 1]?.at ?? at) - Date.parse(at));
  const whole = lasted.reduce((sum, ms) => sum + ms, 0);
  const tokens = steps.reduce((sum, { tokens: spent = 0 }) => sum + spent, 0);
  const total = doc.createElement("p");
  total.className = "duree-totale";
  total.textContent = [`${durationInClear(whole)} in all`, ...(tokens === 0 ? [] : [`${tokensText(tokens)} tokens`])].join(" · ");
  const line = doc.createElement("div");
  line.className = "frise";
  line.role = "slider";
  line.tabIndex = 0;
  line.ariaLabel = "the life of the ticket, one step at a time";
  line.ariaValueMin = "1";
  line.ariaValueMax = String(steps.length);
  const said = doc.createElement("p");
  said.className = "etape";
  const stretches = steps.map(({ event }, rank) => {
    const stretch = doc.createElement("span");
    stretch.className = "troncon";
    stretch.dataset.event = event;
    stretch.style.setProperty("--duree", String(whole === 0 ? 0 : (lasted[rank] ?? 0) / whole));
    stretch.addEventListener("pointerenter", () => show(rank));
    stretch.addEventListener("click", () => show(rank));
    return stretch;
  });
  /** @param {number} rank */
  const show = (rank) => {
    const at = Math.max(0, Math.min(steps.length - 1, rank));
    chosen.set(key, at);
    stretches.forEach((stretch, other) => stretch.classList.toggle("choisi", other === at));
    line.ariaValueNow = String(at + 1);
    line.ariaValueText = said.textContent = sentence(/** @type {Event} */ (steps[at]), at === steps.length - 1 ? null : (lasted[at] ?? 0));
  };
  line.addEventListener("keydown", (/** @type {KeyboardEvent} */ event) => {
    const now = chosen.get(key) ?? steps.length - 1;
    const to = { ArrowLeft: now - 1, ArrowDown: now - 1, ArrowRight: now + 1, ArrowUp: now + 1, Home: 0, End: steps.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault?.();
    show(to);
  });
  line.append(...stretches);
  show(chosen.get(key) ?? steps.length - 1);
  return steps.length < 2 ? [line, said] : [total, line, said, legendOf(doc, steps)];
}
