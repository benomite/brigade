// The design review screen, driven by a real browser (#5126): real elements, real focus, real keys sent through DevTools
// (`Input.dispatchKeyEvent`), so Tab, Shift+Tab, Enter, Space and the arrows do what they do for a person. The module
// is served as the app serves it; the page around it does what `openDesign` of vue.js does (the rest of the app inert,
// the keyboard given back to the opener on close). Nothing leaves the machine.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { describe, test } from "node:test";
import { lancer, navigateur, type Pilote } from "../navigateur.ts";

const VUE = join(import.meta.dirname, "../../../app/src/vue");
const ORIGIN = "http://app.brigade.invalid";
const STYLES = ["tokens.css", "components/button/button.css", "components/line-error/line-error.css", "components/screen-change/screen-change.css", "design-review/design-review.css", "vue.css"];
const TYPES: Record<string, string> = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html" };
const SANS_NAVIGATEUR = (process.platform !== "linux" || process.arch !== "x64") && !process.env.BRIGADE_CAPTURE_CHROME ? "no browser here: BRIGADE_CAPTURE_CHROME=<a Chrome>" : false;

const PAGE = `<!doctype html><meta charset="utf-8">${STYLES.map((href) => `<link rel="stylesheet" href="/vue/${href}">`).join("")}
<div id="app"><button id="opener">Review the design</button></div><div id="host" hidden></div>
<script type="module">
import { designReview } from "/vue/design-review/design-review.js";
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const review = () => ({ kind: "review", request: { kind: "review", pr: 7, head: "a".repeat(40), images: "b".repeat(64), change: "none" }, title: "Saved cards", asked: "Show the saved cards.", prUrl: "https://example.test/7", reasons: "Protected files",
  screens: [["Card form", { data: PNG }, { data: PNG }], ["Saved cards", null, { data: PNG }], ["Old banner", { data: PNG }, null]].map(([name, before, after]) => ({ name, note: "n", before, after })) });
const sketches = () => ({ kind: "sketches", request: { kind: "sketches", images: "b".repeat(64) }, question: "Which card?", issueUrl: "https://example.test/9",
  sketches: ["A", "B", "C"].map((letter) => ({ letter, name: "Sketch " + letter, reason: "why", recommended: letter === "B", image: { data: PNG } })) });
window.sent = [];
window.openIt = ({ phone, sketch }) => {
  const opener = document.getElementById("opener");
  opener.focus();
  const close = () => { host.replaceChildren(); host.hidden = true; document.getElementById("app").inert = false; opener.focus(); };
  const view = designReview(document, { project: { name: "parade", accent: "#f2994a" }, seen: sketch ? sketches() : review(), phone, send: async (answer) => (window.sent.push(answer), { sent: true }), retry: () => {}, close });
  host.replaceChildren(view);
  host.hidden = false;
  document.getElementById("app").inert = true;
  view.focus();
};
window.ready = () => [...document.images].length > 0 && [...document.images].every((one) => one.complete && one.naturalWidth > 0);
window.at = () => { const on = document.activeElement; const root = document.querySelector(".revue-du-design"); return { inside: root !== null && root.contains(on), name: on.ariaLabel || on.textContent || on.tagName, tag: on.tagName }; };
</script>`;

const KEYS: Record<string, { code: string; vk: number; text?: string }> = {
  Tab: { code: "Tab", vk: 9 }, Enter: { code: "Enter", vk: 13, text: "\r" }, Escape: { code: "Escape", vk: 27 }, " ": { code: "Space", vk: 32, text: " " },
  ArrowLeft: { code: "ArrowLeft", vk: 37 }, ArrowUp: { code: "ArrowUp", vk: 38 }, ArrowRight: { code: "ArrowRight", vk: 39 }, ArrowDown: { code: "ArrowDown", vk: 40 },
  "+": { code: "Equal", vk: 187, text: "+" }, "-": { code: "Minus", vk: 189, text: "-" }, "0": { code: "Digit0", vk: 48, text: "0" },
};

type Browser = { pilote: Pilote; run: (expression: string) => Promise<any>; press: (key: string, shift?: boolean) => Promise<void>; type: (text: string) => Promise<void>; mouse: (selector: string, drag?: [number, number]) => Promise<void> };

async function withBrowser(width: number, body: (b: Browser) => Promise<void>): Promise<void> {
  const pilote = lancer(navigateur(), { largeur: width, hauteur: 900 });
  try {
    const { targetId } = await pilote.envoyer("Target.createTarget", { url: "about:blank" });
    const { sessionId } = (await pilote.envoyer("Target.attachToTarget", { targetId, flatten: true })) as { sessionId: string };
    const say = (method: string, params: Record<string, unknown> = {}) => pilote.envoyer(method, params, sessionId);
    let loaded: () => void = () => undefined;
    const waiting = new Promise<void>((resolve) => (loaded = resolve));
    const problems: string[] = [];
    pilote.surEvenement((event) => {
      if (event.session !== sessionId) return;
      if (event.methode === "Page.loadEventFired") loaded();
      else if (event.methode === "Runtime.exceptionThrown") problems.push(JSON.stringify(event.params).slice(0, 500));
      else if (event.methode === "Fetch.requestPaused") {
        const requestId = event.params.requestId as string;
        const path = new URL((event.params.request as { url: string }).url).pathname;
        const file = path.startsWith("/vue/") ? join(VUE, path.slice(5)) : "";
        if (path === "/") void say("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "text/html" }], body: Buffer.from(PAGE).toString("base64") });
        else if (file !== "" && existsSync(file)) void say("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: TYPES[extname(file)] ?? "text/plain" }], body: readFileSync(file).toString("base64") });
        else void say("Fetch.fulfillRequest", { requestId, responseCode: 404, body: "" });
      }
    });
    await say("Runtime.enable");
    await say("Page.enable");
    await say("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
    await say("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await say("Emulation.setFocusEmulationEnabled", { enabled: true });
    await say("Page.navigate", { url: `${ORIGIN}/` });
    await waiting;
    const run = async (expression: string) => {
      const { result, exceptionDetails } = (await say("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })) as { result: { value?: unknown }; exceptionDetails?: unknown };
      if (exceptionDetails !== undefined) throw new Error(`in the page: ${JSON.stringify(exceptionDetails).slice(0, 600)}`);
      return result.value;
    };
    const press = async (key: string, shift = false) => {
      const known = KEYS[key] ?? assert.fail(`unknown key ${key}`);
      const base = { key, code: known.code, windowsVirtualKeyCode: known.vk, modifiers: shift ? 8 : 0 };
      await say("Input.dispatchKeyEvent", { type: known.text === undefined ? "rawKeyDown" : "keyDown", ...base, ...(known.text === undefined ? {} : { text: known.text }) });
      await say("Input.dispatchKeyEvent", { type: "keyUp", ...base });
    };
    // A real mouse (`Input.dispatchMouseEvent`) on the centre of the element matching `selector`; `drag` moves it before the release.
    const mouse = async (selector: string, drag?: [number, number]) => {
      const at = (await run(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`)) as [number, number];
      const [x, y] = at;
      await say("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
      await say("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
      if (drag !== undefined) for (const step of [0.25, 0.5, 1]) await say("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + drag[0] * step, y: y + drag[1] * step, button: "left", buttons: 1 });
      await say("Input.dispatchMouseEvent", { type: "mouseReleased", x: x + (drag?.[0] ?? 0), y: y + (drag?.[1] ?? 0), button: "left", buttons: 0, clickCount: 1 });
    };
    await body({ pilote, run, press, mouse, type: async (text) => void (await say("Input.insertText", { text })) });
    assert.deepEqual(problems, [], "the page raised");
  } finally {
    await pilote.fermer();
  }
}

const open = async (b: Browser, options: { phone?: boolean; sketch?: boolean } = {}) => {
  await b.run(`openIt(${JSON.stringify({ phone: false, sketch: false, ...options })})`);
  for (let tries = 0; tries < 100 && !(await b.run("ready()")); tries++) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(await b.run("ready()"), true, "the images loaded");
};
const at = (b: Browser) => b.run("at()") as Promise<{ inside: boolean; name: string; tag: string }>;
const cssVar = (b: Browser, name: string) => b.run(`document.querySelector(".revue-scene").style.getPropertyValue("--${name}")`) as Promise<string>;
// Presses Tab `times` times and says where the keyboard was after each press; it must never leave the dialog.
async function walk(b: Browser, times: number, shift = false): Promise<string[]> {
  const names: string[] = [];
  for (let i = 0; i < times; i++) {
    await b.press("Tab", shift);
    const here = await at(b);
    assert.equal(here.inside, true, `the keyboard left the dialog after Tab ${i + 1} (on ${here.name})`);
    names.push(here.name);
  }
  return names;
}

describe("the design review, with a real browser and a real keyboard", { skip: SANS_NAVIGATEUR }, () => {
  test("Tab reaches every control of a review, wraps inside the dialog, and Shift+Tab goes back", () =>
    withBrowser(1280, async (b) => {
      await open(b);
      assert.equal((await at(b)).inside, true, "the dialog takes the keyboard when it opens");
      await b.run(`document.querySelector("textarea").value = "Align the badge"; document.querySelector("textarea").dispatchEvent(new Event("input"))`);
      const names = await walk(b, 17);
      for (const wanted of ["Close", "Card form", "Saved cards", "Old banner", "Side by side", "Before", "After", /^Image\./, "Zoom in", "Zoom out", "Fit", /comment/, "Send back", "Approve and merge"]) {
        assert.ok(names.some((name) => (typeof wanted === "string" ? name.startsWith(wanted) : wanted.test(name))), `Tab never reached ${wanted}: ${names.join(" | ")}`);
      }
      assert.equal(names[0], names[names.lastIndexOf("Approve and merge") + 1], "after the last control Tab comes back to the first");
      await b.run(`[...document.querySelectorAll("button")].find((one) => one.textContent === "Close").focus()`);
      assert.equal((await walk(b, 1, true))[0], "Approve and merge", "Shift+Tab from the first goes to the last");
    }));

  test("the zoomed image opens, moves and closes by keyboard, and Escape closes the dialog only once the image is fitted", () =>
    withBrowser(1280, async (b) => {
      await open(b);
      await b.run(`document.querySelector(".revue-scene").focus()`);
      await b.press("ArrowRight");
      assert.equal(await b.run(`document.querySelector("[aria-current=true]").textContent.startsWith("Saved cards")`), true, "at zoom 1 the arrows still change screen");
      await b.press("ArrowLeft");
      await b.press("+");
      assert.equal(await cssVar(b, "zoom"), "1.5", "+ zooms in");
      await b.press("ArrowRight");
      assert.equal(await cssVar(b, "pan-x"), "-40px", "an arrow moves the zoomed image");
      assert.equal(await b.run(`document.querySelector("[aria-current=true]").textContent.startsWith("Card form")`), true, "and does not change screen");
      await b.press("ArrowDown");
      assert.equal(await cssVar(b, "pan-y"), "-40px");
      await b.press("Escape");
      assert.deepEqual([await cssVar(b, "zoom"), await cssVar(b, "pan-x")], ["1", "0px"], "Escape fits the image");
      assert.equal((await at(b)).inside, true, "and the dialog is still open");
      await b.press("+");
      await b.press("0");
      assert.equal(await cssVar(b, "zoom"), "1", "0 fits");
      await b.press("Escape");
      const back = await at(b);
      assert.deepEqual([back.inside, back.name], [false, "Review the design"], "a second Escape closes the dialog and the keyboard goes back to the opener");
    }));

  test("the buttons zoom too, and the answer is typed and sent with the keyboard alone; focus ends back on the opener", () =>
    withBrowser(1280, async (b) => {
      await open(b);
      await b.run(`[...document.querySelectorAll("button")].find((one) => one.textContent === "Zoom in").focus()`);
      await b.press("Enter");
      assert.equal(await cssVar(b, "zoom"), "1.5", "Enter on Zoom in");
      await b.press("Tab");
      await b.press(" ");
      assert.equal(await cssVar(b, "zoom"), "1", "Space on Zoom out");
      await b.run(`document.querySelector("textarea").focus()`);
      await b.type("Align the badge");
      await b.press("Tab");
      assert.equal((await at(b)).name, "Send back", "the answer, then Send back");
      await b.press("Enter");
      for (let tries = 0; tries < 50 && (await b.run("sent.length")) === 0; tries++) await new Promise((resolve) => setTimeout(resolve, 50));
      assert.deepEqual(await b.run("sent.map(({ decision, text }) => [decision, text])"), [["send-back", "Align the badge"]]);
      const result = await at(b);
      assert.deepEqual([result.inside, result.name], [true, "Back to the project"], "the keyboard is on the way out once the answer is sent");
      await b.press("Enter");
      const back = await at(b);
      assert.deepEqual([back.inside, back.name], [false, "Review the design"], "closing gives the keyboard back to where it was");
    }));

  test("a real mouse click on a sketch's name or image selects it; a drag of the image does not; the hint goes once one is selected", () =>
    withBrowser(1280, async (b) => {
      await open(b, { sketch: true });
      const state = () =>
        b.run(`({
          pressed: [...document.querySelectorAll(".revue-volet figcaption button")].map((one) => one.ariaPressed),
          main: [...document.querySelectorAll("footer button")].filter((one) => /^Choose/.test(one.textContent)).map((one) => [one.textContent, one.disabled]),
          hint: document.querySelector(".revue-comment-choisir").hidden })`) as Promise<{ pressed: string[]; main: [string, boolean][]; hint: boolean }>;
      const first = await state();
      assert.deepEqual([first.pressed, first.main, first.hint], [["false", "false", "false"], [["Choose a sketch", true]], false], "nothing is selected, the hint is shown beside the disabled button");
      assert.equal(await b.run(`document.querySelector(".revue-comment-choisir").textContent`), "Click a sketch to choose it.");
      await b.mouse(".revue-volet:nth-of-type(2) .changement-image img", [40, 30]);
      assert.deepEqual((await state()).pressed, ["false", "false", "false"], "dragging an image selects nothing");
      await b.mouse(".revue-volet:nth-of-type(2) .changement-image img");
      const second = await state();
      assert.deepEqual([second.pressed, second.main, second.hint], [["false", "true", "false"], [["Choose B", false]], true], "a click on the image selects it");
      await b.mouse(".revue-volet:nth-of-type(3) figcaption button");
      assert.deepEqual([(await state()).pressed, (await state()).main], [["false", "false", "true"], [["Choose C", false]]], "a click on the name selects it");
      await b.mouse(".revue-volet:nth-of-type(3) .changement-image img", [40, 30]);
      assert.deepEqual((await state()).pressed, ["false", "false", "true"], "dragging does not unselect either");
    }));

  test("on a phone, a tap on the shown sketch selects it", () =>
    withBrowser(390, async (b) => {
      await open(b, { phone: true, sketch: true });
      assert.equal(await b.run(`document.querySelector(".revue-comment-choisir").textContent`), "Tap the sketch to choose it.");
      await b.mouse(".revue-volet:not([hidden]) .changement-image img");
      assert.equal(await b.run(`[...document.querySelectorAll("footer button")].some((one) => one.textContent === "Choose A" && !one.disabled)`), true);
    }));

  test("approving by keyboard sends the approval", () =>
    withBrowser(1280, async (b) => {
      await open(b);
      await b.run(`[...document.querySelectorAll("button")].find((one) => one.textContent === "Approve and merge").focus()`);
      await b.press("Enter");
      for (let tries = 0; tries < 50 && (await b.run("sent.length")) === 0; tries++) await new Promise((resolve) => setTimeout(resolve, 50));
      assert.deepEqual(await b.run("sent.map(({ decision, pr }) => [decision, pr])"), [["approve", 7]]);
    }));

  test("on a phone, the comment page keeps the keyboard, and closing it does not drop the keyboard on nothing", () =>
    withBrowser(390, async (b) => {
      await open(b, { phone: true });
      await b.run(`[...document.querySelectorAll("button")].find((one) => one.textContent === "Ask for a change").focus()`);
      await b.press("Enter");
      assert.equal((await at(b)).tag, "TEXTAREA", "the comment page puts the keyboard in the field");
      await b.type("Align the badge");
      const names = await walk(b, 6);
      assert.deepEqual([...new Set(names)].sort(), ["Cancel", "Send back", "Your comment for the kitchen"], `only the comment page is reachable: ${names.join(" | ")}`);
      await b.run(`[...document.querySelectorAll("button")].find((one) => one.textContent === "Cancel").focus()`);
      await b.press("Enter");
      assert.equal((await at(b)).inside, true, "the keyboard stays in the dialog when the comment page goes away");
      await b.press("Escape");
      assert.equal((await at(b)).name, "Review the design");
    }));

  test("sketches: Tab reaches each sketch, Space chooses one, and the choice is sent", () =>
    withBrowser(1280, async (b) => {
      await open(b, { sketch: true });
      const names = await walk(b, 8);
      for (const wanted of ["A. Sketch A", "B. Sketch B", "C. Sketch C"]) assert.ok(names.includes(wanted), `Tab never reached ${wanted}: ${names.join(" | ")}`);
      await b.run(`[...document.querySelectorAll("button")].find((one) => one.textContent === "B. Sketch B").focus()`);
      await b.press(" ");
      assert.equal(await b.run(`[...document.querySelectorAll("button")].some((one) => one.textContent === "Choose B" && !one.disabled)`), true);
      await b.run(`[...document.querySelectorAll("button")].find((one) => one.textContent === "Choose B").focus()`);
      await b.press("Enter");
      for (let tries = 0; tries < 50 && (await b.run("sent.length")) === 0; tries++) await new Promise((resolve) => setTimeout(resolve, 50));
      assert.deepEqual(await b.run("sent.map(({ decision, choice }) => [decision, choice])"), [["choose", "B"]]);
    }));
});
