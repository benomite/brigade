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
const rig = ({ projets = [] as Row[], phone = undefined as unknown, home = undefined as unknown, narrow = false, demo = (() => undefined) as (doc: never, noProject: boolean, stopped: { why: string } | undefined) => unknown, brigade = {} as unknown } = {}) => {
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
    narrow: () => narrow,
    stateOfTheCard: () => ({ etape: "repos" }),
    answerAtTheCard: (project, ticket, answer) => void calls.push(`answer ${project.nom}#${ticket}: ${JSON.stringify(answer)}`),
    foldsOfTodo: new Map(),
    openCard: (project, card) => void calls.push(`card ${project.nom}#${card.ticket}`),
    openDesign: (project, ticket) => void calls.push(`design ${project.nom}#${ticket}`),
    open: (project) => void calls.push(`open ${project.nom}`),
    openAddition: () => void calls.push("addition"),
    demo: demo as never,
    restartTheKitchen: () => void calls.push("restart"),
    pill: () => new Fake("span") as never,
    ask: (one) => void calls.push(`ask ${one.projet}#${one.ticket}`),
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
    const card = { ticket: 41, titre: "Recolor", url: "https://github.com/a/b/issues/41", pr: 70, prUrl: "https://github.com/a/b/pull/70", hash: "a".repeat(64), said: "To look at: PR #70 merged", images: [] };
    heldOnes.set("alpha", { tableau: { rail: { colonnes: [] }, compteurs: [], toLookAt: [card] } } as never);
    setHome();
    const summaries = [headOfTheHome, ...headOfTheHome.descendants()].filter((one) => one.balise === "summary");
    assert.equal(summaries.length, 1);
    assert.match(summaries[0]!.textContent, /^alpha — 1 change merged/);
    assert.equal(summaries[0]!.parentElement?.children[0], summaries[0]);
  });
});

// #6432: the home lists every TODO card of every project, as at the top of the project, and its rows never contradict its head.
const asking = (ticket: number, question: string, extra: object = {}) => ({ ticket, titre: `Ticket ${ticket}`, parque: { chef: true, qui: "the chef", quoi: question, jusqua: null }, todo: { sorte: "product-question", question, choix: [{ texte: "Yes" }, { texte: "No" }], recommandation: { rang: 2 }, prixDuTexte: "" }, ...extra });
const read = (cooks: number, cards: object[], extra: object = {}) => ({ tableau: { haut: { ligne: { cooks, readAt: 1 } }, compteurs: [], rail: { colonnes: [{ nom: "On the rail", ton: "gris", compte: String(cards.length), cartes: cards }] }, ...extra } }) as never;
const entries = (root: Fake) => root.descendants().filter(({ className }) => className === "entree-du-todo");
const named = (root: Fake, label: string) => root.dessous("button").find(({ textContent }) => textContent === label) ?? assert.fail(`no ${label}`);

describe("what awaits the chef on the home (#6432)", () => {
  it("lists every TODO card of every project, each with its project, its ticket, its question and its buttons, all unfolded", () => {
    const { setHome, headOfTheHome, heldOnes, calls } = rig({ projets: [{ nom: "alpha", couleurs: { accent: "#111" } }, { nom: "beta" }] });
    heldOnes.set("alpha", read(1, [asking(3, "Which format?"), asking(4, "Ship it?")]));
    heldOnes.set("beta", read(0, [asking(7, "Keep the old page?")]));
    setHome();
    const blocks = headOfTheHome.children.filter(({ className }) => className === "todo-de-l-accueil");
    assert.deepEqual(blocks.map(({ ariaLabel }) => ariaLabel), ["What awaits you on alpha", "What awaits you on beta"]);
    assert.match(blocks[0]!.children[0]!.textContent, /^alpha$/);
    assert.deepEqual(entries(headOfTheHome).map(({ dataset }) => dataset.ticket), ["3", "4", "7"]);
    assert.match(entries(blocks[1]!)[0]!.textContent, /#7 Ticket 7.*Keep the old page\?.*Yes.*No/);
    assert.equal("autres" in blocks[0]!.children[1]!.dataset, true, "the second card of alpha is unfolded, not hidden under a line");
    named(entries(blocks[1]!)[0]!, "Yes").click();
    assert.deepEqual(calls.filter((call) => call.startsWith("answer")), ['answer beta#7: {"question":"Keep the old page?","choix":1}']);
    assert.match(headOfTheHome.textContent, /3 tickets need a human/);
  });

  it("a card's number opens the project and its sheet; on a narrow window it opens full screen; a design review opens its view", () => {
    const wide = rig({ projets: [{ nom: "alpha" }] });
    wide.heldOnes.set("alpha", read(0, [asking(3, "Which format?"), asking(5, "", { todo: { sorte: "design", question: null, choix: [], design: "review", prixDuTexte: "" } })]));
    wide.setHome();
    named(wide.headOfTheHome, "#3 Ticket 3").click();
    named(wide.headOfTheHome, "#5 Ticket 5").click();
    assert.deepEqual(wide.calls.filter((call) => /^(card|design|ask)/.test(call)), ["card alpha#3", "design alpha#5"]);
    const narrow = rig({ projets: [{ nom: "alpha" }], narrow: true });
    narrow.heldOnes.set("alpha", read(0, [asking(3, "Which format?")]));
    narrow.setHome();
    named(narrow.headOfTheHome, "#3 Ticket 3").click();
    assert.deepEqual(narrow.calls.filter((call) => /^(card|ask)/.test(call)), ["ask alpha#3"]);
  });

  it("a project read only shows its cards without a button", () => {
    const { setHome, headOfTheHome, heldOnes } = rig({ projets: [{ nom: "alpha" }] });
    heldOnes.set("alpha", read(0, [asking(3, "Which format?")], { lectureSeule: "you cannot write to it" }));
    setHome();
    assert.match(entries(headOfTheHome)[0]!.textContent, /Which format\?/);
    assert.equal(entries(headOfTheHome)[0]!.dessous("button").some(({ textContent }) => textContent === "Yes"), false);
  });

  it("with nothing waiting anywhere, one line says so and no TODO is drawn", () => {
    const { setHome, headOfTheHome, heldOnes } = rig({ projets: [{ nom: "alpha" }, { nom: "beta" }] });
    heldOnes.set("alpha", read(1, []));
    heldOnes.set("beta", read(0, []));
    setHome();
    assert.deepEqual(headOfTheHome.children.map(({ textContent }) => textContent), ["1 cook at work on 1 project", "No ticket needs a human"]);
  });
});

describe("the rows and the head of the home never contradict (#6432)", () => {
  const rowOf = (root: Fake, name: string) => root.children.find(({ ariaLabel }) => ariaLabel?.startsWith(`${name} — `)) ?? assert.fail(`no row ${name}`);
  it("a project with a cook at work is not idle, whether the main process has not told its row yet or told it quiet", () => {
    const quiet = { nom: "beta", ton: "vert", dit: "nothing cooking, nothing waits for you", survol: "" };
    const { setHome, headOfTheHome, projectsOfTheHome, heldOnes } = rig({ projets: [{ nom: "alpha" }, { nom: "beta" }, { nom: "gamma" }], home: { projets: [quiet, { ...quiet, nom: "gamma" }] } });
    heldOnes.set("alpha", read(1, [asking(3, "Which format?")]));
    heldOnes.set("beta", read(2, []));
    heldOnes.set("gamma", read(0, []));
    setHome();
    assert.equal(headOfTheHome.children[0]?.textContent, "3 cooks at work on 2 projects");
    assert.match(rowOf(projectsOfTheHome, "alpha").ariaLabel ?? "", /^alpha — waiting for the chef/);
    assert.match(rowOf(projectsOfTheHome, "alpha").textContent, /1 decision awaits you · 1 cooking/);
    assert.doesNotMatch(rowOf(projectsOfTheHome, "alpha").textContent, /first read in progress/);
    assert.match(rowOf(projectsOfTheHome, "beta").ariaLabel ?? "", /^beta — cooking/);
    assert.match(rowOf(projectsOfTheHome, "beta").textContent, /2 cooking/);
    assert.match(rowOf(projectsOfTheHome, "gamma").ariaLabel ?? "", /^gamma — idle/);
  });

  it("the count next to a project says what it counts", () => {
    const { setHome, projectsOfTheHome, heldOnes } = rig({ projets: [{ nom: "alpha" }] });
    heldOnes.set("alpha", read(0, [asking(3, "Which format?"), asking(4, "Ship it?")]));
    setHome();
    const count = projectsOfTheHome.descendants().find(({ className }) => className === "attend") ?? assert.fail("no count");
    assert.equal(count.textContent, "2 awaiting you");
  });
});
