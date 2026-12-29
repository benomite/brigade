// @ts-check
import { setTheListGitHub } from "../connection-github/connection-github.js";
import { tidyTheRail } from "../todo/todo.js";
import { buttonOfAddition, stateOfTheLine, linesOfProjects, nowOfTheLine } from "./projects/projects.js";
import { setAddition } from "./projects/ProjectsBlock.js";
import { setTheLooks } from "../todo/look.js";
import { lineOfReading, nameOf, notRead, readingOf, setTheHead } from "./home.js";
import { setTheTodo, whatAwaitingYou } from "../kitchen/kitchen.js";
import { NOT_STILL } from "../lexicon/lexicon.js";
import { STOPPED_ROW, kitchenStopped, setKitchenStopped, stoppedHere } from "../components/kitchen-stopped/kitchen-stopped.js";
import { chipsOf, servicesOf, usesGitLab } from "../add-project/services.js";

/** @typedef {import("../../bar.ts").Shown["projets"][number]} Project */

/** @param {Document} document @param {string} balise @param {string} text */
const block = (document, balise, text) => {
  const created = document.createElement(balise);
  created.textContent = text;
  return created;
};

/** @param {Project} project */
export const colorOfTheHome = ({ couleurs }) => (couleurs?.accent ?? couleurs?.onglet) === undefined ? {} : { couleur: couleurs?.accent ?? couleurs?.onglet };

/**
 * @typedef {{
 *   homeSeen: () => import("../../home.ts").Home | undefined,
 *   configuration: () => import("../../bar.ts").Shown,
 *   heldOnes: Map<string, import("../../facts.ts").Drawable>,
 *   outsideLines: Map<string, string>,
 *   stale: Map<string, unknown>,
 *   stationsViews: () => import("../../stations/stations.ts").SeenOfStations | undefined,
 *   phoneSeen: () => import("../bridge.d.ts").Phone | undefined,
 *   serverOf: (project: Project) => { nom: string } | undefined,
 *   narrow: () => boolean,
 *   stateOfTheCard: (project: Project, ticket: number, todo: import("../../card-todo.ts").CardOfTodo) => import("../components/card-todo/card-todo.js").State,
 *   answerAtTheCard: (project: Project, ticket: number, answer: import("../../card-todo.ts").Answer) => unknown,
 *   foldsOfTodo: Map<string, { answered: Map<number, string>, later: Set<number> }>,
 *   openCard: (project: Project, card: import("../../facts.ts").Card) => unknown,
 *   openDesign: (project: Project, ticket: number) => unknown,
 *   open: (project: Project) => unknown,
 *   brigade: import("../bridge.d.ts").Bridge,
 *   draftsOfLooks: Map<string, string>,
 *   openAddition: () => void,
 *   demo: (doc: Document, noProject: boolean, stopped: { why: string } | undefined) => HTMLElement | undefined,
 *   restartTheKitchen: () => void,
 *   pill: (word: string, your: string | undefined) => HTMLElement,
 *   ask: (one: any) => void,
 *   mark: () => void,
 *   renderTheQuestion: () => void,
 *   forgetThePhone: () => unknown,
 *   headOfTheHome: HTMLElement,
 *   projectsOfTheHome: HTMLElement,
 *   blockOfProjects: HTMLElement,
 * }} EnvOfTheHome
 */

/** @param {{ tickets?: string, code?: string }} project */
const chipsOfTheProject = (project) => {
  const services = servicesOf({ ticketStore: project.tickets, codeHost: project.code });
  return usesGitLab(services) ? { puces: chipsOf(services) } : {};
};

/** @type {Set<string>} */
const looksUnfolded = new Set();

/** @param {Document} document @param {EnvOfTheHome} env */
function looksOfProjects(document, env) {
  return env.configuration().projets.flatMap((project) => {
    const held = env.heldOnes.get(project.nom);
    if (held === undefined || !("tableau" in held) || held.tableau.lectureSeule !== undefined) return [];
    const looks = setTheLooks(document, { cartes: held.tableau.toLookAt ?? [], projet: project.nom, lire: (ticket) => env.brigade.readLook(project.nom, ticket), ecarter: (ticket) => env.brigade.dismissLook(project.nom, ticket), remarquer: (ticket, remark) => env.brigade.remarkOnLook(project.nom, ticket, remark), brouillons: env.draftsOfLooks, deplie: looksUnfolded.has(project.nom), deplier: (opened) => void (opened ? looksUnfolded.add(project.nom) : looksUnfolded.delete(project.nom)), telephone: env.narrow() });
    if (looks === undefined) return [];
    const [summary] = looks.querySelectorAll("summary");
    if (summary !== undefined) summary.textContent = `${project.nom} — ${summary.textContent}`;
    return [looks];
  });
}

/** @type {Set<string>} */
const todosFolded = new Set();

/** @param {Document} document @param {EnvOfTheHome} env */
function todosOfProjects(document, env) {
  return env.configuration().projets.flatMap((project) => {
    const held = env.heldOnes.get(project.nom);
    if (held === undefined || !("tableau" in held)) return [];
    /** @param {import("../../facts.ts").Card} card */
    const open = (card) => {
      if (card.todo?.design !== undefined) return void env.openDesign(project, card.ticket);
      if (!env.narrow() || card.todo === undefined) return void env.openCard(project, card);
      env.ask({ projet: project.nom, ticket: card.ticket, todo: card.todo });
      env.mark();
    };
    const folds = env.foldsOfTodo.get(project.nom) ?? env.foldsOfTodo.set(project.nom, { answered: new Map(), later: new Set() }).get(project.nom);
    const todo = setTheTodo(document, {
      cartes: whatAwaitingYou(tidyTheRail(held.tableau.rail.colonnes).colonnes),
      ouvrir: open,
      ...(held.tableau.lectureSeule === undefined ? { gestes: { etat: (ticket, card) => env.stateOfTheCard(project, ticket, card), jouer: (ticket, _kind, answer) => void (answer === undefined ? undefined : env.answerAtTheCard(project, ticket, answer)) } } : {}),
      deplie: { get ouvert() { return !todosFolded.has(project.nom); }, set ouvert(yes) { void (yes ? todosFolded.delete(project.nom) : todosFolded.add(project.nom)); } },
      ...folds,
    });
    if (todo === undefined) return [];
    const block = Object.assign(document.createElement("section"), { className: "todo-de-l-accueil", ariaLabel: `What awaits you on ${project.nom}` });
    block.append(nameOf(document, project.nom, colorOfTheHome(project).couleur), todo);
    return [block];
  });
}

/** @param {Document} document @param {EnvOfTheHome} env */
export function holdTheHome(document, env) {
  const { heldOnes } = env;
  /** @param {string} name @returns {number | undefined} */
  function accountOfTodo(name) {
    const held = heldOnes.get(name);
    if (held === undefined || !("tableau" in held)) return undefined;
    const { compte: account } = tidyTheRail(held.tableau.rail.colonnes);
    return account === "?" ? undefined : Number(account);
  }

  function setHome() {
    const lines = new Map((env.homeSeen()?.projets ?? []).map((line) => [line.nom, line]));
    const actionsOfBlock = { ouvrir: (/** @type {string} */ name) => {
        const project = env.configuration().projets.find((oneOf) => oneOf.nom === name);
        if (project !== undefined) void env.open(project);
      }, ajouter: env.openAddition, pastille: env.pill };
    const readings = new Map(env.configuration().projets.map((project) => [project.nom, readingOf(env.heldOnes.get(project.nom), env.outsideLines.has(project.nom) || env.stale.has(project.nom))]));
    const awaitingOf = new Map(env.configuration().projets.map((project) => [project.nom, accountOfTodo(project.nom) ?? lines.get(project.nom)?.attend ?? 0]));
    const ofProjects = linesOfProjects(
      document,
      env.configuration().projets.map((project) => {
        /** @type {import("../../home.ts").LineOfProject} */
        const expected = { nom: project.nom, ton: "gris", dit: "first read in progress…", survol: "" };
        const told = lines.get(project.nom);
        const reading = readings.get(project.nom) ?? { kind: "waiting" };
        const ofReading = lineOfReading(project.nom, reading, awaitingOf.get(project.nom) ?? 0);
        const line = ofReading !== undefined && (told === undefined || (stateOfTheLine(told) === "idle" && stateOfTheLine(ofReading) !== "idle")) ? ofReading : (told ?? expected);
        const server = env.serverOf(project)?.nom;
        const stations = [...(env.stationsViews()?.stations ?? []).filter(({ projets: projects }) => projects.includes(project.nom)).map(({ nom: name }) => name), ...(server === undefined ? [] : [server])].filter((name, rank, all) => all.indexOf(name) === rank);
        const awaiting = reading.kind === "fresh" || reading.kind === "waiting" ? awaitingOf.get(project.nom) : 0;
        const unread = notRead(reading);
        const stopped = stoppedHere(project);
        return { nom: project.nom, ...chipsOfTheProject(project), etat: stopped ? "stopped" : stateOfTheLine(line), stations, ...(env.stationsViews() === undefined ? { pasLues: true } : {}), maintenant: stopped ? STOPPED_ROW : nowOfTheLine(line), ...(awaiting ? { attend: awaiting } : {}), ...(unread === undefined ? {} : { nonLu: unread }), ...(reading.kind === "fresh" && reading.served !== undefined ? { servis: reading.served } : {}), ...colorOfTheHome(project), survol: `${line.dit}${line.survol === "" ? "" : ` — ${line.survol}`}` };
      }),
      actionsOfBlock,
    );
    const stopped = env.phoneSeen() === undefined ? kitchenStopped(env.configuration().projets) : undefined;
    const demo = env.phoneSeen() === undefined ? env.demo(document, ofProjects.length === 0, stopped) : undefined;
    env.headOfTheHome.replaceChildren(
      ...(demo === undefined ? (stopped === undefined ? [] : [setKitchenStopped(document, stopped, env.restartTheKitchen)]) : [demo]),
      ...(env.configuration().projets.length === 0 ? [] : [...setTheHead(document, {
        projets: env.configuration().projets.map((project) => ({ nom: project.nom, ...colorOfTheHome(project), lecture: readings.get(project.nom) ?? { kind: "waiting" }, attend: awaitingOf.get(project.nom) ?? 0 })),
      }), ...todosOfProjects(document, env), ...looksOfProjects(document, env)]),
    );
    env.projectsOfTheHome.replaceChildren(
      ...(env.phoneSeen()?.github !== undefined
        ? [...setTheListGitHub(document, /** @type {NonNullable<ReturnType<typeof env.phoneSeen>>} */ (env.phoneSeen()), ofProjects.length, () => void env.forgetThePhone()), ...ofProjects]
        : ofProjects.length === 0
          ? (env.phoneSeen() === undefined
            ? demo !== undefined ? [] : [block(document, "p", `${NOT_STILL("project")} “+” in the bar adds one.`)]
            : [block(document, "p", `${NOT_STILL("project on this phone")} A project is added from a computer.`)])
          : ofProjects),
    );
    setAddition(env.blockOfProjects, env.phoneSeen() === undefined ? buttonOfAddition(document, actionsOfBlock, ofProjects.length === 0) : undefined);
    env.renderTheQuestion();
  }

  return { setHome, accountOfTodo };
}
