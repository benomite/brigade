// L'accueil : ses projets, sa tête, sa question (vue/home-of-projects.js).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { holdTheHome, colorOfTheHome } from "../src/vue/home-of-projects.js";
import { setBlockOfProjects } from "../src/vue/home/projects/ProjectsBlock.js";
import { Fake } from "./helpers/false-vue.ts";
import { documentOfFakes } from "./helpers/document-of-fakes.ts";
import { KITCHEN_STOPPED, START_IT_AGAIN } from "../src/vue/components/kitchen-stopped/kitchen-stopped.js";
import { holdTheDemo } from "../src/vue/demo/demo.js";

type Row = { nom: string; couleurs?: { accent?: string; onglet?: string }; ici?: true; sansStation?: true; cuisineArretee?: string };
const rig = ({ projets = [] as Row[], phone = undefined as unknown, home = undefined as unknown, demo = (() => undefined) as (doc: never, noProject: boolean, stopped: { why: string } | undefined) => unknown, brigade = {} as unknown } = {}) => {
  const calls: string[] = [];
  const headOfTheHome = new Fake("section");
  const projectsOfTheHome = new Fake("section");
  const blockOfProjects = setBlockOfProjects(documentOfFakes, projectsOfTheHome as never) as unknown as Fake;
  const heldOnes = new Map<string, never>();
  const { setHome, accountOfTodo } = holdTheHome(documentOfFakes, {
    brigade: brigade as never,
    draftsOfLooks: new Map(),
    homeSeen: () => home as never,
    configuration: () => ({ projets }) as never,
    heldOnes,
    outsideLines: new Map(),
    stale: new Map(),
    stationsViews: () => undefined,
    phoneSeen: () => phone as never,
    serverOf: () => undefined,
    narrow: () => false,
    theCardsOfChef: () => [],
    answerAtTheCard: () => undefined,
    openIssue: () => undefined,
    open: (project) => void calls.push(`open ${project.nom}`),
    openAddition: () => void calls.push("addition"),
    demo: demo as never,
    restartTheKitchen: () => void calls.push("restart"),
    pill: () => new Fake("span") as never,
    ask: () => undefined,
    mark: () => undefined,
    renderTheQuestion: () => void calls.push("question"),
    forgetThePhone: () => undefined,
    headOfTheHome: headOfTheHome as never,
    projectsOfTheHome: projectsOfTheHome as never,
    blockOfProjects: blockOfProjects as never,
  });
  return { setHome, accountOfTodo, calls, headOfTheHome, projectsOfTheHome, blockOfProjects, heldOnes };
};

describe("the colour of a project on the home", () => {
  it("is its accent, else its tab, else nothing", () => {
    assert.deepEqual(colorOfTheHome({ couleurs: { accent: "#111", onglet: "#222" } } as never), { couleur: "#111" });
    assert.deepEqual(colorOfTheHome({ couleurs: { onglet: "#222" } } as never), { couleur: "#222" });
    assert.deepEqual(colorOfTheHome({} as never), {});
  });
});

describe("the home", () => {
  it("says there is no project yet, offers the addition, and redraws the question", () => {
    const { setHome, projectsOfTheHome, calls } = rig();
    setHome();
    assert.match(projectsOfTheHome.textContent, /“\+” in the bar adds one/);
    assert.deepEqual(calls, ["question"]);
  });

  it("says a phone without projects adds none itself", () => {
    const { setHome, projectsOfTheHome } = rig({ phone: { liste: [] } });
    setHome();
    assert.match(projectsOfTheHome.textContent, /added from a computer/);
  });

  it("shows one line per project, waiting for its first read", () => {
    const { setHome, projectsOfTheHome } = rig({ projets: [{ nom: "alpha" }, { nom: "beta" }] });
    setHome();
    const text = projectsOfTheHome.textContent;
    assert.match(text, /alpha/);
    assert.match(text, /beta/);
    assert.match(text, /first read in progress…/);
  });

  it("takes the line the main process says for a project", () => {
    const { setHome, projectsOfTheHome } = rig({ projets: [{ nom: "alpha" }], home: { projets: [{ nom: "alpha", ton: "vert", dit: "cooking 2 tickets", survol: "", attend: 0 }], stations: [] } });
    setHome();
    assert.match(projectsOfTheHome.textContent, /alpha/);
  });
});

// #5638 : la cuisine de cet ordinateur arrêtée n'est jamais dite « idle ».
const IDLE = { nom: "brigade-demo", ton: "vert", dit: "nothing cooking, nothing waits for you", survol: "" };
const buttonOf = (root: Fake, label: string) => root.dessous("button").find(({ textContent }) => textContent === label);
describe("this computer's kitchen, stopped", () => {
  for (const [said, row] of [["while the app still starts it again", { sansStation: true }], ["once the app gave up", { sansStation: true, cuisineArretee: "this computer's kitchen is stopped — ENOENT" }]] as const) {
    it(`${said}, a project it cooks reads "kitchen stopped", never idle, and the home says so with Start it again`, () => {
      const { setHome, projectsOfTheHome, headOfTheHome, calls } = rig({ projets: [{ nom: "brigade-demo", ici: true, ...row }], home: { projets: [IDLE] } });
      setHome();
      assert.match(projectsOfTheHome.textContent, /kitchen stopped/);
      assert.doesNotMatch(projectsOfTheHome.textContent, /idle|nothing waits for you/);
      assert.match(headOfTheHome.textContent, new RegExp(KITCHEN_STOPPED));
      (buttonOf(headOfTheHome, START_IT_AGAIN) ?? assert.fail("no Start it again on the home")).click();
      assert.deepEqual(calls.filter((call) => call === "restart"), ["restart"]);
    });
  }

  it("a running kitchen says nothing of it, and a project cooked elsewhere is not told stopped", () => {
    const { setHome, projectsOfTheHome, headOfTheHome } = rig({ projets: [{ nom: "brigade-demo", ici: true }, { nom: "other", sansStation: true }], home: { projets: [IDLE, { ...IDLE, nom: "other" }] } });
    setHome();
    assert.doesNotMatch(projectsOfTheHome.textContent, /kitchen stopped/);
    assert.equal(buttonOf(headOfTheHome, START_IT_AGAIN), undefined);
  });

  it("under the demo's Queued step, the demo card says the kitchen is stopped, with Start it again, once on the home", async () => {
    const restarts: string[] = [];
    const bridge = { creerLaDemo: async () => ({ state: "ready", repository: "newbie/brigade-demo", issue: { url: "https://github.com/newbie/brigade-demo/issues/1" } }), suivreLaDemo: async () => ({ state: "followed", step: "queued" }), relancerLaStation: async () => void restarts.push("restart") };
    const theDemo = holdTheDemo({ pont: bridge as never, render: () => {}, openAddition: () => {}, every: () => undefined, stop: () => {} });
    const offer = theDemo.see(documentOfFakes as never, true, undefined) as unknown as Fake;
    (buttonOf(offer, "Create the demo") ?? assert.fail("no offer")).click();
    await new Promise((resolve) => setImmediate(resolve));
    const { setHome, headOfTheHome } = rig({ projets: [{ nom: "brigade-demo", ici: true, sansStation: true, cuisineArretee: "this computer's kitchen is stopped — ENOENT" }], home: { projets: [IDLE] }, demo: theDemo.see as never });
    setHome();
    const card = headOfTheHome.children.find(({ className }) => className === "demo carte") ?? assert.fail("no demo card");
    assert.match(card.textContent, /Queued/);
    assert.match(card.textContent, new RegExp(KITCHEN_STOPPED));
    assert.equal(headOfTheHome.dessous("button").filter(({ textContent }) => textContent === START_IT_AGAIN).length, 1);
    (buttonOf(card, START_IT_AGAIN) ?? assert.fail("no Start it again in the demo")).click();
    assert.deepEqual(restarts, ["restart"]);
  });
});

describe("the TODO count of a project", () => {
  it("is nothing while its rail is not read", () => {
    const { accountOfTodo } = rig();
    assert.equal(accountOfTodo("alpha"), undefined);
  });
});

describe("the cards to look at on the home", () => {
  it("name their project in the summary, which stays visible while folded", () => {
    const { setHome, headOfTheHome, heldOnes } = rig({ projets: [{ nom: "alpha" }], brigade: { readLook: async () => ({ refused: "unread" }) } });
    const card = { ticket: 41, titre: "Recolor", url: "https://github.com/a/b/issues/41", pr: 70, prUrl: "https://github.com/a/b/pull/70", hash: "a".repeat(64), images: [] };
    heldOnes.set("alpha", { tableau: { rail: { colonnes: [] }, compteurs: [], toLookAt: [card] } } as never);
    setHome();
    const summaries = [headOfTheHome, ...headOfTheHome.descendants()].filter((one) => one.balise === "summary");
    assert.equal(summaries.length, 1);
    assert.match(summaries[0]!.textContent, /^alpha — 1 screen change merged/);
    assert.equal(summaries[0]!.parentElement?.children[0], summaries[0]);
  });
});
