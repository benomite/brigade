// @ts-check
// The design review screen (spec 8.5): the chef sees each changed screen before and after, then approves them or sends
// them back with a comment. Full screen over the app; on a phone, one image at a time. It decides nothing by itself:
// `send` posts the one answer, `retry` reads the request again, `close` leaves with nothing sent.
// Names, notes, reasons and the request's text are set as text, never as HTML. Built once, then only redrawn by
// attributes: an element that holds the keyboard is never replaced. This module does not touch `document`: it receives
// what creates an element, the view gives its own and the tests a fake.

import { button } from "../components/button/button.js";
import { lineError } from "../components/line-error/line-error.js";
import { CANCEL, READING, RETRY } from "../lexicon.js";

/** @typedef {{ createElement(tag: string): any }} Fabrique */
/** @typedef {Extract<import("../../design-review/read-review.ts").DesignSeen, { kind: "review" }>} Review */
/** @typedef {import("../../../../runtime/src/design/review-file.ts").DesignAnswer} DesignAnswer */
/** @typedef {import("../../design-review/answer-design.ts").DesignSent} DesignSent */

export const APPROVE = "Approve and merge";
export const SEND_BACK = "Send back";
export const ASK_FOR_A_CHANGE = "Ask for a change";
export const BACK_TO_THE_PROJECT = "Back to the project";
const BADGES = { changed: "Changed", new: "New screen", removed: "Removed" };
const ONLY = { new: "New screen: there is no earlier image.", removed: "Removed screen: there is no new image." };
const ROLES = { before: "Before", after: "After" };
const MODES = [["side", "Side by side"], ...Object.entries(ROLES)];
const IMAGE_FAILED = "This image could not be read.";
const MOST = 6;
const TYPING = ["INPUT", "TEXTAREA"];

/** @param {Review["screens"][number]} screen */
const kindOf = ({ before, after }) => (before === null ? "new" : after === null ? "removed" : "changed");

/** @param {number} n */
const screens = (n) => `${n} ${n === 1 ? "screen" : "screens"}`;

/**
 * @param {Fabrique} doc
 * @param {{ project: { name: string; accent: string }; seen: Review; phone: boolean; send: (answer: DesignAnswer) => Promise<DesignSent>; retry: () => void; close: () => void }} input
 * @returns {any} the screen; `update(seen)` shows a newer version of the same request and keeps the comment
 */
export function designReview(doc, { project, seen: first, phone, send, retry, close }) {
  let seen = first;
  let at = 0;
  let mode = phone ? "before" : "side";
  let zoom = { k: 1, x: 0, y: 0 };
  let sending = false;
  let asking = false;
  /** @type {{ kind: "changed" | "notSent" | "unknown", reason: string } | null} */
  let notice = null;
  /** @type {DesignAnswer | null} */
  let last = null;
  /** @type {DesignAnswer["decision"] | null} */
  let done = null;
  /** @type {{ index: number, role: string, pane: any, state: string }[]} */
  let panes = [];
  /** @type {any[]} */
  let rows = [];

  /** @param {string} tag @param {string} [cls] @param {string} [text] */
  const el = (tag, cls, text) => {
    const made = doc.createElement(tag);
    if (cls !== undefined) made.className = cls;
    if (text !== undefined) made.textContent = text;
    return made;
  };
  /** @param {string} text @param {() => void} action @param {"recommande" | "secondaire" | "discret"} [sorte] */
  const key = (text, action, sorte = "secondaire") => button(doc, text, action, { sorte, grand: phone });

  const root = el("section", "revue-du-design");
  root.role = "dialog";
  root.ariaLabel = "Design review";
  root.setAttribute("aria-modal", "true");
  root.tabIndex = -1;
  root.dataset.telephone = String(phone);
  if (project.accent !== "") root.style.setProperty("--accent", project.accent);

  const head = el("header", "revue-tete");
  const name = el("span", "revue-projet");
  name.append(el("span", "revue-pastille"), el("span", undefined, project.name));
  head.append(name, key("Close", () => close(), "discret"));
  const title = el("h1");
  const pr = el("span", "revue-pr");
  const askedHead = el("h2", undefined, "What was asked");
  const asked = el("p", "revue-demande");

  const list = el("nav", "revue-ecrans");
  list.ariaLabel = "Screens";
  const shell = el("div", "revue-vue");
  const screenName = el("h2");
  const badge = el("span", "revue-badge");
  const note = el("p", "revue-note");
  const why = el("p", "revue-pourquoi");
  const tabs = el("div", "revue-onglets");
  const tabKeys = MODES.filter(([id]) => !phone || id !== "side").map(([id, text]) => {
    const tab = key(String(text), () => ((mode = String(id)), draw()));
    tab.dataset.mode = String(id);
    return tab;
  });
  tabs.append(...tabKeys);
  const stage = el("div", "revue-scene");
  const tools = el("div", "revue-zoom");
  tools.append(key("Zoom in", () => zoomBy(1.5)), key("Zoom out", () => zoomBy(1 / 1.5)), key("Fit", () => ((zoom = { k: 1, x: 0, y: 0 }), draw())));
  const pager = el("div", "revue-pages");
  const count = el("span", "revue-compte");
  pager.append(key("Previous", () => go(at - 1)), count, key("Next", () => go(at + 1)));
  const line = el("div", "revue-ligne");
  line.append(screenName, badge);
  shell.append(line, note, why, tabs, stage, tools, pager);
  const body = el("div", "revue-corps");
  body.append(list, shell);

  const reasons = el("p", "revue-raisons");
  const field = el("textarea", "revue-champ");
  field.rows = phone ? 6 : 3;
  field.ariaLabel = "Your comment for the kitchen";
  field.placeholder = "What should change? Needed to send back.";
  const consent = el("p", "revue-accord");
  const status = el("div", "revue-etat");
  const sendBack = key(SEND_BACK, () => void submit("send-back"));
  const approve = key(APPROVE, () => void submit("approve"), "recommande");
  const ask = key(ASK_FOR_A_CHANGE, () => ((asking = true), draw(), field.focus()));
  const foot = el("footer", "revue-pied");
  const asker = el("div", "revue-demande-plein");
  const askerHead = el("h2", undefined, ASK_FOR_A_CHANGE);
  const askerKeys = el("div", "revue-gestes");
  askerKeys.append(sendBack, key(CANCEL, () => ((asking = false), draw()), "discret"));
  asker.append(askerHead, field, askerKeys);
  const keys = el("div", "revue-gestes");
  if (phone) {
    keys.append(ask, approve);
    foot.append(reasons, consent, status, keys);
  } else {
    keys.append(sendBack, approve);
    foot.append(reasons, field, consent, status, keys);
  }

  const result = el("section", "revue-resultat");
  result.role = "status";
  const resultTitle = el("h2");
  const resultText = el("p");
  result.append(resultTitle, resultText, key(BACK_TO_THE_PROJECT, () => close(), "recommande"));

  root.append(head, title, pr, askedHead, asked, body, foot, result);
  if (phone) root.append(asker);

  function fill() {
    title.textContent = seen.title;
    pr.textContent = `PR #${seen.request.pr}`;
    pr.title = seen.prUrl;
    asked.textContent = seen.asked;
    reasons.textContent = seen.reasons;
    consent.textContent = `${seen.screens.length === 1 ? "This approves the screen." : `This approves the ${seen.screens.length} screens.`} If one changes before the merge, you will see it again.`;
  }

  // One pane per image, all kept in the stage: the redraw only shows the ones of the screen and the view.
  function build() {
    panes = [];
    rows = seen.screens.map((screen, index) => {
      const row = el("button", "revue-ecran");
      row.type = "button";
      if (phone) row.dataset.taille = "grand";
      row.append(el("span", undefined, screen.name), el("span", "revue-badge", BADGES[kindOf(screen)]));
      row.addEventListener("click", () => go(index));
      for (const role of /** @type {const} */ (["before", "after"])) {
        const picture = screen[role];
        if (picture === null) continue;
        const pane = el("figure", "revue-volet");
        const box = el("div", "revue-image");
        const one = { index, role, pane, state: "loading" };
        /** @param {string} why */
        const fail = (why) => {
          one.state = "failed";
          box.replaceChildren(lineError(doc, IMAGE_FAILED, why), key(RETRY, () => retry()));
          draw();
        };
        box.append(el("span", "revue-attente", READING));
        if ("error" in picture) fail(picture.error);
        else {
          const img = el("img");
          img.alt = `${screen.name}, ${ROLES[role].toLowerCase()}`;
          img.draggable = false;
          img.addEventListener("load", () => {
            one.state = "ready";
            box.dataset.etat = "ready";
            draw();
          });
          img.addEventListener("error", () => fail("The image data is not a picture."));
          img.src = picture.data;
          box.append(img);
        }
        pane.append(el("figcaption", undefined, ROLES[role]), box);
        panes.push(one);
        stage.append(pane);
      }
      return row;
    });
    list.replaceChildren(...rows);
  }

  const ready = () => panes.every(({ state }) => state === "ready");
  const locked = () => sending || (notice !== null && notice.kind !== "changed");

  function draw() {
    const screen = seen.screens[at];
    if (screen === undefined) return;
    const kind = kindOf(screen);
    const pair = kind === "changed";
    screenName.textContent = screen.name;
    badge.textContent = BADGES[kind];
    note.textContent = screen.note;
    why.textContent = pair ? "" : ONLY[kind];
    why.hidden = pair;
    count.textContent = `${at + 1} of ${seen.screens.length}`;
    tools.hidden = list.hidden = phone;
    pager.hidden = !phone;
    rows.forEach((row, index) => (row.ariaCurrent = index === at ? "true" : "false"));
    for (const tab of tabKeys) {
      tab.hidden = !pair;
      tab.ariaPressed = String(tab.dataset.mode === mode);
    }
    for (const one of panes) {
      one.pane.hidden = one.index !== at || (pair && mode !== "side" && mode !== one.role);
      one.pane.dataset.etat = one.state;
    }
    stage.style.setProperty("--zoom", String(zoom.k));
    stage.style.setProperty("--pan-x", `${zoom.x}px`);
    stage.style.setProperty("--pan-y", `${zoom.y}px`);
    const noText = field.value.trim() === "";
    field.disabled = locked();
    sendBack.disabled = locked() || noText;
    approve.disabled = locked() || !ready();
    ask.disabled = locked();
    asker.hidden = !asking;
    body.hidden = foot.hidden = done !== null;
    result.hidden = done === null;
    root.dataset.envoi = String(sending);
  }

  /** @param {number} index */
  function go(index) {
    if (index < 0 || index >= seen.screens.length) return;
    at = index;
    zoom = { k: 1, x: 0, y: 0 };
    draw();
  }
  /** @param {number} factor */
  function zoomBy(factor) {
    const k = Math.min(MOST, Math.max(1, zoom.k * factor));
    zoom = k === 1 ? { k, x: 0, y: 0 } : { ...zoom, k };
    draw();
  }

  // What the chef sees after sending: the table of spec 8.5, one block each.
  function say() {
    status.replaceChildren();
    if (sending) status.append(el("p", undefined, "Sending your answer…"));
    if (notice === null) return;
    const lines = {
      changed: "The delivery changed while you were looking. Here is the new version.",
      notSent: "Nothing was sent. Your answer is still here.",
      unknown: "GitHub did not confirm your answer. It may have been sent.",
    };
    status.append(lineError(doc, lines[notice.kind], "", { classe: "revue-refus", alerte: true }));
    if (notice.kind === "changed") return;
    status.append(el("p", "revue-raison", notice.reason));
    const again = key(notice.kind === "unknown" ? "Check and try again" : RETRY, () => void submit(last), "recommande");
    status.append(again);
    if (notice.kind === "notSent") {
      status.append(key("Change my answer", () => ((notice = null), (asking = phone && last?.decision === "send-back"), say(), draw()), "discret"));
    }
    again.focus();
  }

  /** @param {"approve" | "send-back" | DesignAnswer | null} what */
  async function submit(what) {
    if (sending || what === null) return;
    const request = seen.request;
    const answer = typeof what === "object" ? what : { decision: what, pr: request.pr, images: request.images, change: request.change, text: field.value.trim() };
    last = answer;
    sending = true;
    notice = null;
    asking = false;
    say();
    draw();
    /** @type {DesignSent} */
    let sent;
    try {
      sent = await send(answer);
    } catch (error) {
      sent = { unknown: error instanceof Error ? error.message : String(error) };
    }
    sending = false;
    if ("sent" in sent) {
      done = answer.decision;
      resultTitle.textContent = answer.decision === "approve" ? `${screens(seen.screens.length)} approved` : "Sent back to the kitchen";
      resultText.textContent = answer.decision === "approve" ? `The kitchen merges ${seen.title} once its tests are green.` : "A cook gets your comment. The new screens will come back to you.";
    } else if ("changed" in sent) {
      notice = { kind: "changed", reason: "" };
      retry();
    } else notice = "notSent" in sent ? { kind: "notSent", reason: sent.notSent } : { kind: "unknown", reason: sent.unknown };
    say();
    draw();
    if (done !== null) result.querySelectorAll("button")[0]?.focus();
  }

  field.addEventListener("input", draw);
  // Keys: Esc leaves, Tab stays inside, the arrows change screen unless the chef is typing.
  root.addEventListener("keydown", (/** @type {any} */ event) => {
    if (event.key === "Escape") return close();
    if (event.key === "Tab") {
      const all = root.querySelectorAll("button, textarea").filter((/** @type {any} */ one) => {
        for (let up = one; up !== null && up !== root; up = up.parentElement) if (up.hidden || up.disabled) return false;
        return true;
      });
      const [first, final] = [all[0], all[all.length - 1]];
      const out = !all.includes(event.target);
      if (all.length === 0 || (!out && !(event.shiftKey ? event.target === first : event.target === final))) return;
      event.preventDefault();
      (event.shiftKey && !out ? final : first).focus();
    } else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      if (!TYPING.includes(event.target?.tagName)) go(at + (event.key === "ArrowRight" ? 1 : -1));
    }
  });
  // Zoom: the wheel, two fingers, buttons; one pointer moves the image. A pair shares one zoom and one position.
  /** @type {Map<number, { x: number, y: number }>} */
  const pointers = new Map();
  stage.addEventListener("pointerdown", (/** @type {any} */ event) => {
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    stage.setPointerCapture?.(event.pointerId);
  });
  stage.addEventListener("pointermove", (/** @type {any} */ event) => {
    const was = pointers.get(event.pointerId);
    if (was === undefined) return;
    const now = { x: event.clientX, y: event.clientY };
    pointers.set(event.pointerId, now);
    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    if (other !== undefined) zoomBy(Math.hypot(now.x - other.x, now.y - other.y) / (Math.hypot(was.x - other.x, was.y - other.y) || 1));
    else if (zoom.k > 1) ((zoom = { ...zoom, x: zoom.x + now.x - was.x, y: zoom.y + now.y - was.y }), draw());
  });
  for (const end of ["pointerup", "pointercancel"]) stage.addEventListener(end, (/** @type {any} */ event) => void pointers.delete(event.pointerId));
  stage.addEventListener("wheel", (/** @type {any} */ event) => {
    event.preventDefault();
    zoomBy(event.deltaY < 0 ? 1.2 : 1 / 1.2);
  });

  root.update = (/** @type {Review} */ next) => {
    seen = next;
    at = Math.min(at, seen.screens.length - 1);
    fill();
    build();
    draw();
  };
  fill();
  build();
  draw();
  return root;
}
