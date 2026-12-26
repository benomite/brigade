// @ts-check
// One screen change, as the review read it (design-review/read-review.ts): its name, what changed, and its images. On a
// computer before and after are side by side (or one of them, by its tab); on a phone one at a time, Before or After. A
// new or removed screen shows its only image and says why; an image that cannot be read says so, with its reason. The
// only place of the view that draws before and after: the design review and the card to look at both use it. Skin:
// `screen-change.css`. Names, notes and reasons are set as text. This module does not touch `document`: it receives
// what creates an element (a fake in the tests).

import { button } from "../button/button.js";
import { lineError } from "../line-error/line-error.js";
import { READING, RETRY } from "../../lexicon.js";

/** @typedef {{ createElement(tag: string): any }} Fabrique */
/** @typedef {import("../../../design-review/read-review.ts").Picture} Picture */
/** @typedef {Extract<import("../../../design-review/read-review.ts").DesignSeen, { kind: "review" }>["screens"][number]} Screen */
/** @typedef {"side" | "before" | "after"} Mode */

export const BADGES = { changed: "Changed", new: "New screen", removed: "Removed", proof: "To check" };
const ONLY = { changed: "", new: "New screen: there is no earlier image.", removed: "Removed screen: there is no new image.", proof: "" };
const ROLES = { before: "Before", after: "After", reference: "Reference" };
const MODES = /** @type {const} */ ([["side", "Side by side"], ["before", "Before"], ["after", "After"]]);
export const IMAGE_FAILED = "This image could not be read.";

/** @param {Pick<Screen, "before" | "after">} screen */
export const kindOfChange = ({ before, after }) => (before === null && after === null ? "proof" : before === null ? "new" : after === null ? "removed" : "changed");

/**
 * @param {Fabrique} doc
 * @param {{ screen: Pick<Screen, "name" | "note" | "before" | "after"> & { reference?: Picture | null }, phone: boolean, retry?: () => void, changed?: (mode: Mode) => void }} input
 * `retry` : a failed image offers `Try again`; `changed` : told when a tab is chosen or an image is loaded or fails.
 * @returns {any} the element; `show(mode)` shows before, after or both; `ready()` says every image is loaded
 */
export function screenChange(doc, { screen, phone, retry, changed }) {
  /** @param {string} tag @param {string} [cls] @param {string} [text] */
  const el = (tag, cls, text) => {
    const made = doc.createElement(tag);
    if (cls !== undefined) made.className = cls;
    if (text !== undefined) made.textContent = text;
    return made;
  };
  const kind = kindOfChange(screen);
  const pair = kind === "changed";
  /** @type {Mode} */
  let mode = phone ? "before" : "side";
  // What happens while it is built is no news: the caller reads `ready()` once it has the element.
  let built = false;
  const tell = () => void (built && changed?.(mode));

  const root = el("section", "changement-d-ecran");
  root.dataset.telephone = String(phone);
  root.dataset.sorte = kind;
  const line = el("div", "changement-ligne");
  line.append(el("h3", "changement-nom", screen.name), el("span", "changement-badge", BADGES[kind]));
  root.append(line);
  if (screen.note !== "") root.append(el("p", "changement-note", screen.note));
  if (ONLY[kind] !== "") root.append(el("p", "changement-pourquoi", ONLY[kind]));
  const tabs = pair
    ? MODES.filter(([id]) => !phone || id !== "side").map(([id, text]) => {
        const tab = button(doc, text, () => (show(id), changed?.(id)), { grand: phone });
        tab.dataset.mode = id;
        return tab;
      })
    : [];
  if (tabs.length > 0) {
    const row = el("div", "changement-onglets");
    row.append(...tabs);
    root.append(row);
  }

  /** @type {{ role: "before" | "after" | "reference", pane: any, state: "loading" | "ready" | "failed" }[]} */
  const panes = [];
  const images = el("div");
  images.className = "changement-images";
  for (const role of /** @type {const} */ (["before", "after", "reference"])) {
    const picture = screen[role] ?? null;
    if (picture === null) continue;
    const pane = el("figure", "changement-volet");
    const box = el("div", "changement-image");
    const one = { role, pane, state: /** @type {"loading" | "ready" | "failed"} */ ("loading") };
    /** @param {string} why */
    const fail = (why) => {
      one.state = box.dataset.etat = "failed";
      box.replaceChildren(lineError(doc, IMAGE_FAILED), el("p", "changement-raison", why), ...(retry === undefined ? [] : [button(doc, RETRY, () => retry(), { grand: phone })]));
      tell();
    };
    box.append(el("span", "changement-attente", READING));
    if ("error" in picture) fail(picture.error);
    else {
      const img = el("img");
      img.alt = `${screen.name}, ${ROLES[role].toLowerCase()}`;
      img.draggable = false;
      img.addEventListener("load", () => {
        one.state = box.dataset.etat = "ready";
        tell();
      });
      img.addEventListener("error", () => fail("The image data is not a picture."));
      img.src = picture.data;
      box.append(img);
    }
    pane.append(el("figcaption", undefined, ROLES[role]), box);
    panes.push(one);
    images.append(pane);
  }
  if (panes.length > 0) root.append(images);

  /** @param {Mode} next */
  function show(next) {
    mode = next;
    for (const tab of tabs) tab.ariaPressed = String(tab.dataset.mode === mode);
    for (const { role, pane } of panes) pane.hidden = pair && role !== "reference" && mode !== "side" && mode !== role;
  }
  root.show = show;
  root.ready = () => panes.every(({ state }) => state === "ready");
  show(mode);
  built = true;
  return root;
}
