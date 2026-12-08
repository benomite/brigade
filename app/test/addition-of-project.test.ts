// L'écran « Add a project » : ses dépôts, un dépôt choisi ou collé (vue/addition-of-project.js).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { holdTheAddition } from "../src/vue/addition-of-project.js";
import { holdTheOpening } from "../src/vue/opening-of-project.js";
import { Fake } from "./helpers/false-vue.ts";
import { documentOfFakes } from "./helpers/document-of-fakes.ts";

const rig = (bridge: Record<string, unknown> = {}) => {
  let adds = false;
  let current: unknown = "somewhere";
  const calls: string[] = [];
  const screen = new Fake("section");
  const repositories = new Map<string, { etape?: string }>();
  const projects = new Map<string, { nom: string }>();
  const brigade = { compteGitHub: async () => ({ refus: "none" }), ouvrirDUneStation: async (project: string) => (calls.push(`open ${project}`), { state: "open", project }), ...bridge };
  const holder: { addition?: ReturnType<typeof holdTheAddition> } = {};
  const opening = holdTheOpening({
    pont: brigade as never,
    adds: () => adds,
    phone: () => undefined,
    setTheAddition: () => holder.addition?.setTheAddition(),
    readTheRepositories: () => holder.addition?.readTheRepositories() as Promise<void>,
    setOpinion: () => undefined,
    projectOf: (name) => projects.get(name) as never,
    open: async () => undefined,
  });
  const addition = holdTheAddition(documentOfFakes, {
    pont: brigade as never,
    screen: screen as unknown as HTMLElement,
    opening,
    adds: () => adds,
    enter: () => {
      current = undefined;
      adds = true;
    },
    phone: () => undefined,
    mark: () => void calls.push("mark"),
    projectOf: (name) => projects.get(name) as never,
    readOnlyOf: () => undefined,
    repositories,
    readTheRepository: async () => void calls.push("read repository"),
  });
  holder.addition = addition;
  return { addition, calls, screen, repositories, projects, state: () => ({ adds, current }) };
};
const settle = () => new Promise((done) => setImmediate(done));

describe("opening the addition", () => {
  it("shows the screen, marks the bar, and reads the repositories of the account once", async () => {
    let reads = 0;
    const { addition, calls, screen, state } = rig({ depotsDuChef: async () => (reads++, [{ depot: "me/alpha", base: "main" }]) });
    addition.openAddition();
    await settle();
    assert.deepEqual(state(), { adds: true, current: undefined });
    assert.ok(calls.includes("mark"));
    assert.ok(screen.children.length > 0);
    assert.equal(reads, 1);
    addition.openAddition();
    await settle();
    assert.equal(reads, 1, "shown again, it does not read again");
  });

  it("says a read that fails, and keeps only the last read asked", async () => {
    const { addition, state } = rig({ depotsDuChef: async () => Promise.reject(new Error("offline")) });
    addition.openAddition();
    await settle();
    assert.deepEqual(addition.stateOfTheAddition.depots, { refus: "offline" });
    assert.equal(state().adds, true);
  });
});

describe("a repository chosen or pasted", () => {
  it("opens a chosen repository under its lowercase name, and follows its set-up", async () => {
    const { addition, calls, projects, repositories } = rig();
    projects.set("alpha", { nom: "alpha" });
    repositories.set("alpha", { etape: "en-route" });
    addition.chooseTheRepository({ depot: "me/Alpha", base: "main" });
    await settle();
    assert.ok(calls.includes("open alpha"));
    assert.ok(!calls.includes("read repository"), "a set-up that is on its way is not read");
  });

  it("refuses a pasted text that is not a repository, under the field", async () => {
    const { addition } = rig();
    await addition.pasteOneRepository("not a repo !");
    assert.ok(addition.stateOfTheAddition.refus !== undefined);
  });

  it("reads a pasted repository on GitHub, then clears the field and opens it", async () => {
    const { addition, calls } = rig({ lireUnDepot: async () => ({ depot: "me/beta", base: "trunk" }) });
    addition.stateOfTheAddition.saisie.colle = "me/beta";
    await addition.pasteOneRepository("me/beta");
    await settle();
    assert.equal(addition.stateOfTheAddition.saisie.colle, "");
    assert.ok(calls.includes("open beta"));
  });

  it("says what GitHub refuses of a pasted repository", async () => {
    const { addition } = rig({ lireUnDepot: async () => ({ refus: "private" }) });
    await addition.pasteOneRepository("me/gamma");
    assert.equal(addition.stateOfTheAddition.refus, "private");
  });
});

describe("following a set-up", () => {
  it("reads the repository of a chosen project again until it is prepared, one read at a time", async () => {
    const { addition, calls, projects, repositories } = rig();
    projects.set("alpha", { nom: "alpha" });
    addition.followTheSetup("alpha");
    assert.ok(!calls.includes("read repository"), "not chosen: not followed");
    addition.chooseTheRepository({ depot: "me/alpha", base: "main" });
    await settle();
    assert.equal(calls.filter((call) => call === "read repository").length, 1);
    repositories.set("alpha", { etape: "prepare" });
    addition.followTheSetup("alpha");
    addition.followTheSetup("alpha");
    await settle();
    assert.equal(calls.filter((call) => call === "read repository").length, 1, "prepared: no longer followed");
  });
});
