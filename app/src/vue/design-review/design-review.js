// @ts-check

import { button } from "../components/button/button.js";
import { lineError } from "../components/line-error/line-error.js";
import { BADGES, IMAGE_FAILED, kindOfChange, screenChange } from "../components/screen-change/screen-change.js";
import { CANCEL, READING, RETRY } from "../lexicon/lexicon.js";

/** @typedef {{ createElement(tag: string): any }} Fabrique */
/** @typedef {Extract<import("../../design-review/read-review.ts").DesignSeen, { kind: "review" }>} Review */
/** @typedef {import("../../../../runtime/src/shared/design/review-file.ts").DesignAnswer} DesignAnswer */
/** @typedef {Extract<import("../../design-review/read-review.ts").DesignSeen, { kind: "sketches" }>} Sketches */
/** @typedef {import("../../design-review/answer-design.ts").DesignSent} DesignSent */

const APPROVE = "Approve and merge";
const REFUSE = "Refuse";
const WHY_REFUSED = "Why? In your own words: they are written on the ticket, for the kitchen and the second.";
const OUTCOMES = "Rework it: a cook gets your words and delivers again. Drop it: the pull request is closed unmerged, and its ticket closed with your words.";
const BACK_TO_THE_PROJECT = "Back to the project";
const ASK_FOR_OTHERS = "Ask for other sketches";
const CHOOSE_A_SKETCH = "Choose a sketch";
const HOW_TO_CHOOSE = "Click a sketch to choose it.";
const HOW_TO_CHOOSE_PHONE = "Tap the sketch to choose it.";
const SKETCHES_ARE = "These are sketches. Nothing is coded until you choose.";
const RECOMMENDED = "Recommended";
const FULL_REVIEW = "Full review";
const BACK_TO_THE_DIAGRAM = "Back to the diagram";
/** @param {"before" | "after" | "both"} which */
const nameOfSide = (which) => which.charAt(0).toUpperCase() + which.slice(1);
const MARKS = { added: "+ new", removed: "removed", changed: "changed" };
const LEGEND = "Thick outline: changed. + new: added by the delivery. Dashed and struck through: removed.";
const WHY_ANSWERS = "An answer sends the delivery back with that answer, then your comment, as your words. To approve it, use Approve and merge.";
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
 * @returns {any}
 */
export function designReview(doc, { project, seen: first, phone, send, retry, openPr, close }) {
  let seen = first;
  const sketch = first.kind === "sketches";
  /** @type {"A" | "B" | "C" | null} */
  let picked = null;
  let at = 0;
  let mode = phone ? "before" : "side";
  /** @type {"before" | "after" | "both"} */
  let shownSide = "after";
  let full = false;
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
  /** @type {any[]} */
  let changes = [];
  /** @type {any[]} */
  let rows = [];
  /** @type {any[]} */
  let extras = [];

  /**
   * @param {string} tag
   * @param {string} [cls]
   * @param {string} [text]
   */
  const el = (tag, cls, text) => {
    const made = doc.createElement(tag);
    if (cls !== undefined) made.className = cls;
    if (text !== undefined) made.textContent = text;
    return made;
  };
  /**
   * @param {string} text
   * @param {() => void} action
   * @param {"recommande" | "secondaire" | "discret"} [sorte]
   */
  const key = (text, action, sorte = "secondaire") => button(doc, text, action, { sorte, grand: phone });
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
  prLink.addEventListener("click", (/** @type {any} */ event) => {
    event.preventDefault();
    openPr();
  });
  pr.append(prLink);
  const readError = el("div", "revue-lecture");
  const askedHead = el("h2", undefined, "What was asked");
  const asked = el("p", "revue-demande");
  askedHead.hidden = asked.hidden = sketch;
  const fullText = el("div", "revue-texte-complet");
  const filesHead = el("h2", undefined, "Files of each box");
  const filesOfParts = el("p", "revue-raisons");
  filesHead.hidden = filesOfParts.hidden = true;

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
  const proofs = el("div", "revue-preuves");
  shell.append(stage, proofs, tools, pager);
  const body = el("div", "revue-corps");
  body.append(list, shell);

  const reasons = el("p", "revue-raisons");
  const field = el("textarea", "revue-champ");
  field.rows = phone ? 6 : 3;
  field.ariaLabel = sketch ? "Your comment for the kitchen" : "Your reason";
  field.placeholder = sketch ? "A comment for the kitchen. Needed to ask for other sketches." : WHY_REFUSED;
  const consent = el("p", "revue-accord");
  const status = el("div", "revue-etat");
  const howTo = el("p", "revue-comment-choisir", phone ? HOW_TO_CHOOSE_PHONE : HOW_TO_CHOOSE);
  const sendBack = sketch ? key(ASK_FOR_OTHERS, () => void submit("others")) : key("Rework it", () => void submit("send-back"));
  const drop = key("Drop it", () => void submit("drop"));
  const approve = sketch ? key(CHOOSE_A_SKETCH, () => void submit("choose"), "recommande") : key(APPROVE, () => void submit("approve"), "recommande");
  const ask = key(sketch ? "Add a comment" : REFUSE, () => ((asking = true), draw(), field.focus()));
  const foot = el("footer", "revue-pied");
  const asker = el("div", "revue-demande-plein");
  const askerHead = el("h2", undefined, sketch ? "Your comment" : REFUSE);
  const askerKeys = el("div", "revue-gestes");
  askerKeys.append(...(sketch ? [sendBack] : [sendBack, drop]), key(sketch ? "Done" : CANCEL, () => ((asking = false), draw()), "discret"));
  asker.append(askerHead, field, ...(sketch ? [] : [el("p", "revue-pourquoi", OUTCOMES)]), askerKeys);
  const inPanel = phone || !sketch;
  const keys = el("div", "revue-gestes");
  keys.append(...(inPanel ? [ask, approve] : [sendBack, approve]));
  /** @type {any[]} */
  let answerKeys = [];
  foot.append(...(inPanel ? [] : [field]), consent, status, howTo, keys, ...(phone || sketch ? [] : [asker]));

  const result = el("section", "revue-resultat");
  result.role = "status";
  const resultTitle = el("h2");
  const resultText = el("p");
  result.append(resultTitle, resultText, key(BACK_TO_THE_PROJECT, () => close(), "recommande"));

  const schema = el("section", "revue-schema");
  schema.ariaLabel = "What the delivery changes";
  const fullKey = key(FULL_REVIEW, () => ((full = !full), draw()), "discret");
  const fullRule = el("div", "revue-texte-lien");
  fullRule.append(fullKey);
  fullText.append(askedHead, asked, reasons, filesHead, filesOfParts, body);

  const diagrammed = () => seen.kind === "review" && seen.diagram != null && !("invalid" in seen.diagram);

  root.append(head, title, pr, readError, schema, fullRule, fullText, foot, result);
  if (phone) root.append(asker);

  function fill() {
    if (seen.kind === "sketches") {
      title.textContent = seen.question;
      pr.textContent = SKETCHES_ARE;
      reasons.hidden = true;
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

  /**
   * @param {import("../../../../runtime/src/shared/design/diagram.ts").Side} side
   * @param {"before" | "after"} which
   */
  function drawSide(side, which) {
    const row = el("div", "revue-schema-rangee");
    row.dataset.cote = which;
    side.parts.forEach((part, index) => {
      const next = side.parts[index + 1];
      const box = el("div", `revue-boite${part.change === undefined ? "" : ` revue-boite-${part.change}`}`);
      box.append(el("strong", undefined, part.name));
      if (part.change !== undefined) box.append(el("span", "revue-boite-marque", MARKS[part.change]));
      row.append(box);
      if (next === undefined) return;
      const forward = side.links.some((link) => link.from === part.id && link.to === next.id);
      const backward = side.links.some((link) => link.from === next.id && link.to === part.id);
      row.append(el("span", "revue-fleche", forward ? "→" : backward ? "←" : ""));
    });
    const names = new Map(side.parts.map((part) => [part.id, part.name]));
    const apart = side.links.filter((link) => Math.abs(side.parts.findIndex((part) => part.id === link.from) - side.parts.findIndex((part) => part.id === link.to)) !== 1);
    const wrap = el("div", "revue-schema-cote");
    wrap.append(el("h2", undefined, nameOfSide(which)), row);
    if (apart.length > 0) wrap.append(el("p", "revue-schema-liens", apart.map((link) => `${names.get(link.from)} → ${names.get(link.to)}`).join("\n")));
    return wrap;
  }

  /** @param {Review["diagram"]} diagram */
  function drawDiagram(diagram) {
    schema.replaceChildren();
    answerKeys = [];
    const parts = diagram == null || "invalid" in diagram ? [] : [...diagram.before.parts, ...diagram.after.parts.filter((part) => part.change === "added")];
    filesOfParts.textContent = parts.filter((part) => part.files.length > 0).map((part) => `${part.name}: ${part.files.join(", ")}`).join("\n");
    filesHead.hidden = filesOfParts.hidden = filesOfParts.textContent === "";
    if (diagram == null || "invalid" in diagram) {
      schema.append(el("p", "revue-schema-repli", `No diagram: the change is told in the text below. ${diagram == null ? "The pass did not give one." : `The diagram was refused: ${diagram.invalid}`}`));
      return;
    }
    const toggle = el("div", "revue-bascule");
    for (const which of /** @type {("before" | "after" | "both")[]} */ (phone ? ["before", "after"] : ["before", "after", "both"])) {
      const choice = key(nameOfSide(which), () => ((shownSide = which), drawDiagram(diagram), draw()), which === shownSide ? "recommande" : "secondaire");
      choice.ariaPressed = String(which === shownSide);
      toggle.append(choice);
    }
    const sides = /** @type {("before" | "after")[]} */ (shownSide === "both" ? ["before", "after"] : [shownSide]);
    const drawn = el("div", "revue-schema-cotes");
    drawn.append(...sides.map((which) => drawSide(diagram[which], which)));
    const changed = [...new Set(diagram[shownSide === "before" ? "before" : "after"].parts.filter((part) => part.change !== undefined).map((part) => part.name))];
    schema.append(toggle, drawn, el("p", "revue-legende", LEGEND), el("p", "revue-schema-bilan", changed.length === 0 ? "Nothing is marked as changed on this side." : `Changed: ${changed.join(", ")}. Every other part is unchanged.`));
    const question = el("div", "revue-schema-question");
    const { text, why, answers } = diagram.question;
    answerKeys = answers.map((answer, index) => key(answer, () => void submit("send-back", answer), index === 0 ? "recommande" : "secondaire"));
    const gestures = el("div", "revue-gestes");
    gestures.append(...answerKeys);
    question.append(el("h2", undefined, text), el("p", undefined, `${RECOMMENDED}: ${answers[0]} — ${why}`), gestures, el("p", "revue-pourquoi", WHY_ANSWERS));
    schema.append(question);
  }

  /**
   * @param {number} index
   * @param {import("../../design-review/read-review.ts").Picture} picture
   * @param {string} alt
   * @param {any} caption
   * @param {string} letter
   */
  function addPane(index, picture, alt, caption, letter) {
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
    sendBack.disabled = drop.disabled = locked() || noText;
    answerKeys.forEach((one) => (one.disabled = locked()));
    approve.disabled = locked() || !(sketch ? panes.some(({ letter, state }) => letter === picked && state === "ready") : ready());
    if (sketch) approve.textContent = picked === null ? CHOOSE_A_SKETCH : `Choose ${picked}`;
    howTo.hidden = !sketch || picked !== null;
    ask.disabled = locked();
    asker.hidden = !asking;
    keys.hidden = asking;
    consent.hidden = asking || sketch;
    fullText.hidden = done !== null || (diagrammed() && !full);
    fullRule.hidden = done !== null || !diagrammed();
    schema.hidden = done !== null || sketch;
    fullKey.textContent = full ? BACK_TO_THE_DIAGRAM : FULL_REVIEW;
    body.hidden = foot.hidden = done !== null;
    result.hidden = done === null;
    root.dataset.envoi = String(sending);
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
      status.append(key("Change my answer", () => ((notice = null), (asking = inPanel && last?.decision !== "approve" && last?.decision !== "choose"), say(), draw()), "discret"));
    }
    again.focus();
  }

  /**
   * @param {"approve" | "send-back" | "drop" | "choose" | "others" | DesignAnswer | null} what
   * @param {string} [chosen]
   */
  async function submit(what, chosen) {
    const text = [chosen, field.value.trim()].filter((one) => one !== undefined && one !== "").join(": ");
    if (sending || what === null || (what === "choose" && picked === null) || (what === "others" && text === "")) return;
    const { images } = seen.request;
    /** @type {DesignAnswer} */
    const answer =
      typeof what === "object" ? what
      : seen.kind === "sketches" ? (what === "others" ? { decision: "others", images, text } : { decision: "choose", choice: /** @type {"A" | "B" | "C"} */ (picked), images, text })
      : { decision: /** @type {"approve" | "send-back" | "drop"} */ (what), pr: seen.request.pr, images, change: seen.request.change, text };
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
        : answer.decision === "drop" ? ["Dropped", "The kitchen closes the pull request unmerged, and its ticket with your words."]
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
  root.addEventListener("keydown", (/** @type {any} */ event) => {
    if (event.key === "Escape") return close();
    if (event.key === "Tab") {
      const all = [...(phone && asking ? asker : root).querySelectorAll("button, textarea, [tabindex='0']")].filter(usable);
      const [first, final] = [all[0], all[all.length - 1]];
      const out = !all.includes(event.target);
      if (all.length === 0 || (!out && !(event.shiftKey ? event.target === first : event.target === final))) return;
      event.preventDefault();
      (event.shiftKey && !out ? final : first).focus();
    } else if ((event.key === "ArrowRight" || event.key === "ArrowLeft") && !TYPING.includes(event.target?.tagName)) go(at + (event.key === "ArrowRight" ? 1 : -1));
  });
  /** @type {Map<number, { x: number, y: number }>} */
  const pointers = new Map();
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
