// Le premier lancement : l'ouverture d'un dépôt et la connexion à GitHub (vue/opening-of-project.js).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { holdTheOpening } from "../src/vue/opening-of-project.js";

const rig = (answers: Record<string, unknown> = {}) => {
  const heard: Record<string, (...args: any[]) => void> = {};
  const calls: string[] = [];
  const opened: string[] = [];
  let adds = true;
  const brigade = {
    ouvrirDUneStation: async (project: string, repository: string, ...base: string[]) => (calls.push(`open ${project} ${repository} ${base.join(",")}`), answers.ouvrir ?? { state: "open", project }),
    seConnecterAGitHub: async () => answers.connexion ?? { connecte: true },
    compteGitHub: async () => ({ refus: "none" }),
    surOuverture: (listener: never) => void (heard.ouverture = listener),
    surConnexionGitHub: (listener: never) => void (heard.connexion = listener),
  };
  const projects = new Map<string, { nom: string }>();
  const opening = holdTheOpening({
    pont: brigade as never,
    adds: () => adds,
    phone: () => undefined,
    setTheAddition: () => void calls.push("draw"),
    readTheRepositories: async () => void calls.push("read repositories"),
    setOpinion: (said) => void calls.push(`opinion ${said.titre}`),
    projectOf: (name) => projects.get(name) as never,
    open: async (project) => void opened.push(project.nom),
  });
  return { opening, calls, opened, heard, projects, leave: () => (adds = false) };
};

describe("opening a repository from a station", () => {
  it("draws the screen at each step, and opens the project already in the file", async () => {
    const { opening, calls, opened, projects } = rig();
    projects.set("alpha", { nom: "alpha" });
    await opening.openOfAStation("", "alpha", "me/alpha", "main");
    assert.deepEqual(calls, ["draw", "open alpha me/alpha main"]);
    assert.deepEqual(opened, ["alpha"]);
    assert.equal(opening.first.ouverture, undefined);
  });

  it("keeps the opened project for the file that has not given it yet, once", async () => {
    const { opening, calls, opened } = rig();
    await opening.openOfAStation("", "beta", "me/beta");
    assert.deepEqual(opened, []);
    assert.equal(calls.at(-1), "draw");
    assert.equal(opening.takeTheOpened(() => undefined), undefined, "not given yet: it stays");
    const found = { nom: "beta" };
    assert.equal(opening.takeTheOpened(() => found as never), found);
    assert.equal(opening.takeTheOpened(() => found as never), undefined, "given once");
  });

  it("says why it failed, and keeps the failure on the screen", async () => {
    const { opening } = rig({ ouvrir: { state: "failed", project: "alpha", repository: "me/alpha", cause: "unknown", reason: "nope" } });
    await opening.openOfAStation("", "alpha", "me/alpha");
    assert.equal(opening.first.ouverture?.echec?.reason, "nope");
  });

  it("says the clone it made", async () => {
    const { opening, calls } = rig({ ouvrir: { state: "open", project: "alpha", cloned: true, folder: "/x/alpha" } });
    await opening.openOfAStation("", "alpha", "me/alpha");
    assert.ok(calls.some((call) => call.startsWith("opinion ")));
  });

  it("follows the steps the main process reports for its repository only", async () => {
    const { opening, calls, heard } = rig({ ouvrir: { state: "failed", project: "p", repository: "r", cause: "x", reason: "y" } });
    opening.first.ouverture = { station: "", projet: "alpha", depot: "me/alpha" };
    heard.ouverture?.("me/other", "clone");
    assert.equal(opening.first.ouverture.etape, undefined);
    heard.ouverture?.("me/alpha", "clone");
    assert.equal(opening.first.ouverture.etape, "clone");
    assert.equal(calls.at(-1), "draw");
  });
});

describe("connecting to GitHub", () => {
  it("reads the account again when connected, and restarts the opening that the sign-in held back", async () => {
    const { opening, calls, heard } = rig({ ouvrir: { state: "failed", project: "alpha", repository: "me/alpha", cause: "sign-in-required", reason: "sign in" } });
    await opening.openOfAStation("st", "alpha", "me/alpha", "main");
    calls.length = 0;
    heard.connexion?.({ connecte: true });
    await new Promise((done) => setImmediate(done));
    assert.ok(calls.includes("read repositories"), "the screen of addition reads its repositories again");
    assert.ok(calls.includes("open alpha me/alpha main"), "the held opening restarts");
  });

  it("shows a refusal of the sign-in on the screen", () => {
    const { opening, heard } = rig();
    heard.connexion?.({ refus: "no" });
    assert.deepEqual(opening.first.connexion, { refus: "no" });
  });
});
