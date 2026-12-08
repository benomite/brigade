// The gestures of the sheet (vue/card-actions-view.js): laid from what the main process read, one button each.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readActions, renderCardActions } from "../src/vue/card-actions-view.js";
import { Fake } from "./helpers/false-vue.ts";

const project = { nom: "p" } as never;
const one = { ticket: 5, ouvrable: true, attendu: false } as never;

const make = (bridge: Record<string, unknown> = {}, open = true) => {
  const opened: string[] = [];
  let renders = 0;
  const env = {
    document: { createElement: (tag: string) => new Fake(tag) } as never,
    brigade: bridge,
    block: (tag: string, text: string) => { const el = new Fake(tag); el.append(text); return el as never; },
    actions: new Map(),
    issues: new Map(),
    refusals: new Map(),
    isOpen: () => open,
    render: () => void renders++,
    openIssue: (_: unknown, ticket: number) => void opened.push(`issue ${ticket}`),
    openPr: (_: unknown, ticket: number) => void opened.push(`pr ${ticket}`),
    ask: (ticket: number) => void opened.push(`ask ${ticket}`),
  };
  return { env, opened, renders: () => renders };
};

describe("card actions view", () => {
  it("says the gestures are being read until they arrive, and why when they could not be", () => {
    const { env } = make();
    assert.match((renderCardActions(env, project, one) as unknown as Fake).textContent, /what can be done/);
    env.actions.set("p#5", { sans: "offline" });
    assert.match((renderCardActions(env, project, one) as unknown as Fake).textContent, /Actions not reached/);
  });
  it("lays one line per gesture except the second, whose way is the conversation field", () => {
    const { env } = make();
    env.actions.set("p#5", [{ id: "issue", libelle: "Open issue", prix: "" }, { id: "second", libelle: "Ask the second", prix: "" }, { id: "pr", libelle: "Open PR", prix: "" }]);
    const section = renderCardActions(env, project, one) as unknown as Fake;
    const list = section.children[0] as Fake;
    assert.deepEqual(list.children.map((line) => (line as Fake).dataset.geste), ["issue", "pr"]);
    assert.equal(section.ariaLabel, "what you can do on #5");
  });
  it("a click opens the issue or the PR; a gesture on its way disables the buttons and says so", () => {
    const { env, opened } = make();
    env.actions.set("p#5", [{ id: "issue", libelle: "Open issue", prix: "" }, { id: "pr", libelle: "Open PR", prix: "" }]);
    const list = (renderCardActions(env, project, one) as unknown as Fake).children[0] as Fake;
    const buttons = list.children.map((line) => ((line as Fake).children[0] as Fake).children[0] as Fake);
    buttons[0]!.declencher("click");
    buttons[1]!.declencher("click");
    assert.deepEqual(opened, ["issue 5", "pr 5"]);
    env.issues.set("p#5", { envoi: "Open issue" });
    const busy = renderCardActions(env, project, one) as unknown as Fake;
    assert.match(busy.textContent, /sent, waiting for the answer/);
    const first = (((busy.children[0] as Fake).children[0] as Fake).children[0] as Fake).children[0] as Fake;
    assert.equal(first.disabled, true);
  });
  it("shows the refusal of the last gesture", () => {
    const { env } = make();
    env.actions.set("p#5", []);
    env.refusals.set("p#5", { dit: "Not sent", detail: "the bridge is down" });
    assert.match((renderCardActions(env, project, one) as unknown as Fake).textContent, /Not sent/);
  });
  it("reads the gestures into the map and redraws, but lays nothing when the sheet moved on or the read failed", async () => {
    const asked: unknown[] = [];
    const { env, renders } = make({ gestesDeFiche: async (card: unknown) => (asked.push(card), [{ id: "issue", libelle: "x", prix: "" }]) });
    await readActions(env, project, one);
    assert.deepEqual(asked, [{ ticket: 5, ouvrable: true, attendu: false }]);
    assert.equal((env.actions.get("p#5") as unknown[]).length, 1);
    assert.equal(renders(), 1);
    const failing = make({ gestesDeFiche: async () => Promise.reject(new Error("down")) });
    await readActions(failing.env, project, one);
    assert.deepEqual(failing.env.actions.get("p#5"), { sans: "what can be done was not read: down" });
    const moved = make({ gestesDeFiche: async () => [] }, false);
    await readActions(moved.env, project, one);
    assert.equal(moved.env.actions.has("p#5"), false);
  });
});
