// @ts-check
// « To look at (N) » next to the TODO, outside the columns: what the pass merged on its proof, which the chef looks at afterwards
// (board/look-github.ts). A card blocks nothing and is counted nowhere: the ticket and the merged delivery as links, the screens before
// and after, `Dismiss` (one gesture) and a remark field that files a new ticket. Text is set as text, never as HTML. This module does
// not touch `document`: it receives what creates an element; the screens are read once per card and kept.
import { button } from "../components/button/button.js";
import { RETRY } from "../lexicon.js";

/** @typedef {import("../../../../runtime/src/shared/to-look-at.ts").ToLookAt} ToLookAt */
/** @typedef {import("../../../../runtime/src/shared/to-look-at.ts").LookSent} LookSent */
/** @typedef {import("../../design-review/read-review.ts").DesignSeen | { refused: string }} Seen */

/** @param {number} count */
export const summaryOf = (count) => `${count} screen ${count === 1 ? "change" : "changes"} merged — look at ${count === 1 ? "it" : "them"} when you want; nothing waits for you`;
export const EXPLAIN = "Already merged. Dismiss means “seen, fine”; a remark files a new ticket.";
export const DISMISS = "Dismiss";
export const SEND_REMARK = "Send remark";
const NOT_SENT = "Nothing was sent. Your remark is still here.";
const UNCERTAIN = "GitHub did not confirm it. It may have been sent: sending it again does not file it twice.";

/** @type {Map<string, Promise<Seen>>} */
const screensKept = new Map();

/** @param {any} doc @param {string} tag @param {Record<string, unknown>} props @param {string} [text] */
const made = (doc, tag, props, text) => Object.assign(doc.createElement(tag), props, text === undefined ? {} : { textContent: text });

/** @param {any} doc @param {string} address @param {string} text */
function link(doc, address, text) {
  const one = made(doc, "a", { className: "a-regarder-lien" }, text);
  if (URL.parse(address)?.protocol === "https:") Object.assign(one, { href: address, target: "_blank", rel: "noopener noreferrer" });
  return one;
}

/** @param {any} doc @param {ToLookAt} card @param {Seen} seen */
function screensOf(doc, card, seen) {
  const gallery = made(doc, "div", { className: "a-regarder-images" });
  const screens = "refused" in seen || seen.kind !== "review" ? [] : seen.screens;
  for (const screen of screens) {
    const box = made(doc, "figure", { className: "a-regarder-ecran" });
    box.append(made(doc, "figcaption", { className: "" }, screen.name));
    for (const [role, picture] of /** @type {const} */ ([["before", screen.before], ["after", screen.after]])) {
      if (picture === null) continue;
      if ("data" in picture) box.append(Object.assign(made(doc, "img", { className: "a-regarder-image" }), { src: picture.data, alt: `${screen.name}, ${role}` }));
      else box.append(made(doc, "p", { className: "a-regarder-image-illisible" }, picture.error));
    }
    gallery.append(box);
  }
  // The screens could not be read from the repository: the images the kitchen's comment shows are links, and the reason is said.
  if (screens.length === 0) {
    if ("refused" in seen) gallery.append(made(doc, "p", { className: "a-regarder-image-illisible" }, `The screens were not read: ${seen.refused}`));
    for (const { label, url } of card.images) gallery.append(link(doc, url, label === "" ? "image" : label));
  }
  return gallery;
}

/**
 * @param {any} doc
 * @param {{ cartes: readonly ToLookAt[], projet: string, lire: (ticket: number) => Promise<Seen>, ecarter: (ticket: number) => Promise<LookSent>, remarquer: (ticket: number, remark: string) => Promise<LookSent>, brouillons: Map<string, string>, deplie?: boolean, deplier?: (opened: boolean) => void }} options
 * `deplie` : the chef unfolded it (folded by default, and the next reading keeps it so); `deplier` : he opens or folds it.
 * `projet` : the project's name, which keys the drafts and the screens kept; `brouillons` : the remarks typed and not yet sent.
 * @returns {HTMLElement | undefined}
 */
export function setTheLooks(doc, { cartes: cards, projet: project, lire: read, ecarter: dismiss, remarquer: remark, brouillons: drafts, deplie: unfolded = false, deplier: unfold }) {
  if (cards.length === 0) return undefined;
  const section = made(doc, "details", { className: "replie a-regarder" });
  if (unfolded) section.open = true;
  section.addEventListener("toggle", () => unfold?.(section.open === true));
  section.append(made(doc, "summary", { className: "" }, summaryOf(cards.length)), made(doc, "p", { className: "a-regarder-explication" }, EXPLAIN));
  const list = made(doc, "ol", { className: "" });
  for (const card of cards) {
    const key = `${project}#${card.ticket}`;
    const item = made(doc, "li", { className: "carte-a-regarder" });
    item.dataset.ticket = String(card.ticket);
    const head = made(doc, "p", { className: "a-regarder-entete" });
    head.append(link(doc, card.url, `#${card.ticket}`), " ", made(doc, "span", { className: "a-regarder-titre" }, card.titre), " — ", link(doc, card.prUrl, `PR #${card.pr}`), " merged");
    const screens = made(doc, "div", { className: "" });
    const kept = `${key}@${card.hash}`;
    const reading = screensKept.get(kept) ?? screensKept.set(kept, read(card.ticket).catch((error) => ({ refused: error instanceof Error ? error.message : String(error) }))).get(kept);
    void reading?.then((seen) => {
      if ("refused" in seen) screensKept.delete(kept);
      screens.replaceChildren(screensOf(doc, card, seen));
    });
    const state = made(doc, "p", { className: "a-regarder-etat" });
    state.setAttribute("role", "status");
    const field = Object.assign(made(doc, "textarea", { className: "a-regarder-remarque" }), { value: drafts.get(key) ?? "", rows: 3, placeholder: "A remark files a new ticket" });
    field.setAttribute("aria-label", `Remark on #${card.ticket}`);
    field.addEventListener("input", () => void drafts.set(key, field.value));
    const sendRemark = button(doc, SEND_REMARK, undefined);
    const dismissIt = button(doc, DISMISS, undefined, { sorte: "discret" });
    const buttons = [sendRemark, dismissIt];
    /** @param {Promise<LookSent>} gesture @param {boolean} withRemark */
    const play = async (gesture, withRemark) => {
      buttons.forEach((one) => (one.disabled = true));
      state.textContent = "Sending…";
      /** @type {LookSent} */
      const sent = await gesture.catch((error) => ({ unknown: error instanceof Error ? error.message : String(error) }));
      buttons.forEach((one) => (one.disabled = false));
      if ("sent" in sent) {
        drafts.delete(key);
        item.remove();
        return;
      }
      const notSent = "notSent" in sent;
      state.textContent = `${notSent ? NOT_SENT : UNCERTAIN} ${notSent ? sent.notSent : sent.unknown}`;
      if (withRemark) sendRemark.textContent = RETRY;
      else dismissIt.textContent = RETRY;
    };
    sendRemark.addEventListener("click", () => {
      if (field.value.trim() === "") return void (state.textContent = "Write a remark first, or Dismiss.");
      void play(remark(card.ticket, field.value), true);
    });
    dismissIt.addEventListener("click", () => void play(dismiss(card.ticket), false));
    item.append(head, screens, field, sendRemark, dismissIt, state);
    list.append(item);
  }
  section.append(list);
  return section;
}
