// L'accueil : ses projets, sa tête, sa question (vue/home-of-projects.js).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { holdTheHome, colorOfTheHome } from "../src/vue/home-of-projects.js";
import { setBlockOfProjects } from "../src/vue/home/projects/ProjectsBlock.js";
import { Fake } from "./helpers/false-vue.ts";
import { documentOfFakes } from "./helpers/document-of-fakes.ts";

const rig = ({ projets = [] as { nom: string; couleurs?: { accent?: string; onglet?: string } }[], phone = undefined as unknown, home = undefined as unknown } = {}) => {
  const calls: string[] = [];
  const headOfTheHome = new Fake("section");
  const projectsOfTheHome = new Fake("section");
  const blockOfProjects = setBlockOfProjects(documentOfFakes, projectsOfTheHome as never) as unknown as Fake;
  const heldOnes = new Map<string, never>();
  const { setHome, accountOfTodo } = holdTheHome(documentOfFakes, {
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
    demo: () => undefined,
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

describe("the TODO count of a project", () => {
  it("is nothing while its rail is not read", () => {
    const { accountOfTodo } = rig();
    assert.equal(accountOfTodo("alpha"), undefined);
  });
});
