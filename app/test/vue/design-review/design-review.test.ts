import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { forTheBar } from "../../../src/bar.ts";
import { EXAMPLE } from "../../../src/config.ts";
import { PALETTE } from "../../../src/colors.ts";
import { holdFacts } from "../../../src/facts.ts";
import { HEADINGS } from "../../../src/tabs.ts";
import { EFFORTS, MODELS } from "../../../src/projects/projects.ts";
import { putAside } from "../../../src/awaiting.ts";
import type { CallGitHub, AnswerGitHub } from "../../../src/account/board/client.ts";
import { readTheBoardOfRepository } from "../../../src/board/read.ts";
import { withWhatAwaitingTheChef } from "../../../src/board/wait-of-chef.ts";
import { readOfBoard, FACTS, STATUS } from "../../../src/board/rail.ts";
import { shareOfCardsAssigned } from "../../../src/vue/connection-github/cards-assigned.ts";
import { cardOfChefOfTodo } from "../../../src/card-todo.ts";
import { designReview } from "../../../src/vue/design-review/design-review.js";
import { setCardOfTodo, REPOS } from "../../../src/vue/components/card/todo.js";
import { actionsOfTodo } from "../../../src/vue/kitchen/kitchen.js";
import { Fake, FakeScreen, type Played, playTheVue, repos } from "../../helpers/false-vue.ts";

const doc = { createElement: (tag: string) => new Fake(tag) };
const PNG = "data:image/png;base64,iVBORw0KGgo=";
const HEAD = "a".repeat(40);
const IMAGES = "b".repeat(64);
const XSS = "<img src=x onerror=alert(1)>";
const screens = () => [
  { name: "Card form", note: "Each error is now under its field.", before: { data: PNG }, after: { data: PNG } },
  { name: "Saved cards", note: "New screen.", before: null, after: { data: PNG } },
  { name: "Old banner", note: "Removed.", before: { data: PNG }, after: null },
];
const seenOf = (list: object[] = screens()) =>
  ({ kind: "review", request: { kind: "review", pr: 7, head: HEAD, images: IMAGES, change: "none" }, title: "Saved cards", asked: "Show the saved cards.", prUrl: "https://github.com/acme/parade/pull/7", reasons: "Protected files: app/src/colors.ts", diagram: null, screens: list }) as never;

function mount(over: { repository?: string; seen?: unknown; phone?: boolean; send?: (answer: unknown) => Promise<unknown> } = {}) {
  const log = { sent: [] as unknown[], retries: 0, closes: 0, opened: 0 };
  const view = designReview(doc, {
    project: { name: "parade", accent: "#f2994a", repository: over.repository ?? "acme/parade" },
    seen: (over.seen ?? seenOf()) as never,
    phone: over.phone === true,
    send: (async (answer: unknown) => (log.sent.push(answer), over.send === undefined ? { sent: true } : over.send(answer))) as never,
    retry: () => void log.retries++,
    openPr: () => void log.opened++,
    close: () => void log.closes++,
  }) as Fake;
  return { view, log };
}
const by = (view: Fake, text: string): Fake => view.dessous("button").find((one) => one.textContent === text) ?? assert.fail(`no button "${text}"`);
const loadAll = (view: Fake) => view.dessous("img").forEach((img) => img.declencher("load"));
const field = (view: Fake) => view.dessous("textarea")[0] ?? assert.fail("no field");
const type = (view: Fake, text: string) => ((field(view).value = text), field(view).declencher("input"));
const key = (view: Fake, name: string, target?: Fake) => view.declencher("keydown", { key: name, target: target ?? view });
const stage = (view: Fake) => view.descendants().find((one) => one.className === "revue-scene") ?? assert.fail("no stage");
const onScreen = (one: Fake) => {
  for (let up: Fake | null = one; up !== null; up = up.parentElement) if (up.hidden) return false;
  return true;
};
const shown = (view: Fake) => view.dessous("figure").filter(onScreen);
const visible = (view: Fake) => view.dessous("h3").find(onScreen)?.textContent;

describe("approve and refuse", () => {
  test("Approve is off while an image is missing or failed, on once all are loaded", () => {
    const { view } = mount();
    assert.equal(by(view, "Approve and merge").disabled, true);
    const imgs = view.dessous("img");
    imgs.slice(1).forEach((img) => img.declencher("load"));
    assert.equal(by(view, "Approve and merge").disabled, true, "one is still missing");
    imgs[0]?.declencher("error");
    assert.equal(by(view, "Approve and merge").disabled, true, "one failed");
    const again = mount();
    loadAll(again.view);
    assert.equal(by(again.view, "Approve and merge").disabled, false);
  });

  test("Rework it and Drop it are off for spaces and work with a failed image", () => {
    for (const [gesture, decision] of [["Rework it", "send-back"], ["Drop it", "drop"]] as const) {
      const { view, log } = mount({ seen: seenOf([{ name: "A", note: "n", before: { error: "HTTP 500" }, after: { data: PNG } }]) });
      by(view, "Refuse").click();
      assert.equal(by(view, gesture).disabled, true);
      type(view, "   ");
      assert.equal(by(view, gesture).disabled, true);
      type(view, " Move it ");
      assert.equal(by(view, gesture).disabled, false);
      assert.equal(by(view, "Approve and merge").disabled, true);
      by(view, gesture).click();
      assert.deepEqual(log.sent, [{ decision, pr: 7, images: IMAGES, change: "none", text: "Move it" }]);
    }
  });

  const proofs = { captures: seenOf(), "the change alone": seenOf([]), "a judge other than the chef": { ...(seenOf() as object), request: { kind: "review", pr: 7, head: HEAD, images: "none", change: "none", judge: "alice" }, screens: [] } };
  for (const phone of [false, true])
    for (const [proof, seen] of Object.entries(proofs))
      test(`${phone ? "on the phone" : "on the computer"}, a review whose proof is ${proof} offers Refuse next to Approve, and Refuse asks one reason with two outcomes (#6653)`, () => {
        const { view } = mount({ seen, phone });
        const keys = by(view, "Approve and merge").parentElement as Fake;
        assert.deepEqual(keys.children.map((one) => one.textContent), ["Refuse", "Approve and merge"]);
        assert.ok(onScreen(keys));
        assert.equal(onScreen(field(view)), false, "the reason field waits for Refuse");
        by(view, "Refuse").click();
        assert.ok(onScreen(field(view)) && onScreen(by(view, "Rework it")) && onScreen(by(view, "Drop it")));
        assert.equal(onScreen(keys), false);
        assert.equal(field(view).ariaLabel, "Your reason");
        assert.match(view.textContent, /Drop it: the pull request is closed unmerged, and its ticket closed with your words\./);
        by(view, "Cancel").click();
        assert.ok(onScreen(keys) && !onScreen(field(view)));
      });

  test("both are off while sending: a double click sends one answer", async () => {
    let finish: (value: unknown) => void = () => {};
    const { view, log } = mount({ send: () => new Promise((done) => (finish = done)) });
    loadAll(view);
    by(view, "Approve and merge").click();
    by(view, "Approve and merge").click();
    assert.equal(by(view, "Approve and merge").disabled, true);
    assert.equal(by(view, "Rework it").disabled, true);
    assert.equal(by(view, "Drop it").disabled, true);
    assert.equal(log.sent.length, 1);
    finish({ sent: true });
    await repos();
  });
});

describe("the views", () => {
  test("Side by side first; a new or removed screen shows its only image and says why", () => {
    const { view } = mount();
    loadAll(view);
    assert.equal(shown(view).length, 2);
    assert.equal(view.dessous("button").find((one) => one.dataset.mode === "side")?.ariaPressed, "true");
    key(view, "ArrowRight");
    assert.equal(shown(view).length, 1);
    assert.match(view.textContent, /New screen: there is no earlier image\./);
    key(view, "ArrowRight");
    assert.equal(shown(view).length, 1);
    assert.match(view.textContent, /Removed screen: there is no new image\./);
  });

  test("arrow keys change screen, except while typing", () => {
    const { view } = mount();
    key(view, "ArrowRight");
    assert.equal(visible(view), "Saved cards");
    key(view, "ArrowRight", field(view));
    assert.equal(visible(view), "Saved cards", "typing keeps the screen");
    key(view, "ArrowLeft");
    assert.equal(visible(view), "Card form");
  });

  test("a pair shares its zoom and position, kept between before and after, reset on the next screen", () => {
    const { view } = mount();
    stage(view).declencher("wheel", { deltaY: -100 });
    assert.equal(stage(view).style.getPropertyValue("--zoom"), "1.2");
    stage(view).declencher("pointerdown", { pointerId: 1, clientX: 10, clientY: 10 });
    stage(view).declencher("pointermove", { pointerId: 1, clientX: 30, clientY: 15 });
    assert.equal(stage(view).style.getPropertyValue("--pan-x"), "20px");
    by(view, "After").click();
    assert.equal(shown(view).length, 1);
    assert.equal(stage(view).style.getPropertyValue("--zoom"), "1.2");
    by(view, "Before").click();
    assert.equal(stage(view).style.getPropertyValue("--pan-x"), "20px");
    key(view, "ArrowRight");
    assert.equal(stage(view).style.getPropertyValue("--zoom"), "1");
    assert.equal(stage(view).style.getPropertyValue("--pan-x"), "0px");
  });

  test("names, notes, reasons, the title and the request's text are text: nothing is created", () => {
    const seen = { ...(seenOf([{ name: XSS, note: XSS, before: { data: PNG }, after: { data: PNG } }]) as object), title: XSS, asked: XSS, reasons: XSS } as never;
    const { view } = mount({ seen });
    assert.ok(view.textContent.split(XSS).length > 5, "each appears as written");
    assert.ok(view.dessous("img").every((img) => (img as unknown as { src: string }).src === PNG));
    assert.equal(view.dessous("img").length, 2);
  });

  test("an image that cannot be read says so and offers a retry", () => {
    const { view, log } = mount({ seen: seenOf([{ name: "A", note: "n", before: { error: "HTTP 500" }, after: { data: PNG } }]) });
    assert.match(view.textContent, /This image could not be read\./);
    by(view, "Try again").click();
    assert.equal(log.retries, 1);
  });
});

describe("what happens after sending", () => {
  const sendWith = async (reply: unknown, decision: "Approve and merge" | "Rework it" | "Drop it" = "Approve and merge") => {
    const made = mount({ send: async () => reply });
    loadAll(made.view);
    if (decision !== "Approve and merge") by(made.view, "Refuse").click();
    type(made.view, "Keep the blue");
    by(made.view, decision).click();
    await repos();
    return made;
  };

  test("sent, approved: 3 screens approved, then back to the project", async () => {
    const { view, log } = await sendWith({ sent: true });
    assert.match(view.textContent, /3 screens approved/);
    assert.match(view.textContent, /The kitchen merges Saved cards once its tests are green\./);
    by(view, "Back to the project").click();
    assert.equal(log.closes, 1);
  });

  test("sent, approved, one screen", async () => {
    const made = mount({ seen: seenOf([screens()[0] as object]) });
    loadAll(made.view);
    by(made.view, "Approve and merge").click();
    await repos();
    assert.match(made.view.textContent, /1 screen approved/);
  });

  test("sent, sent back", async () => {
    const { view } = await sendWith({ sent: true }, "Rework it");
    assert.match(view.textContent, /Sent back to the kitchen/);
    assert.match(view.textContent, /A cook gets your comment\. The new screens will come back to you\./);
  });

  test("sent, dropped", async () => {
    const { view, log } = await sendWith({ sent: true }, "Drop it");
    assert.deepEqual(log.sent, [{ decision: "drop", pr: 7, images: IMAGES, change: "none", text: "Keep the blue" }]);
    assert.match(view.textContent, /Dropped/);
    assert.match(view.textContent, /The kitchen closes the pull request unmerged, and its ticket with your words\./);
  });

  test("a refusal not sent gives the reason field back with Change my answer", async () => {
    const { view } = await sendWith({ notSent: "GitHub refused" }, "Drop it");
    by(view, "Change my answer").click();
    assert.ok(onScreen(field(view)) && onScreen(by(view, "Drop it")));
    assert.equal(field(view).value, "Keep the blue");
  });

  test("changed: the new version is read, the comment stays, nothing leaves by itself", async () => {
    const { view, log } = await sendWith({ changed: true });
    assert.match(view.textContent, /The delivery changed while you were looking\. Here is the new version\./);
    assert.equal(log.retries, 1);
    (view as unknown as { update(seen: unknown): void }).update(seenOf([screens()[0] as object]));
    assert.equal(field(view).value, "Keep the blue");
    assert.equal(log.sent.length, 1);
    assert.equal(by(view, "Approve and merge").disabled, true, "the new images must load first");
  });

  test("notSent: the reason, Try again sends the same answer, Change my answer gives the field back", async () => {
    const { view, log } = await sendWith({ notSent: `GitHub refused: ${XSS}` });
    assert.match(view.textContent, /Nothing was sent\. Your answer is still here\./);
    assert.ok(view.textContent.includes(`GitHub refused: ${XSS}`));
    assert.equal(field(view).value, "Keep the blue");
    by(view, "Try again").click();
    await repos();
    assert.equal(log.sent.length, 2);
    assert.deepEqual(log.sent[0], log.sent[1]);
    by(view, "Change my answer").click();
    assert.equal(field(view).disabled, false);
    assert.equal(view.dessous("button").some((one) => one.textContent === "Change my answer"), false);
  });

  test("unknown: Check and try again sends the same answer", async () => {
    const { view, log } = await sendWith({ unknown: "timeout" });
    assert.match(view.textContent, /GitHub did not confirm your answer\. It may have been sent\./);
    by(view, "Check and try again").click();
    await repos();
    assert.deepEqual(log.sent[0], log.sent[1]);
    assert.equal(log.sent.length, 2);
  });
});

describe("keyboard", () => {
  test("Esc and the close button close and send nothing", () => {
    const { view, log } = mount();
    key(view, "Escape");
    by(view, "Close").click();
    assert.equal(log.closes, 2);
    assert.deepEqual(log.sent, []);
  });

  test("Tab stays inside the view", () => {
    const { view } = mount();
    loadAll(view);
    const inside = view.querySelectorAll("button, textarea").filter((one) => !one.disabled && onScreen(one));
    const [first, last] = [inside[0] as Fake, inside[inside.length - 1] as Fake];
    const before = first.focalise;
    view.declencher("keydown", { key: "Tab", target: last });
    assert.equal(first.focalise, before + 1);
    const lastBefore = last.focalise;
    view.declencher("keydown", { key: "Tab", shiftKey: true, target: first } as never);
    assert.equal(last.focalise, lastBefore + 1);
    view.declencher("keydown", { key: "Tab", target: new Fake("button") });
    assert.equal(first.focalise, before + 2, "from outside, back to the first");
  });
});

describe("phone", () => {
  test("one image at a time, Before and After, pinch zoom, a full-screen field, targets of 44px", () => {
    const { view, log } = mount({ phone: true });
    loadAll(view);
    assert.equal(shown(view).length, 1);
    assert.deepEqual(view.dessous("button").filter((one) => one.dataset.mode !== undefined && !one.hidden).map((one) => one.textContent), ["Before", "After"]);
    by(view, "After").click();
    assert.equal(shown(view)[0]?.dessous("figcaption")[0]?.textContent, "After");
    stage(view).declencher("pointerdown", { pointerId: 1, clientX: 100, clientY: 100 });
    stage(view).declencher("pointerdown", { pointerId: 2, clientX: 140, clientY: 100 });
    stage(view).declencher("pointermove", { pointerId: 2, clientX: 180, clientY: 100 });
    assert.ok(Number(stage(view).style.getPropertyValue("--zoom")) > 1);
    const asker = view.descendants().find((one) => one.className === "revue-demande-plein") as Fake;
    assert.equal(asker.hidden, true);
    by(view, "Refuse").click();
    assert.equal(asker.hidden, false);
    type(view, "Bigger button");
    by(view, "Rework it").click();
    assert.equal((log.sent[0] as { text: string }).text, "Bigger button");
    for (const one of view.dessous("button")) assert.equal(one.dataset.taille, "grand", `"${one.textContent}" is a target of 44px`);
  });
});

describe("the card says Review and opens the view", () => {
  const todo = cardOfChefOfTodo({ sorte: "parked:chef", texte: "Review the design of PR #7\nreasons", design: "review" }) ?? assert.fail("no card");

  test("TODO card: one button, no field, no Merge", () => {
    const opened: string[] = [];
    const [root] = setCardOfTodo(doc, 41, todo, REPOS, { brouillon: "", cle: "k" }, { repondre: () => {}, ecrire: () => {}, demander: () => {}, revue: () => void opened.push("open") }) as unknown as Fake[];
    const labels = (root as Fake).dessous("button").map((one) => one.textContent);
    assert.ok(labels.includes("Review"));
    assert.equal(labels.some((text) => /merge/i.test(text)), false);
    assert.equal((root as Fake).dessous("textarea").length, 0);
    by(root as Fake, "Review").click();
    assert.deepEqual(opened, ["open"]);
  });

  test("board TODO entry: one button that opens", () => {
    const card = { ticket: 41, titre: "t", ouvrable: true, attendu: true, attend: [], dit: [], fiche: {}, todo } as never;
    assert.deepEqual(actionsOfTodo(card, { etat: () => REPOS, jouer: () => {} } as never), [{ texte: "Review", recommande: true, sorte: "repondre", ouvre: true }]);
  });
});

describe("from a GitHub request to the opened view", () => {
  const REPOSITORY = "acme/parade";
  const READ = "2026-11-27T09:00:00.000Z";
  const ok = (data: unknown, status = 200): AnswerGitHub => ({ status, data });
  const request = `Parked for the chef: the pass approved PR #7, but it changes screens.\n<!-- brigade:design-review pr=7 head=${HEAD} images=${IMAGES} change=none -->`;
  const github: CallGitHub = async (address) => {
    const path = address.replace("https://api.github.com", "");
    if (/\/issues\?state=closed/.test(path)) return ok([]);
    if (/\/issues\?/.test(path)) return ok([{ number: 41, title: "Saved cards", html_url: `https://github.com/${REPOSITORY}/issues/41`, created_at: "2026-11-20T00:00:00Z", labels: [{ name: "fire" }, { name: "parked:chef" }, { name: "approved" }], assignees: [] }]);
    if (/\/issues\/41\/comments/.test(path)) return ok([{ id: 1, body: request, author_association: "OWNER", created_at: READ }]);
    if (/\/issues\/\d+\/(comments|events|timeline)/.test(path) || path.includes("/pulls")) return ok([]);
    if (path === `/repos/${REPOSITORY}`) return ok({ default_branch: "main", owner: { login: "chef", type: "User" }, permissions: { push: true } });
    if (path.includes("/check-runs")) return ok({ check_runs: [] });
    return ok({ message: "Not Found" }, 404);
  };
  const startup = () => ({
    configuration: forTheBar({ chemin: "/tmp/app.json", projets: [{ nom: "parade", dossier: "/tmp/parade", couleurs: { onglet: "#f2994a", accent: "#f2994a" } }] }, () => true),
    palette: PALETTE, exemple: EXAMPLE, rubriques: HEADINGS, calibrage: { modeles: MODELS, efforts: EFFORTS }, telephone: { github: { compte: "chef" } },
  });

  async function play(narrow: boolean): Promise<{ vue: Played; answers: unknown[] }> {
    const readOne = await withWhatAwaitingTheChef(await readTheBoardOfRepository({ depot: REPOSITORY, appeler: github, maintenant: () => new Date(READ) }), github, shareOfCardsAssigned({ appeler: github, depot: REPOSITORY, login: async () => "chef" }));
    assert.ok(readOne.lu, JSON.stringify(readOne));
    const answers: unknown[] = [];
    const vue = await playTheVue({ demarrage: startup, espace: () => [], machines: () => [], ouvrirIssue: () => true, readDesign: () => seenOf(), answerDesign: (_p: string, _t: number, answer: unknown) => (answers.push(answer), { sent: true }) } as never, { ecran: new FakeScreen(narrow) });
    if (!narrow) (vue.element("projets").children.at(1) ?? assert.fail("no entry")).click();
    await repos();
    const facts = holdFacts();
    vue.dire("surFaits", { ...facts.recevoir(readOfBoard(readOne, "parade", 0, [FACTS])), demande: vue.dernier("faits")[0] as number });
    const redraws = facts.attendre(putAside(readOfBoard(readOne, "parade", 0, [STATUS])));
    if (redraws !== undefined) vue.dire("surFaits", { ...redraws, demande: vue.dernier("faits")[0] as number });
    await repos();
    return { vue, answers };
  }

  test("board: the TODO entry says Review, opens the view; Esc closes it, sends nothing, and gives the keyboard back", async () => {
    const { vue, answers } = await play(false);
    const opinion = vue.element("rail").children.find(({ className }) => className === "avis-du-todo") ?? assert.fail("no TODO");
    const line = opinion.dessous("button")[0];
    if (line?.ariaExpanded !== "true") line?.click();
    const labels = opinion.dessous("button").map((one) => one.textContent);
    assert.ok(labels.includes("Review"));
    assert.equal(labels.some((text) => /^merge/i.test(text)), false);
    const opener = opinion.dessous("button").find((one) => one.textContent === "Review") as Fake;
    (globalThis as unknown as { document: { activeElement: Fake } }).document.activeElement = opener;
    opener.click();
    await repos();
    const screen = vue.element("revue-du-design");
    assert.equal(screen.hidden, false);
    assert.equal(vue.element("cadre").inert, true);
    assert.equal(vue.dernier("readDesign")[1], 41);
    const before = opener.focalise;
    screen.children[0]?.declencher("keydown", { key: "Escape" });
    assert.equal(screen.hidden, true);
    assert.equal(vue.element("cadre").inert, false);
    assert.equal(opener.focalise, before + 1);
    assert.deepEqual(answers, []);
  });

  test("phone: the card on Home says Review and opens the view in its phone form (#6432)", async () => {
    const { vue } = await play(true);
    by(vue.element("tous"), "Review").click();
    await repos();
    assert.equal(vue.element("revue-du-design").children[0]?.dataset.telephone, "true");
  });
});

describe("a failed reading and the pull request link", () => {
  test("a failed new reading keeps the comment and the review, and shows the error beside them", () => {
    const { view } = mount();
    loadAll(view);
    type(view, "Make the title bigger");
    (view as unknown as { failed(reason: string): void }).failed("GitHub answered HTTP 502");
    assert.equal(field(view).value, "Make the title bigger");
    assert.match(view.textContent, /GitHub answered HTTP 502/);
    assert.match(view.textContent, /Card form/);
    assert.equal(view.dessous("figure").length, 4);
    assert.equal(by(view, "Rework it").disabled, false);
  });

  test("a good reading afterwards clears the error and still keeps the comment", () => {
    const { view } = mount();
    type(view, "keep me");
    const live = view as unknown as { failed(r: string): void; update(s: unknown): void };
    live.failed("HTTP 502");
    live.update(seenOf());
    assert.doesNotMatch(view.textContent, /HTTP 502/);
    assert.equal(field(view).value, "keep me");
  });

  test("the PR is a link built from the repository and the number, which opens safely", () => {
    const { view } = mount();
    const link = view.dessous("a")[0] as unknown as { href: string; rel: string; target: string; hidden: boolean; textContent: string };
    assert.equal((link as any).href, "https://github.com/acme/parade/pull/7");
    assert.equal((link as any).rel, "noopener noreferrer");
    assert.equal(link.target, "_blank");
    assert.equal(link.hidden, false);
    assert.equal(link.textContent, "PR #7");
  });

  test("a click on the PR link does not navigate: the bridge opens it", () => {
    const { view, log } = mount();
    let prevented = 0;
    view.dessous("a")[0]?.declencher("click", { preventDefault: () => void prevented++ });
    assert.equal(prevented, 1);
    assert.equal(log.opened, 1);
  });

  test("the address never comes from the review's own text, and no link without a sound repository", () => {
    const evil = { ...(seenOf() as object), prUrl: "https://evil.example/x" } as never;
    const link = (view: Fake) => view.dessous("a")[0] as unknown as { href?: string; hidden: boolean };
    assert.equal(link(mount({ seen: evil }).view).href, "https://github.com/acme/parade/pull/7");
    assert.equal(link(mount({ repository: "" }).view).hidden, true);
    assert.equal(link(mount({ repository: "a/b/../../evil" }).view).hidden, true);
  });
});

describe("layout of the review (ticket 5304)", () => {
  const css = readFileSync(new URL("../../../src/vue/design-review/design-review.css", import.meta.url), "utf8");
  const rule = (selector: string) => css.split("\n").find((line) => line.startsWith(`${selector} {`)) ?? assert.fail(`no rule ${selector}`);
  test("the body keeps a floor and its row is bounded, so the footer is never drawn over it", () => {
    assert.match(rule(".revue-corps"), /grid-template-rows: minmax\(0, 1fr\)/);
    assert.match(rule(".revue-corps"), /min-height: 400px/);
    assert.match(rule(".revue-vue"), /overflow: hidden/);
    assert.match(rule(".revue-ecrans"), /overflow: auto/);
    assert.match(css, /\.revue-tete, \.revue-pied, \.revue-resultat \{ flex: none; \}/);
  });
  test("the host covers the whole window above the app", () => {
    assert.match(rule("#revue-du-design"), /position: fixed; inset: 0; z-index: 20/);
  });
});

describe("the proof next to its reference", () => {
  const proof = (over: object) => seenOf([{ name: "Voice", note: "n", before: null, after: null, reference: null, sample: null, build: null, ...over }]);

  test("an image next to the reference images: both are shown, and approving waits for both", () => {
    const { view } = mount({ seen: proof({ after: { data: PNG }, reference: { data: PNG } }) });
    assert.deepEqual(shown(view).map((one) => one.dessous("figcaption")[0]?.textContent), ["After", "Reference"]);
    view.dessous("img")[0]?.declencher("load");
    assert.equal(by(view, "Approve and merge").disabled, true, "the reference is still loading");
    loadAll(view);
    assert.equal(by(view, "Approve and merge").disabled, false);
  });

  test("a pair keeps its reference visible on a phone, whichever of before and after is shown", () => {
    const { view } = mount({ phone: true, seen: seenOf([{ name: "Card", note: "n", before: { data: PNG }, after: { data: PNG }, reference: { data: PNG }, sample: null, build: null }]) });
    assert.deepEqual(shown(view).map((one) => one.dessous("figcaption")[0]?.textContent), ["Before", "Reference"]);
    by(view, "After").click();
    assert.deepEqual(shown(view).map((one) => one.dessous("figcaption")[0]?.textContent), ["After", "Reference"]);
  });

  test("an audio sample has a player, and one that cannot be read says so without blocking the answer", () => {
    const { view } = mount({ seen: proof({ sample: { data: "data:audio/mpeg;base64,SUQz" } }) });
    const [player] = view.dessous("audio");
    assert.equal((player as any)?.controls, true);
    assert.equal((player as any)?.src, "data:audio/mpeg;base64,SUQz");
    assert.equal(by(view, "Approve and merge").disabled, false);
    const failed = mount({ seen: proof({ sample: { error: "HTTP 500" } }) });
    assert.deepEqual(failed.view.dessous("audio"), []);
    assert.ok(failed.view.descendants().some((one) => one.textContent === "This audio sample could not be read."));
    assert.equal(by(failed.view, "Approve and merge").disabled, false);
  });

  test("a build is a link to try, shown as text; it is never a script", () => {
    const view = designReview(doc, { project: { name: "parade", accent: "", repository: "acme/parade" }, seen: proof({ build: "https://builds.example/app/42" }) as never, phone: false, send: (async () => ({ sent: true })) as never, retry: () => {}, openPr: () => {}, close: () => {} }) as Fake;
    const link = view.dessous("a").find((one) => one.textContent === "https://builds.example/app/42") ?? assert.fail("no link");
    assert.equal((link as any).href, "https://builds.example/app/42");
    assert.equal((link as any).rel, "noopener noreferrer");
    assert.ok(view.descendants().some((one) => one.textContent === "https://builds.example/app/42"));
  });

  test("a review whose proof is the change alone has no image to wait for: its text and the two answers", async () => {
    const { view, log } = mount({ seen: seenOf([]) });
    assert.equal(by(view, "Approve and merge").disabled, false);
    by(view, "Approve and merge").click();
    await new Promise((done) => setImmediate(done));
    assert.deepEqual(log.sent, [{ decision: "approve", pr: 7, images: IMAGES, change: "none", text: "" }]);
    assert.equal(view.dessous("h2").some((one) => one.textContent === "Change approved"), true);
  });
});

describe("the card opens on the diagram and the question (#6549)", () => {
  const diagram = { before: { parts: [{ id: "a", name: "Reader", files: ["src/read.ts"], change: "changed" }, { id: "c", name: "Old cache", files: ["src/cache.ts"], change: "removed" }, { id: "d", name: "Store", files: [] }], links: [{ from: "a", to: "c" }] }, after: { parts: [{ id: "a", name: "Reader", files: ["src/read.ts"], change: "changed" }, { id: "b", name: "Diagram", files: ["src/diagram.ts"], change: "added" }, { id: "d", name: "Store", files: [] }], links: [{ from: "a", to: "b" }, { from: "a", to: "d" }] }, question: { text: "Is it clear?", why: "The reader draws what it saves.", answers: ["Yes", "Not now"] } };
  const texts = (view: Fake) => view.descendants().filter(onScreen).map((one) => one.textContent);
  const diagrammed = (phone = false) => mount({ seen: { ...(seenOf() as object), diagram }, phone });

  test("it opens on After, with the marks, the question and its answers, and the text hidden", () => {
    const all = texts(diagrammed().view);
    for (const text of ["Before", "After", "Both", "Reader", "Diagram", "+ new", "changed", "Reader → Store", "Is it clear?", "Yes", "Not now"]) assert.ok(all.includes(text), text);
    assert.ok(!all.includes("Old cache"), "Before is not drawn first");
    assert.ok(!all.some((text) => text.includes("src/")), "no file is drawn in the diagram");
    assert.ok(!all.includes("What was asked"), "the full text is not shown first");
    assert.ok(all.includes("Full review"));
  });

  test("the toggle draws Before, with removed parts marked, or both sides; a phone has no Both", () => {
    const { view } = diagrammed();
    by(view, "Before").click();
    assert.ok(texts(view).includes("removed") && texts(view).includes("Old cache"));
    by(view, "Both").click();
    assert.ok(texts(view).includes("Old cache") && texts(view).includes("Diagram"));
    assert.equal(diagrammed(true).view.dessous("button").some((one) => one.textContent === "Both"), false);
  });

  test("the pass's recommended answer comes first and filled, with its one line of why, then the other answers (#6651)", () => {
    const { view } = diagrammed();
    const answers = view.descendants().filter((one) => one.className === "revue-schema-question")[0]?.dessous("button") ?? assert.fail("no answers");
    assert.deepEqual(answers.map((one: Fake) => [one.textContent, one.dataset.bouton]), [["Yes", "recommande"], ["Not now", "secondaire"]]);
    assert.ok(texts(view).includes("Recommended: Yes — The reader draws what it saves."));
  });

  test("Full review shows the text, the files of each box and the images, and goes back to the diagram", () => {
    const { view } = diagrammed();
    by(view, "Full review").click();
    assert.ok(texts(view).includes("What was asked"));
    assert.ok(texts(view).includes("Files of each box"));
    assert.ok(texts(view).includes("Reader: src/read.ts\nOld cache: src/cache.ts\nDiagram: src/diagram.ts"));
    by(view, "Back to the diagram").click();
    assert.ok(!texts(view).includes("What was asked"));
  });

  test("Approve and merge approves once the images are loaded; an answer sends the review back with that answer as the words", async () => {
    const { view, log } = diagrammed();
    assert.equal(by(view, "Approve and merge").disabled, true);
    loadAll(view);
    by(view, "Approve and merge").click();
    await new Promise((done) => setImmediate(done));
    assert.deepEqual(log.sent, [{ decision: "approve", pr: 7, images: IMAGES, change: "none", text: "" }]);
    const other = diagrammed();
    type(other.view, "later");
    by(other.view, "Yes").click();
    await new Promise((done) => setImmediate(done));
    assert.deepEqual(other.log.sent, [{ decision: "send-back", pr: 7, images: IMAGES, change: "none", text: "Yes: later" }]);
  });

  test("no diagram, or one that was refused, shows the text and says why", () => {
    assert.ok(texts(mount().view).some((text) => /^No diagram: .*The pass did not give one\./.test(text)));
    assert.ok(texts(mount().view).includes("What was asked"));
    const refused = mount({ seen: { ...(seenOf() as object), diagram: { invalid: "the diagram is not valid JSON" } } }).view;
    assert.ok(texts(refused).some((text) => /The diagram was refused: the diagram is not valid JSON/.test(text)));
    assert.ok(texts(refused).includes("What was asked"));
  });

  test("Files of each box shows only on a review with a readable diagram, never on a sketches request (#6651)", () => {
    const sketches = { kind: "sketches", request: { kind: "sketches", head: HEAD, images: IMAGES }, question: "Which layout?", issueUrl: "https://github.com/acme/parade/issues/41", sketches: ["A", "B"].map((letter) => ({ letter, name: `Name ${letter}`, reason: "Why", recommended: letter === "A", image: { data: PNG } })) };
    for (const view of [mount({ seen: sketches }).view, mount({ seen: sketches, phone: true }).view, mount().view]) assert.ok(!texts(view).includes("Files of each box"));
  });

  describe("the phone card (#6550)", () => {
    const phoneSeen = { ...(seenOf() as object), diagram };
    const hiddenUp = (one: Fake) => !onScreen(one);
    const find = (view: Fake, text: string) => view.descendants().find((one) => one.textContent === text);

    test("it opens on the After diagram and the question, marked, with the text one tap away", () => {
      const { view } = mount({ seen: phoneSeen, phone: true });
      assert.ok(onScreen(find(view, "Diagram") ?? assert.fail("no Diagram part")));
      assert.ok(onScreen(find(view, "+ new") ?? assert.fail("no + new mark")));
      assert.ok(onScreen(find(view, "Is it clear?") ?? assert.fail("no question")));
      assert.ok(hiddenUp(find(view, "Show the saved cards.") ?? assert.fail("no text")));
      assert.ok(hiddenUp(find(view, "Protected files: app/src/colors.ts") ?? assert.fail("no reasons")));
    });

    test("Before shows the earlier diagram with its own marks, and the diagram answers are the existing gestures", () => {
      const { view, log } = mount({ seen: phoneSeen, phone: true });
      by(view, "Before").click();
      assert.equal(find(view, "Diagram"), undefined);
      assert.ok(onScreen(find(view, "changed") ?? assert.fail("no changed mark")));
      loadAll(view);
      by(view, "Approve and merge").click();
      assert.equal(log.sent.length, 1);
    });

    test("Full review shows the text, Back to the diagram returns to the card", () => {
      const { view } = mount({ seen: phoneSeen, phone: true });
      by(view, "Full review").click();
      assert.ok(onScreen(find(view, "Show the saved cards.") ?? assert.fail("no text")));
      by(view, "Back to the diagram").click();
      assert.ok(hiddenUp(find(view, "Show the saved cards.") ?? assert.fail("no text")));
    });

    test("with no readable diagram the phone shows the text and says why", () => {
      const { view } = mount({ phone: true });
      assert.ok(onScreen(find(view, "Show the saved cards.") ?? assert.fail("no text")));
      assert.ok(texts(view).some((text) => /^No diagram: .*The pass did not give one\./.test(text)));
      assert.ok(hiddenUp(by(view, "Full review")));
    });
  });
});
