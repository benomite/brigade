// @ts-check
import { created } from "../components/element/element.js";
import { button } from "../components/button/button.js";
import { screenChange } from "../components/screen-change/screen-change.js";
import { RETRY } from "../lexicon/lexicon.js";

/** @typedef {import("../../../../runtime/src/shared/to-look-at.ts").ToLookAt} ToLookAt */
/** @typedef {import("../../../../runtime/src/shared/to-look-at.ts").LookSent} LookSent */
/** @typedef {import("../../design-review/read-review.ts").DesignSeen | { refused: string }} Seen */

/** @param {number} count */
export const summaryOf = (count) => `${count} ${count === 1 ? "change" : "changes"} merged — look at ${count === 1 ? "it" : "them"} when you want; nothing waits for you`;
export const EXPLAIN = "Already merged. Dismiss means “seen, fine”; a remark files a new ticket.";
export const DISMISS = "Dismiss";
export const SEND_REMARK = "Send remark";
const NOT_SENT = "Nothing was sent. Your remark is still here.";
const UNCERTAIN = "GitHub did not confirm it. It may have been sent: sending it again does not file it twice.";

/** @type {Map<string, Promise<Seen>>} */
const screensKept = new Map();

/** @param {any} doc @param {string} address @param {string} text */
function link(doc, address, text) {
  const one = created(doc, "a", text, "a-regarder-lien");
  if (URL.parse(address)?.protocol === "https:") Object.assign(one, { href: address, target: "_blank", rel: "noopener noreferrer" });
  return one;
}

/** @param {any} doc @param {ToLookAt} card @param {Seen} seen @param {boolean} phone */
function screensOf(doc, card, seen, phone) {
  const gallery = created(doc, "div", undefined, "a-regarder-images");
  const screens = "refused" in seen || seen.kind !== "review" ? [] : seen.screens;
  for (const screen of screens) gallery.append(screenChange(doc, { screen, phone }));
  if (screens.length === 0) {
    if ("refused" in seen) gallery.append(created(doc, "p", `The screens were not read: ${seen.refused}`, "a-regarder-image-illisible"));
    else gallery.append(created(doc, "p", card.said, "a-regarder-explication"));
    for (const { label, url } of card.images) gallery.append(link(doc, url, label === "" ? "image" : label));
  }
  return gallery;
}

/**
 * @param {any} doc
 * @param {{ cartes: readonly ToLookAt[], projet: string, lire: (ticket: number) => Promise<Seen>, ecarter: (ticket: number) => Promise<LookSent>, remarquer: (ticket: number, remark: string) => Promise<LookSent>, brouillons: Map<string, string>, deplie?: boolean, deplier?: (opened: boolean) => void, telephone?: boolean }} options
 * `deplie` : the chef unfolded it (folded by default, and the next reading keeps it so); `deplier` : he opens or folds it.
 * `telephone` : a phone, or a narrow window: each screen shows one image at a time.
 * `projet` : the project's name, which keys the drafts and the screens kept; `brouillons` : the remarks typed and not yet sent.
 * @returns {HTMLElement | undefined}
 */
export function setTheLooks(doc, { cartes: cards, projet: project, lire: read, ecarter: dismiss, remarquer: remark, brouillons: drafts, deplie: unfolded = false, deplier: unfold, telephone: phone = false }) {
  if (cards.length === 0) return undefined;
  const section = created(doc, "details", undefined, "replie a-regarder");
  if (unfolded) section.open = true;
  section.addEventListener("toggle", () => unfold?.(section.open === true));
  section.append(created(doc, "summary", summaryOf(cards.length)), created(doc, "p", EXPLAIN, "a-regarder-explication"));
  const list = created(doc, "ol");
  for (const card of cards) {
    const key = `${project}#${card.ticket}`;
    const item = created(doc, "li", undefined, "carte-a-regarder");
    item.dataset.ticket = String(card.ticket);
    const head = created(doc, "p", undefined, "a-regarder-entete");
    head.append(link(doc, card.url, `#${card.ticket}`), " ", created(doc, "span", card.titre, "a-regarder-titre"), " — ", link(doc, card.prUrl, `PR #${card.pr}`), " merged");
    const screens = created(doc, "div");
    const kept = `${key}@${card.hash}`;
    const reading = screensKept.get(kept) ?? screensKept.set(kept, read(card.ticket).catch((error) => ({ refused: error instanceof Error ? error.message : String(error) }))).get(kept);
    void reading?.then((seen) => {
      if ("refused" in seen) screensKept.delete(kept);
      screens.replaceChildren(screensOf(doc, card, seen, phone));
    });
    const state = created(doc, "p", undefined, "a-regarder-etat");
    state.setAttribute("role", "status");
    const field = Object.assign(created(doc, "textarea", undefined, "a-regarder-remarque"), { value: drafts.get(key) ?? "", rows: 3, placeholder: "A remark files a new ticket" });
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
