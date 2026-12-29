// @ts-check
// The design review screen: the chef sees each changed screen before and after, then approves them or sends
// them back with a comment. The same view shows sketches: the chef chooses one, or asks for others. Full screen
// over the app; on a phone, one image at a time. It decides nothing by itself:
// `send` posts the one answer, `retry` reads the request again, `close` leaves with nothing sent.
// Names, notes, reasons and the request's text are set as text, never as HTML. Built once, then only redrawn by
// attributes: an element that holds the keyboard is never replaced. This module does not touch `document`: it receives
// what creates an element, the view gives its own and the tests a fake.

import { button } from "../components/button/button.js";
import { lineError } from "../components/line-error/line-error.js";
import { BADGES, IMAGE_FAILED, kindOfChange, screenChange } from "../components/screen-change/screen-change.js";
import { CANCEL, READING, RETRY } from "../lexicon.js";

/** @typedef {{ createElement(tag: string): any }} Fabrique */
/** @typedef {Extract<import("../../design-review/read-review.ts").DesignSeen, { kind: "review" }>} Review */
/** @typedef {import("../../../../runtime/src/shared/design/review-file.ts").DesignAnswer} DesignAnswer */
/** @typedef {Extract<import("../../design-review/read-review.ts").DesignSeen, { kind: "sketches" }>} Sketches */
/** @typedef {import("../../design-review/answer-design.ts").DesignSent} DesignSent */

export const APPROVE = "Approve and merge";
export const SEND_BACK = "Send back";
export const ASK_FOR_A_CHANGE = "Ask for a change";
export const BACK_TO_THE_PROJECT = "Back to the project";
export const ASK_FOR_OTHERS = "Ask for other sketches";
export const CHOOSE_A_SKETCH = "Choose a sketch";
const HOW_TO_CHOOSE = "Click a sketch to choose it.";
const HOW_TO_CHOOSE_PHONE = "Tap the sketch to choose it.";
const SKETCHES_ARE = "These are sketches. Nothing is coded until you choose.";
const RECOMMENDED = "Recommended";
const MOST = 6;
const LINES = {
  changed: "The delivery changed while you were looking. Here is the new version.",
  notSent: "Nothing was sent. Your answer is still here.",
  unknown: "GitHub did not confirm your answer. It may have been sent.",
};
const TYPING = ["INPUT", "TEXTAREA"];

/** @param {number} n */
const screens = (n) => `${n} ${n === 1 ? "screen" : "screens"}`;

/**
 * @param {Fabrique} doc
 * @param {{ project: { name: string; accent: string; repository?: string }; seen: Review | Sketches; phone: boolean; send: (answer: DesignAnswer) => Promise<DesignSent>; retry: () => void; openPr: () => void; close: () => void }} input
 * @returns {any} the screen; `update(seen)` shows a newer version of the same request and keeps the comment; `failed(reason)` shows a failed new reading beside what is on screen
 */
export function designReview(doc, { project, seen: first, phone, send, retry, openPr, close }) {
  let seen = first;
  const sketch = first.kind === "sketches";
  /** @type {"A" | "B" | "C" | null} */
  let picked = null;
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
  /** @type {{ index: number, pane: any, state: string, letter: string, pick?: any }[]} */
  let panes = [];
  // One screen change each (components/screen-change/), all kept in the stage: the redraw only shows the current one.
  /** @type {any[]} */
  let changes = [];
  /** @type {any[]} */
  let rows = [];
  /** @type {any[]} */
  let extras = [];

  /** @param {string} tag @param {string} [cls] @param {string} [text] */
  const el = (tag, cls, text) => {
    const made = doc.createElement(tag);
    if (cls !== undefined) made.className = cls;
    if (text !== undefined) made.textContent = text;
    return made;
  };
  /** @param {string} text @param {() => void} action @param {"recommande" | "secondaire" | "discret"} [sorte] */
  const key = (text, action, sorte = "secondaire") => button(doc, text, action, { sorte, grand: phone });
  // The address is built here from the repository and the PR number, never from text of the review.
/** @param {number} number */
const prAddress = (number) => (/^[\w.-]+\/[\w.-]+$/.test(project.repository ?? "") && Number.isSafeInteger(number) && number > 0 ? `https://github.com/${project.repository}/pull/${number}` : "");
const pages = () => (seen.kind === "review" ? seen.screens : seen.sketches);

  const root = el("section", "revue-du-design");
  root.role = "dialog";
  root.ariaLabel = "Design review";
  root.setAttribute("aria-modal", "true");
  root.tabIndex = -1;
  root.dataset.telephone = String(phone);
  root.dataset.esquisses = String(sketch);
  if (project.accent !== "") root.style.setProperty("--accent", project.accent);

  const head = el("header", "revue-tete");
  const name = el("span", "revue-projet");
  name.append(el("span", "revue-pastille"), el("span", undefined, project.name));
  head.append(name, key("Close", () => close(), "discret"));
  const title = el("h1");
  const pr = el("span", "revue-pr");
  const prLink = el("a", "revue-pr-lien");
  prLink.target = "_blank";
  prLink.rel = "noopener noreferrer";
  prLink.hidden = true;
  // The click stays in the app: the bridge opens the PR in the browser.
  prLink.addEventListener("click", (/** @type {any} */ event) => {
    event.preventDefault();
    openPr();
  });
  pr.append(prLink);
  const readError = el("div", "revue-lecture");
  const askedHead = el("h2", undefined, "What was asked");
  const asked = el("p", "revue-demande");
  askedHead.hidden = asked.hidden = sketch;

  const list = el("nav", "revue-ecrans");
  list.ariaLabel = "Screens";
  const shell = el("div", "revue-vue");
  const stage = el("div", "revue-scene");
  stage.tabIndex = 0;
  stage.role = "group";
  stage.ariaLabel = "Image. Plus and minus zoom, 0 fits, the arrows move a zoomed image, Escape fits it.";
  const tools = el("div", "revue-zoom");
  tools.append(key("Zoom in", () => zoomBy(1.5)), key("Zoom out", () => zoomBy(1 / 1.5)), key("Fit", () => ((zoom = { k: 1, x: 0, y: 0 }), draw())));
  const pager = el("div", "revue-pages");
  const count = el("span", "revue-compte");
  pager.append(key("Previous", () => go(at - 1)), count, key("Next", () => go(at + 1)));
  // What a screen shows besides its images: an audio sample with its player, a build to try.
  const proofs = el("div", "revue-preuves");
  shell.append(stage, proofs, tools, pager);
  const body = el("div", "revue-corps");
  body.append(list, shell);

  const reasons = el("p", "revue-raisons");
  const field = el("textarea", "revue-champ");
  field.rows = phone ? 6 : 3;
  field.ariaLabel = "Your comment for the kitchen";
  field.placeholder = sketch ? "A comment for the kitchen. Needed to ask for other sketches." : "What should change? Needed to send back.";
  const consent = el("p", "revue-accord");
  const status = el("div", "revue-etat");
  const howTo = el("p", "revue-comment-choisir", phone ? HOW_TO_CHOOSE_PHONE : HOW_TO_CHOOSE);
  const sendBack = sketch ? key(ASK_FOR_OTHERS, () => void submit("others")) : key(SEND_BACK, () => void submit("send-back"));
  const approve = sketch ? key(CHOOSE_A_SKETCH, () => void submit("choose"), "recommande") : key(APPROVE, () => void submit("approve"), "recommande");
  const ask = key(sketch ? "Add a comment" : ASK_FOR_A_CHANGE, () => ((asking = true), draw(), field.focus()));
  const foot = el("footer", "revue-pied");
  const asker = el("div", "revue-demande-plein");
  const askerHead = el("h2", undefined, sketch ? "Your comment" : ASK_FOR_A_CHANGE);
  const askerKeys = el("div", "revue-gestes");
  askerKeys.append(sendBack, key(sketch ? "Done" : CANCEL, () => ((asking = false), draw()), "discret"));
  asker.append(askerHead, field, askerKeys);
  const keys = el("div", "revue-gestes");
  keys.append(...(phone ? [ask, approve] : [sendBack, approve]));
  foot.append(reasons, ...(phone ? [] : [field]), consent, status, howTo, keys);

  const result = el("section", "revue-resultat");
  result.role = "status";
  const resultTitle = el("h2");
  const resultText = el("p");
  result.append(resultTitle, resultText, key(BACK_TO_THE_PROJECT, () => close(), "recommande"));

  const schema = el("section", "revue-schema");
  schema.ariaLabel = "What the delivery changes";

  root.append(head, title, pr, readError, askedHead, asked, schema, body, foot, result);
  if (phone) root.append(asker);

  function fill() {
    if (seen.kind === "sketches") {
      title.textContent = seen.question;
      pr.textContent = SKETCHES_ARE;
      reasons.hidden = consent.hidden = true;
      return;
    }
    title.textContent = seen.title;
    const address = prAddress(seen.request.pr);
    prLink.textContent = `PR #${seen.request.pr}`;
    prLink.hidden = address === "";
    if (address !== "") prLink.href = address;
    pr.replaceChildren(prLink);
    asked.textContent = seen.asked;
    reasons.textContent = seen.reasons;
    drawDiagram(seen.diagram);
    const n = seen.screens.length;
    consent.textContent = `This approves ${n === 0 ? "the change" : n === 1 ? "the screen" : `the ${n} screens`}. If it changes before the merge, you will see it again.`;
  }

  // The diagram is drawn as nested lists of text, with no image and no address: nothing is fetched to draw it.
  /** @param {Review["diagram"]} diagram */
  function drawDiagram(diagram) {
    schema.replaceChildren();
    if (diagram == null || "invalid" in diagram) {
      schema.append(el("p", "revue-schema-repli", `No diagram: the change is told in the text above. ${diagram == null ? "The pass did not give one." : `The diagram was refused: ${diagram.invalid}`}`));
      return;
    }
    for (const side of /** @type {const} */ (["before", "after"])) {
      const column = el("div", "revue-schema-cote");
      column.append(el("h2", undefined, side === "before" ? "Before the change" : "After the change"));
      const parts = el("ul");
      for (const part of diagram[side].parts) {
        const item = el("li", `revue-schema-partie${part.change === undefined ? "" : ` revue-schema-${part.change}`}`);
        item.append(el("strong", undefined, part.name), el("span", "revue-schema-marque", part.change ?? ""));
        if (part.files.length > 0) item.append(el("small", undefined, part.files.join(", ")));
        parts.append(item);
      }
      column.append(parts);
      const names = new Map(diagram[side].parts.map((part) => [part.id, part.name]));
      if (diagram[side].links.length > 0) column.append(el("p", "revue-schema-liens", diagram[side].links.map((link) => `${names.get(link.from)} → ${names.get(link.to)}`).join("\n")));
      schema.append(column);
    }
    const question = el("div", "revue-schema-question");
    question.append(el("h2", undefined, diagram.question.text), el("p", undefined, diagram.question.answers.join(" / ")));
    schema.append(question);
  }

  // One pane per sketch, all kept in the stage: on a phone the redraw only shows the current one.
  /** @param {number} index @param {import("../../design-review/read-review.ts").Picture} picture @param {string} alt @param {any} caption @param {string} letter */
  function addPane(index, picture, alt, caption, letter) {
    // A sketch lies on the stage as a screen change's image does (components/screen-change/), with its caption.
    const pane = el("figure", "revue-volet changement-volet");
    const box = el("div", "changement-image");
    const one = { index, pane, state: "loading", letter, pick: undefined };
    /** @param {string} why */
    const fail = (why) => {
      one.state = "failed";
      if (picked === letter) picked = null;
      box.replaceChildren(lineError(doc, IMAGE_FAILED, why), key(RETRY, () => retry()));
      draw();
    };
    box.append(el("span", "changement-attente", READING));
    if ("error" in picture) fail(picture.error);
    else {
      const img = el("img");
      img.alt = alt;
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
    // A click on the image chooses its sketch, unless the press became a drag or a pinch (see `dragged`).
    box.addEventListener("click", () => {
      if (dragged || one.state === "failed" || locked()) return;
      picked = /** @type {"A" | "B" | "C"} */ (letter);
      draw();
    });
    pane.append(caption, box);
    panes.push(one);
    stage.append(pane);
    return one;
  }

  /** @param {Review["screens"][number]} screen */
  function addExtras(screen) {
    const box = el("div", "revue-preuve");
    const { sample = null, build: address = null } = screen;
    if (sample !== null) {
      if ("error" in sample) box.append(lineError(doc, "This audio sample could not be read.", sample.error));
      else {
        const player = el("audio");
        player.controls = true;
        player.ariaLabel = `${screen.name}, audio sample`;
        player.src = sample.data;
        box.append(player);
      }
    }
    if (address !== null) {
      const link = el("a", undefined, address);
      link.href = address;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      box.append(link);
    }
    return box;
  }

  function build() {
    panes = [];
    changes = [];
    stage.replaceChildren();
    if (seen.kind === "sketches") {
      rows = [];
      seen.sketches.forEach(({ letter, name, reason, recommended, image }, index) => {
        const caption = el("figcaption");
        const pick = key(`${letter}. ${name}`, () => ((picked = letter), draw()));
        caption.append(pick, el("p", undefined, reason), ...(recommended ? [el("span", "revue-badge", RECOMMENDED)] : []));
        addPane(index, image, `${letter}, ${name}`, caption, letter).pick = pick;
      });
    } else {
      extras = seen.screens.map(addExtras);
      rows = seen.screens.map((screen, index) => {
        const row = el("button", "revue-ecran");
        row.type = "button";
        if (phone) row.dataset.taille = "grand";
        row.append(el("span", undefined, screen.name), el("span", "revue-badge", BADGES[kindOfChange(screen)]));
        row.addEventListener("click", () => go(index));
        // The tab a screen change gives is the review's own: before, after or both stay chosen from one screen to the next.
        changes.push(screenChange(doc, { screen, phone, retry, changed: (next) => ((mode = next), draw()) }));
        return row;
      });
    }
    stage.append(...changes);
    list.replaceChildren(...rows);
    proofs.replaceChildren(...extras);
  }

  const ready = () => panes.every(({ state }) => state === "ready") && changes.every((one) => one.ready());
  const locked = () => sending || (notice !== null && notice.kind !== "changed");

  function draw() {
    // A review whose proof is the change alone has no screen: only its text and its answer.
    const bare = seen.kind === "review" && seen.screens.length === 0;
    if (pages()[at] === undefined && !bare) return;
    count.textContent = `${at + 1} of ${pages().length}`;
    tools.hidden = phone;
    list.hidden = phone || sketch || bare;
    pager.hidden = !phone;
    shell.hidden = bare;
    extras.forEach((one, index) => (one.hidden = index !== at));
    rows.forEach((row, index) => (row.ariaCurrent = index === at ? "true" : "false"));
    changes.forEach((one, index) => {
      one.hidden = index !== at;
      one.show(mode);
    });
    for (const one of panes) {
      one.pane.hidden = phone && one.index !== at;
      if (one.pick !== undefined) {
        one.pick.ariaPressed = String(one.letter === picked);
        one.pick.disabled = locked() || one.state === "failed";
      }
      one.pane.dataset.etat = one.state;
    }
    for (const [name, value] of [["zoom", String(zoom.k)], ["pan-x", `${zoom.x}px`], ["pan-y", `${zoom.y}px`]]) stage.style.setProperty(`--${name}`, String(value));
    const noText = field.value.trim() === "";
    field.disabled = locked();
    sendBack.disabled = locked() || noText;
    approve.disabled = locked() || !(sketch ? panes.some(({ letter, state }) => letter === picked && state === "ready") : ready());
    if (sketch) approve.textContent = picked === null ? CHOOSE_A_SKETCH : `Choose ${picked}`;
    howTo.hidden = !sketch || picked !== null;
    ask.disabled = locked();
    asker.hidden = !asking;
    body.hidden = foot.hidden = done !== null;
    result.hidden = done === null;
    root.dataset.envoi = String(sending);
    // A control that took the keyboard and is now hidden or off must not leave it on nothing: the dialog takes it back.
    const on = root.getRootNode?.()?.activeElement;
    if (on !== null && on !== undefined && on !== root && root.contains(on) && !usable(on)) root.focus();
  }

  /** @param {number} index */
  function go(index) {
    if (index < 0 || index >= pages().length) return;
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
    status.append(lineError(doc, LINES[notice.kind], "", { classe: "revue-refus", alerte: true }));
    if (notice.kind === "changed") return;
    status.append(el("p", "revue-raison", notice.reason));
    const again = key(notice.kind === "unknown" ? "Check and try again" : RETRY, () => void submit(last), "recommande");
    status.append(again);
    if (notice.kind === "notSent") {
      status.append(key("Change my answer", () => ((notice = null), (asking = phone && (last?.decision === "send-back" || last?.decision === "others")), say(), draw()), "discret"));
    }
    again.focus();
  }

  /** @param {"approve" | "send-back" | "choose" | "others" | DesignAnswer | null} what */
  async function submit(what) {
    const text = field.value.trim();
    if (sending || what === null || (what === "choose" && picked === null) || (what === "others" && text === "")) return;
    const { images } = seen.request;
    /** @type {DesignAnswer} */
    const answer =
      typeof what === "object" ? what
      : seen.kind === "sketches" ? (what === "others" ? { decision: "others", images, text } : { decision: "choose", choice: /** @type {"A" | "B" | "C"} */ (picked), images, text })
      : { decision: /** @type {"approve" | "send-back"} */ (what), pr: seen.request.pr, images, change: seen.request.change, text };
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
      [resultTitle.textContent, resultText.textContent] =
        answer.decision === "choose" ? [`You chose ${answer.choice}`, "The kitchen builds it. You will see the finished screens before they are merged."]
        : answer.decision === "others" ? ["New sketches requested", "A cook gets your comment and draws new sketches. Nothing is coded."]
        : answer.decision === "approve" ? [pages().length === 0 ? "Change approved" : `${screens(pages().length)} approved`, `The kitchen merges ${seen.kind === "review" ? seen.title : ""} once its tests are green.`]
        : ["Sent back to the kitchen", "A cook gets your comment. The new screens will come back to you."];
    } else if ("changed" in sent) {
      notice = { kind: "changed", reason: "" };
      retry();
    } else notice = "notSent" in sent ? { kind: "notSent", reason: sent.notSent } : { kind: "unknown", reason: sent.unknown };
    say();
    draw();
    if (done !== null) result.querySelectorAll("button")[0]?.focus();
  }

  /** @param {any} one */
  const usable = (one) => {
    for (let up = one; up !== null && up !== root; up = up.parentElement) if (up.hidden || up.disabled) return false;
    return true;
  };

  field.addEventListener("input", draw);
  // Keys: Esc leaves, Tab stays inside, the arrows change screen unless the chef is typing.
  root.addEventListener("keydown", (/** @type {any} */ event) => {
    if (event.key === "Escape") return close();
    if (event.key === "Tab") {
      // The phone's comment page covers the screen: the keyboard stays on it.
      const all = [...(phone && asking ? asker : root).querySelectorAll("button, textarea, [tabindex='0']")].filter(usable);
      const [first, final] = [all[0], all[all.length - 1]];
      const out = !all.includes(event.target);
      if (all.length === 0 || (!out && !(event.shiftKey ? event.target === first : event.target === final))) return;
      event.preventDefault();
      (event.shiftKey && !out ? final : first).focus();
    } else if ((event.key === "ArrowRight" || event.key === "ArrowLeft") && !TYPING.includes(event.target?.tagName)) go(at + (event.key === "ArrowRight" ? 1 : -1));
  });
  // Zoom: the wheel, two fingers, buttons; one pointer moves the image. A pair shares one zoom and one position.
  /** @type {Map<number, { x: number, y: number }>} */
  const pointers = new Map();
  // The pointer is captured only once the press moves: capturing at once sends the click to the stage and a sketch's
  // button or image never gets it. A press that moved is a drag, and its click must not choose a sketch.
  const SLOP = 4;
  let dragged = false;
  /** @type {Map<number, { x: number, y: number }>} */
  const starts = new Map();
  stage.addEventListener("pointerdown", (/** @type {any} */ event) => {
    if (pointers.size === 0) dragged = false;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    starts.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size > 1) dragged = true;
  });
  stage.addEventListener("pointermove", (/** @type {any} */ event) => {
    const was = pointers.get(event.pointerId);
    if (was === undefined) return;
    const now = { x: event.clientX, y: event.clientY };
    pointers.set(event.pointerId, now);
    const start = starts.get(event.pointerId) ?? was;
    if (!dragged && Math.hypot(now.x - start.x, now.y - start.y) > SLOP) dragged = true;
    if (dragged) stage.setPointerCapture?.(event.pointerId);
    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    if (other !== undefined) zoomBy(Math.hypot(now.x - other.x, now.y - other.y) / (Math.hypot(was.x - other.x, was.y - other.y) || 1));
    else if (zoom.k > 1) ((zoom = { ...zoom, x: zoom.x + now.x - was.x, y: zoom.y + now.y - was.y }), draw());
  });
  for (const end of ["pointerup", "pointercancel"])
    stage.addEventListener(end, (/** @type {any} */ event) => {
      pointers.delete(event.pointerId);
      starts.delete(event.pointerId);
    });
  // The same by keyboard: + and - zoom, 0 fits, the arrows move a zoomed image (at 1 they change screen, as everywhere).
  stage.addEventListener("keydown", (/** @type {any} */ event) => {
    /** @type {Record<string, [number, number]>} */
    const steps = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] };
    const step = Object.hasOwn(steps, event.key) ? steps[event.key] : undefined;
    if (event.key === "+" || event.key === "=") zoomBy(1.5);
    else if (event.key === "-") zoomBy(1 / 1.5);
    else if (event.key === "0" || (event.key === "Escape" && zoom.k > 1)) ((zoom = { k: 1, x: 0, y: 0 }), draw());
    else if (step !== undefined && zoom.k > 1) ((zoom = { ...zoom, x: zoom.x + step[0], y: zoom.y + step[1] }), draw());
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
  stage.addEventListener("wheel", (/** @type {any} */ event) => {
    event.preventDefault();
    zoomBy(event.deltaY < 0 ? 1.2 : 1 / 1.2);
  });

  root.update = (/** @type {Review | Sketches} */ next) => {
    seen = next;
    readError.replaceChildren();
    picked = null;
    at = Math.max(0, Math.min(at, pages().length - 1));
    fill();
    build();
    draw();
  };
  root.failed = (/** @type {string} */ reason) => {
    readError.replaceChildren(lineError(doc, `The request could not be read again: ${reason}. What you see is the last version.`, "", { classe: "revue-refus", alerte: true }));
  };
  fill();
  build();
  draw();
  return root;
}
