// @ts-check
import { FitAddon } from "@xterm/addon-fit";
import { Terminal as Xterm } from "@xterm/xterm";
import { holdBanner, waitForQuiet } from "./update/banner.js";
import { holdMigration } from "./migration/migration.js";
import { holdWelcome } from "./welcome/welcome.js";
import { holdConnectionOfPhone } from "./connection-github.js";
import { setTheProjectsServed, holdTheProjectsServed } from "./projects-served/projects-served.js";
import { folded } from "./components/folded/folded.js";
import { hover } from "./components/hover/hover.js";
import { renderSheet, waitsForRow } from "./sheet/sheet.js";
import { lineError } from "./components/line-error/line-error.js";
import { holdTheSettings } from "./settings/settings.js";
import { button as buttonOfTheFamily } from "./components/button/button.js";
import { card as cardOfTheBoard } from "./components/card/card.js";
import { shapeOf, brand as brandOfPill, pill as pillOfTheFamily } from "./components/pill/pill.js";
import { holdTheAgents } from "./agents/agents.js";
import { openCardOf } from "./components/card/opened.js";
import { conversationsOfCards } from "./sheet/conversations.js";
import { renderCardActions, readActions } from "./sheet/actions.js";
import { heldCardOf } from "./components/card/held.js";
import { keepTheKeyboard } from "./keyboard/keep-the-keyboard.js";
import { designReview } from "./design-review/design-review.js";
import { cardsAwaiting, setTheQuestion } from "./home/question.js";
import { FIELD_OF_CARD, detailsOfCard } from "./components/card-todo/card-todo.js";
import { stateOfTheCard as stateOfTheCardOf, setTheCardOfTodo as setTheCardOfTodoOf, answerAtTheCard as answerAtTheCardOf } from "./components/card-todo/answer.js";
import { rowOfSecond } from "./todo-card/ask-at-second.js";
import { afterTheRead as afterTheReadOfRepository, UNKNOWN as REPOSITORY_UNKNOWN, sentenceOfRefusal, setOpinionOfRepository } from "./page-project/repository-not-prepare.js";
import { setOpinionOfTodo } from "./todo/opinion-todo.js";
import { LIST_OF_CHEF, isRed } from "./todo/todo.js";
import { shortDuration } from "./kitchen-board/kitchen-board.js";
import { narrowScreen } from "./project/narrow/narrow.js";
import { lineParked } from "./kitchen/kitchen.js";
import { setRepositoryHeld } from "./installation-project/repository-held.js";
import { setCooking as setCookingOf } from "./rail/set-cooking.js";
import { holdGuardHere } from "./rail/guard-here.js";
import { holdTheRail } from "./rail/set-the-rail.js";
import { displacementTracking, isOneComputer, topOf, servingOf, sentenceOfTop, MAY_STILL_COOK, ONE_MINUTE_MS } from "./stations-tab/state.js";
import { choiceOfDisplacement } from "./stations-tab/choice.js";
import { keyOf, OR_DISPLACE, setTheTabOfStations, WHO_COOKED as WHO_COOKED_TAB, WHO_OF_OTHER } from "./stations-tab/stations-tab.js";
import { BRING_BACK } from "./choice-station/choice-station.js";
import { choiceOfStation, HERE } from "./stations-tab/choice.js";
import { setTheRequestOfStation, holdTheRequestsOfStation, addTheStation } from "./installation-project/installation-project.js";
import { tellTheRead, setTheRead } from "./rail-read-stale.js";
import { AGENTS, MENU, KNOW_HOW, STATIONS } from "./project/menu/menu.js";
import { DONE_SAYS, holdTheAdditionOfStation } from "./project/stations/AddStation.js";
import { haltStation, actionOfStop, WITHOUT_ACTION } from "./project/stations/StopStation.js";
import { localStationReader } from "./project/stations/LocalRead.js";
import { mountThePanel } from "./project/panel-second/panel-second.js";
import { setBlockOfProjects } from "./home/projects/ProjectsBlock.js";
import { lineReadOnly } from "./read-only/read-only.js";
import { hourShort, staleSentence } from "./rail-age.js";
import { inMovement, holdTheMove } from "./move-of-kitchen.js";
import { holdTheKnowledgeOfProjects } from "./knowledge-of-projects.js";
import { findAgainTheTerminals } from "./terminal/terminals-found-again.js";
import { markRepository } from "./mark-of-drop.js";
import { forgetThePhone } from "./phone-forgotten.js";
import { holdTheOpening } from "./opening-of-project.js";
import { holdTheAddition } from "./addition-of-project.js";
import { holdTheOpeningOfProject } from "./open-project.js";
import { holdTheHome, colorOfTheHome } from "./home-of-projects.js";
import { holdTheDemo } from "./demo/demo.js";
import { questionsOfCards } from "./rail/questions-of-cards.js";
import { tabMemory } from "./tab-memory/tab-memory.js";
import { reasonOfTheFailure } from "./reason-of-failure.js";
import { resolvedBetweenTime } from "./resolved-between-time.js";
import { displace, linesOfWheel, pressedPapers } from "./terminal/terminal-keys.js";
import { THIS_COMPUTER, CANCEL, ADD_ONE_PROJECT, READ_OF, NOT_REACHED } from "./lexicon/lexicon.js";
/** @typedef {import("../terminals.ts").Terminal} Terminal */
/** @typedef {import("../bar.ts").Shown} Configuration */
/** @typedef {Configuration["projets"][number]} Project */
/** @typedef {import("../awaiting.ts").Shown} Shown */
/** @typedef {import("../facts.ts").Drawable} Drawable */
/** @typedef {import("../delay.ts").Seen} SeenOfCode */
const PARAMETERS = "parametres";
const RAIL = "rail";
const CONVERSATION = "second";
const CONVERSATION_TAB = { id: CONVERSATION, titre: "Second" };
const screenNarrow = narrowScreen(window);
const narrow = () => screenNarrow?.matches === true;
const panelAFicher = () => !narrow() && phoneSeen === undefined && !columnSecond.hidden && !columnSecond.hasAttribute("data-replie");
screenNarrow?.addEventListener?.("change", () => {
  mark();
  show();
  renderCard();
});
const brigade = window.brigade;
/** @param {Project} project */
const itselfLit = (project) => project.servi === true || project.ici === true;
/** @param {Project} project */
function serverOf(project) {
  const or = orCooked(project, kitchenOf(project).stations);
  return or !== undefined && !or.ici && or.nom !== "" ? or : undefined;
}
/** @param {string} name */
const projectOf = (name) => configuration.projets.find((project) => project.nom === name);
/** @template {HTMLElement} T @param {string} id @returns {T} */
const element = (id) => /** @type {T} */ (document.getElementById(id));
const bar = element("projets");
const all = element("tous");
const questionOpen = element("question-ouverte");
const reviewOfDesign = element("revue-du-design");
const frameOfApp = element("cadre");
const principal = /** @type {HTMLElement} */ (document.querySelector("main"));
const band = element("alertes");
const space = element("espace");
const tabsOfProject = element("onglets-du-projet");
const labelOfTheStation = element("etiquette-de-station");
const content = element("contenu");
const center = element("centre");
const rail = element("rail");
const card = element("feuille");
const note = element("note");
const tabsTerminals = element("terminaux");
const closeShell = element("fermer-shell");
const listMachines = element("machines");
const columnSecond = element("second");
const noteSecond = element("note-second");
/** @returns {Storage | undefined} */
function storageOfTheVue() {
  try {
    return window.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}
const sectionOfTheRequest = element("installation-projet");
const requestsOfStation = holdTheRequestsOfStation({ rendre: (name) => void (current?.nom === name && setTheRequestOfStationHere()) });
const thread = element("fil");
const banner = element("bandeau");
const headOfSecond = element("tete-du-second");
const panelOfSecond = mountThePanel({
  document,
  colonne: columnSecond,
  tete: headOfSecond,
  stockage: storageOfTheVue(),
  disponible: () => {
    const rail = principal.getBoundingClientRect?.().width;
    const panel = columnSecond.getBoundingClientRect?.().width;
    return rail === undefined || panel === undefined ? undefined : rail + panel;
  },
});
window.addEventListener?.("resize", () => panelOfSecond.reborner());
const message = element("message");
const state = element("etat");
const settings = holdTheSettings(document, { pont: brigade, projet: () => current, configuration: () => configuration, palette: () => PALETTE, poste: () => WORKSTATION, telephone: () => phone, avis: setOpinion });
const projectsServed = element("projets-servis");
const servedOnes = holdTheProjectsServed({
  pont: brigade,
  rendre: () => {
    setTheProjectsServedHere();
    restTheTabStations();
  },
});
function setTheProjectsServedHere() {
  const state = servedOnes.etat;
  projectsServed.hidden = state === undefined;
  projectsServed.replaceChildren(...(state === undefined ? [] : [setTheProjectsServed(document, { etat: state, projets: configuration.projets, ici: WORKSTATION.nom })]));
  setTheRequestOfStationHere();
}
/** @param {Project} project */
const projectSeen = (project) => projectsSeen?.projets.find(({ nom: name }) => name === project.nom);
/** @param {Project} project */
const repositoryOf = (project) => project.depot ?? projectSeen(project)?.depot ?? "";
/** @param {unknown} error */
const messageOf = (error) => (error instanceof Error ? error.message : String(error));
function depotsServedHere() {
  const reading = servedOnes.etat?.lecture;
  return reading !== undefined && "depots" in reading ? reading.depots : undefined;
}
/** @param {Project} project @returns {boolean | undefined} */
function servedByThisComputer(project) {
  const repository = repositoryOf(project);
  const served = depotsServedHere();
  if (repository === "" || served === undefined) return undefined;
  return lists(served, repository);
}
/** @param {readonly string[]} served @param {string} repository */
const lists = (served, repository) => served.some((one) => one.toLowerCase() === repository.toLowerCase());
const additionOfStation = holdTheAdditionOfStation({
  servirIci: (repository) => serveHereTheRepository(repository),
  rendre: () => restTheTabStations(),
});
/** @param {string} repository @returns {Promise<import("./projects-served/projects-served.js").ReadOfProjectsServed>} */
async function serveHereTheRepository(repository) {
  const rendered = (await brigade.servirUnProjet?.(repository, true)) ?? { refus: NOT_REACHED(`${THIS_COMPUTER}'s station`) };
  void servedOnes.lire();
  return rendered;
}
function restTheTabStations() {
  if (current !== undefined && tabOf(current) === STATIONS) setRail(current);
}
const opinion = element("avis");
const alertOfKitchen = Object.assign(document.createElement("div"), { id: "alerte-de-cuisine" });
const addition = element("ajout");
const review = element("relecture");
const projectsOfTheHome = Object.assign(document.createElement("section"), { id: "accueil-projets", className: "liste", ariaLabel: "Projects" });
const blockOfProjects = setBlockOfProjects(document, projectsOfTheHome);
const headOfTheHome = Object.assign(document.createElement("section"), { id: "accueil-tete" });
const stationsOfProject = element("stations-du-projet");
const agentsOfProject = holdTheAgents(document, { stations: (name) => { const project = projectOf(name); return project && topOfProject(project, Date.now()); } });
/** @type {Set<string>} */
const othersUnfolded = new Set();
/** @type {Map<string, string>} */
const draftsOfLooks = new Map();
const lineOfStationsOfProject = Object.assign(document.createElement("p"), { ariaLive: "polite" });
const choiceOfMove = Object.assign(document.createElement("section"), { className: "demenagement", ariaLabel: "Move the kitchen", hidden: true });
const theMove = holdTheMove(choiceOfMove);
const moveSays = Object.assign(document.createElement("p"), { className: "demenagement-dit", ariaLive: "polite" });
const repositoryHeld = Object.assign(document.createElement("div"), { hidden: true });
stationsOfProject.append(lineOfStationsOfProject, choiceOfMove, moveSays, repositoryHeld);
/** @type {Map<number, { terminal: Terminal, xterm: Xterm, ajuste: FitAddon, cadre: HTMLDivElement }>} */
const views = new Map();
/** @type {Map<string, string>} */
const leaves = new Map();
const tabs = tabMemory(storageOfTheVue(), [RAIL, STATIONS, AGENTS, KNOW_HOW, CONVERSATION]);
/** @param {Project} project */
const tabOf = (project) => {
  const retained = tabs.tabOf(project.nom) ?? RAIL;
  return retained === CONVERSATION && !narrow() ? RAIL : retained;
};
/** @type {Map<string, number>} */
const aRight = new Map();
/** @type {{ projet: string, machines: { id: string, titre: string }[] } | undefined} */
let choiceOfMachine;
/** @type {Set<number>} */
const closed = new Set();
/** @type {Project | undefined} */
let current;
let adds = false;
let request = 0;
/** @type {readonly { nom: string, valeur: string }[]} */
let PALETTE = [];
/** @type {readonly import("../tabs.ts").Heading[]} */
let HEADINGS = [];
/** @param {number | string | undefined} id */
const headingOf = (id) => HEADINGS.find(({ lectures: readings }) => readings.includes(/** @type {string} */ (id)));
/** @type {Map<string, { answered: Map<number, string>, later: Set<number> }>} */
const foldsOfTodo = new Map();
/** @type {Map<string, Set<string>>} */
const unfoldsOfTop = new Map();
/** @param {string} project */
const unfoldsOf = (project) => unfoldsOfTop.get(project) ?? unfoldsOfTop.set(project, new Set()).get(project) ?? new Set();
/** @type {Map<string, { question: string | null, etat: import("./components/card-todo/card-todo.js").State }>} */
const answersAtCards = new Map();
/** @type {Map<string, string>} */
const draftsOfCards = new Map();
/** @type {Map<string, string | null>} */
const questionsOfDrafts = new Map();
let notWritten = "";
let notWrittenSecond = "";
/** @type {number | undefined} */
let aFocus;
/** @param {Project} project */
function setTheBand(project) {
  const opinion = opinionOfRepository(project, "page");
  const repository = readOnlyOf(project);
  const only = repository === undefined ? [] : [lineReadOnly(document, repository, (page) => void brigade.ouvrirLectureSeule?.(project.nom, page))];
  band.hidden = opinion === undefined && only.length === 0;
  band.replaceChildren(...only, ...(opinion === undefined ? [] : [opinion]));
}
/** @type {import("../home.ts").Home | undefined} */
let homeSeen;
/** @type {import("./bridge.d.ts").Phone | undefined} */
let phoneSeen;
/** @type {Map<string, Drawable>} */
const heldOnes = new Map();
/** @param {{ nom: string }} project @returns {string | undefined} */
function readOnlyOf(project) {
  return tableauOf(project.nom)?.lectureSeule?.depot;
}
/** @param {string} name */
const tableauOf = (name) => {
  const held = heldOnes.get(name);
  return held !== undefined && "tableau" in held ? held.tableau : undefined;
};
/** @param {string} name @param {string} wording */
const counterOf = (name, wording) => tableauOf(name)?.compteurs.find(({ libelle }) => libelle === wording)?.nombre;
/** @type {Map<string, string>} */
const outsideLines = new Map();
/** @type {Map<string, { depuis: string, raison: string }>} */
const stale = new Map();
let factsRequest = 0;
/** @type {Set<string>} */
const inRead = new Set();
function readTheFacts(reread = true) {
  for (const { nom: name } of configuration.projets) inRead.add(name);
  if (reread) brigade.relireBox(factsRequest);
  else brigade.faits(++factsRequest);
  if (current !== undefined && !rail.hidden) markRead(current);
}
/** @param {Project} project */
function markRead(project) {
  if (inRead.has(project.nom) && itselfLit(project)) rail.dataset.lecture = "";
  else delete rail.dataset.lecture;
}
/** @type {Map<string, import("./page-project/repository-not-prepare.js").State>} */
const repositories = new Map();
/** @type {Map<string, HTMLElement>} */
const pills = new Map();
/** @type {Map<string, { titre: string } | { sans: string } | undefined>} */
const titles = new Map();
/** @type {Map<string, { envoi: true } | { parti: string } | { refus: string }>} */
const requestsAtSecond = new Map();
/** @type {Map<string, import("../card-actions.ts").Proposes[] | { sans: string }>} */
const cardsActions = new Map();
/** @type {Map<string, import("../details-github.ts").Details>} */
const detailsOfCards = new Map();
const sheet = openCardOf({ card, rail, forgotten: [cardsActions, requestsAtSecond], readConversation: (project, ticket) => talks.read(project, ticket), readActions: (project, one) => readActions(actionsEnv, project, one), readDetails: (project, one) => readDetails(project, one), render: () => renderCard() });
const talks = conversationsOfCards({ brigade, isOpen: (project, ticket) => sheet.cardOf(project, ticket), isOpenByName: (name, ticket) => sheet.one?.project.nom === name && sheet.one.card.ticket === ticket, render: () => renderCard() });
const actionsEnv = { document, brigade, block: (/** @type {string} */ tag, /** @type {string} */ text) => block(tag, text), actions: cardsActions, isOpen: (/** @type {Project} */ project, /** @type {import("../facts.ts").Card} */ one) => sheet.cardOf(project, one.ticket) && sheet.one?.card === one, render: () => renderCard(), openIssue: (/** @type {Project} */ project, /** @type {number} */ ticket) => openIssue(project, ticket), openPr: (/** @type {Project} */ project, /** @type {number} */ ticket) => openPr(project, ticket) };
const heldCard = heldCardOf({ rail, current: () => current, setRail: (project) => setRail(project) });
/** @type {import("../update/state.ts").StateOfUpdate | undefined} */
let updateVue;
/** @type {import("../stations/stations.ts").SeenOfStations | undefined} */
let stationsViews;
/** @type {import("../projects/projects.ts").SeenOfProjects | undefined} */
let projectsSeen;
let moveSaysFor = { projet: "", dit: "", refus: false, detail: "" };
/** @param {string} name */
const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
let WORKSTATION = { nom: THIS_COMPUTER, mac: true };
/** @param {number} id */
function vue(id) {
  let heldOne = views.get(id);
  if (heldOne === undefined) {
    const xterm = new Xterm({ fontFamily: token("--police-mono"), fontSize: 13, theme: { background: token("--surface-terminal"), foreground: token("--text-terminal"), cursor: token("--text") } });
    const adjusts = new FitAddon();
    const frame = Object.assign(document.createElement("div"), { hidden: true });
    thread.append(frame);
    xterm.loadAddon(adjusts);
    xterm.open(frame);
    xterm.onData((data) => brigade.ecrire(id, data));
    xterm.attachCustomKeyEventHandler((key) => {
      const gesture = pressedPapers(key, { mac: WORKSTATION.mac, selection: xterm.hasSelection() });
      if (gesture === "copier" && key.type === "keydown" && xterm.hasSelection()) void navigator.clipboard?.writeText(xterm.getSelection());
      if (gesture !== undefined) return false;
      const displacement = displace(key);
      if (displacement !== undefined) {
        if (key.type === "keydown") brigade.ecrire(id, displacement);
        return false;
      }
      if (key.key !== "Enter" || !key.shiftKey) return true;
      if (key.type === "keydown") brigade.ecrire(id, vue(id).terminal.genre === "second" ? "\x1b\r" : "\x16\n");
      return false;
    });
    let notches = 0;
    xterm.attachCustomWheelEventHandler((wheel) => {
      if (vue(id).terminal.scrollsSession !== true || xterm.buffer.active.type !== "alternate") return true;
      notches -= linesOfWheel(wheel, { cellHeight: frame.clientHeight / xterm.rows || 16, rows: xterm.rows });
      const lines = Math.trunc(notches);
      notches -= lines;
      if (lines !== 0) brigade.scroll(id, lines);
      return false;
    });
    xterm.onResize(({ cols, rows }) => brigade.redimensionner(id, cols, rows));
    /** @type {Terminal} */
    const terminal = { id, projet: "", genre: "shell", titre: "", note: "", arrete: false };
    heldOne = { terminal, xterm, ajuste: adjusts, cadre: frame };
    views.set(id, heldOne);
  }
  return heldOne;
}
const ofCurrent = () => [...views.values()].filter(({ terminal }) => terminal.projet === current?.nom);
const active = () => (current === undefined ? undefined : leaves.get(current.nom));
const conversationShown = () => current !== undefined && active() === undefined && tabOf(current) === CONVERSATION;
const secondOfCurrent = () => ofCurrent().find(({ terminal }) => terminal.genre === "second");
const showsARight = () => {
  const shell = current === undefined ? undefined : aRight.get(current.nom);
  return (shell === undefined ? undefined : views.get(shell)) ?? secondOfCurrent();
};
function show() {
  const visible = active();
  const right = showsARight();
  for (const { terminal, cadre: frame } of views.values()) frame.hidden = terminal.id !== right?.terminal.id;
  const openable = current !== undefined && current.refus === undefined;
  space.textContent = current?.nom ?? "";
  const opened = current;
  tabsOfProject.hidden = opened === undefined;
  const station = opened === undefined ? undefined : labelOfStation(opened);
  labelOfTheStation.hidden = station === undefined;
  labelOfTheStation.textContent = station?.dit ?? "";
  labelOfTheStation.title = station?.survol ?? "";
  /** @param {{ id: string, titre: string }} page */
  const ofPage = ({ id, titre: title }) => tab(title, () => chooseTab(id), visible === undefined && opened !== undefined && tabOf(opened) === id);
  tabsOfProject.replaceChildren(
    ...(opened === undefined
      ? []
      : [
          ...MENU.map(ofPage),
          ...HEADINGS.map(({ titre: title, id }) => tab(title, () => activerHeading(id), headingOf(visible)?.id === id)),
          ...(narrow() && phoneSeen === undefined ? [ofPage(CONVERSATION_TAB)] : []),
        ]),
  );
  /** @param {string} title @param {number | undefined} id */
  const terminal = (title, id) => tab(title, () => showARight(id), current !== undefined && (id === undefined ? right === undefined || right.terminal.genre === "second" : id === right?.terminal.id));
  tabsTerminals.replaceChildren(
    ...(current === undefined
      ? []
      : [
          terminal(secondOfCurrent()?.terminal.titre ?? "Second", undefined),
          ...ofCurrent().map(({ terminal: shell }) => shell).filter(({ genre: kind }) => kind !== "second").map(({ titre: title, id }) => terminal(title, id)),
          ...(openable ? [clickable("+ shell", openShell)] : []),
        ]),
  );
  const said = right?.terminal.bandeau;
  banner.hidden = said === undefined;
  banner.textContent = said ?? "";
  banner.style.background = current?.couleurs?.onglet ?? current?.couleurs?.accent ?? "";
  closeShell.hidden = right === undefined || right.terminal.genre !== "shell";
  closeShell.textContent = closeShell.hidden ? "" : `close ${right?.terminal.titre}`;
  const choice = openable && choiceOfMachine?.projet === current?.nom ? choiceOfMachine : undefined;
  listMachines.hidden = choice === undefined;
  listMachines.replaceChildren(
    ...(choice === undefined
      ? []
      : [block("span", "open a shell on"), ...choice.machines.map(({ id, titre: title }) => button(title, () => void openOn(choice.projet, id))), button(CANCEL, () => void ((choiceOfMachine = undefined), show()), "discret")]),
  );
  note.textContent = notWritten;
  note.hidden = notWritten === "" || conversationShown();
  content.hidden = visible !== PARAMETERS;
  rail.inert = !content.hidden || !card.hidden;
  state.hidden = current === undefined || visible !== PARAMETERS;
  message.hidden = current !== undefined;
  setSecond(openable, right?.terminal);
  draw();
  right?.ajuste.fit();
  const focuses = aFocus === undefined ? undefined : views.get(aFocus);
  aFocus = undefined;
  if (focuses !== undefined && !focuses.cadre.hidden) focuses.xterm.focus();
}
const SECOND_OPENING = "the second is opening…";
/** @param {boolean} openable @param {Terminal | undefined} shows */
function setSecond(openable, shows) {
  const conversation = conversationShown();
  columnSecond.hidden = current === undefined || (narrow() && !conversation);
  panelOfSecond.poser(current?.nom, !narrow());
  center.hidden = conversation;
  principal.toggleAttribute("data-conversation", conversation);
  headOfSecond.hidden = phoneSeen !== undefined;
  const note =
    current !== undefined && current.refus !== undefined
      ? `“${current.nom}” does not open: ${current.refus} — it has no second`
      : notWrittenSecond !== ""
        ? notWrittenSecond
        : (shows?.note ?? (openable ? SECOND_OPENING : ""));
  columnSecond.toggleAttribute("data-opening", note === SECOND_OPENING);
  if (shows?.aReprendre === true && note === shows.note) noteSecond.replaceChildren(note, " ", button("resume", () => brigade.ecrire(shows.id, "")));
  else noteSecond.textContent = note;
  thread.hidden = !openable || phoneSeen !== undefined;
}
/** @param {string} project @param {Terminal} terminal */
function keep(project, terminal) {
  receive(terminal);
  if (terminal.genre === "second") aRight.delete(project);
  else aRight.set(project, terminal.id);
  if (project === current?.nom) aFocus = terminal.id;
}
/** @param {string} text @param {(() => void) | undefined} gesture @param {import("./components/button/button.js").Kind} [kind] */
function button(text, gesture, kind = "secondaire") {
  return buttonOfTheFamily(document, text, gesture, { sorte: kind });
}
/** @param {string} text @param {() => void} gesture */
function clickable(text, gesture) {
  const created = document.createElement("button");
  created.textContent = text;
  created.addEventListener("click", gesture);
  return created;
}
function logoOfBrigade() {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "2 18 60 28");
  svg.setAttribute("aria-hidden", "true");
  for (const [balise, attributs] of /** @type {[string, Record<string, string>][]} */ ([
    ["rect", { x: "2.5", y: "22", width: "14", height: "20", rx: "7", opacity: ".4" }],
    ["rect", { x: "19.5", y: "22", width: "14", height: "20", rx: "7", opacity: ".7" }],
    ["path", { d: "M43.5 22h4a14 10 0 0 1 0 20h-4a7 7 0 0 1-7-7v-6a7 7 0 0 1 7-7z" }],
  ])) {
    const shape = document.createElementNS(ns, balise);
    for (const [name, value] of Object.entries(attributs)) shape.setAttribute(name, value);
    svg.append(shape);
  }
  return svg;
}
/** @param {string} text @param {() => void} gesture @param {boolean} selected */
function tab(text, gesture, selected) {
  return Object.assign(clickable(text, gesture), { role: "tab", ariaSelected: String(selected) });
}
/** @param {string} sign @param {string} name @param {() => void} gesture */
function icon(sign, name, gesture) {
  const created = clickable(sign, gesture);
  created.title = name;
  created.ariaLabel = name;
  return created;
}
/** @param {number | undefined} id */
function showARight(id) {
  if (current === undefined) return show();
  if (id === undefined) aRight.delete(current.nom);
  else aRight.set(current.nom, id);
  aFocus = id ?? secondOfCurrent()?.terminal.id;
  show();
}
/** @param {string} id */
function chooseTab(id) {
  if (current === undefined) return;
  tabs.retain(current.nom, id);
  if (id === AGENTS) agentsOfProject.lire(current.nom);
  leaves.delete(current.nom);
  notWritten = "";
  if (sheet.one !== undefined) sheet.close();
  show();
}
/** @param {string} id */
function activerHeading(id) {
  const heading = HEADINGS.find((candidate) => candidate.id === id);
  if (heading === undefined) return;
  notWritten = "";
  if (current === undefined) return show();
  if (headingOf(leaves.get(current.nom))?.id === id) leaves.delete(current.nom);
  else leaves.set(current.nom, heading.defaut);
  show();
}
/** @param {Terminal} terminal */
function receive(terminal) {
  vue(terminal.id).terminal = terminal;
}
async function openShell() {
  const project = current;
  if (project === undefined) return;
  if (choiceOfMachine?.projet === project.nom) {
    choiceOfMachine = undefined;
    return show();
  }
  const machines = await brigade.machines(project.nom);
  if (machines.length === 1 && machines[0] !== undefined) return openOn(project.nom, machines[0].id);
  choiceOfMachine = { projet: project.nom, machines };
  show();
}
/** @param {string} project @param {string} machine */
async function openOn(project, machine) {
  choiceOfMachine = undefined;
  notWrittenSecond = "";
  const rendered = await brigade.shell(project, machine);
  if ("refus" in rendered) notWrittenSecond = rendered.refus;
  else keep(project, rendered);
  show();
}
closeShell.addEventListener("click", async () => {
  const shows = showsARight()?.terminal;
  if (shows === undefined || shows.genre !== "shell") return;
  notWrittenSecond = "";
  const rendered = await brigade.fermerShell(shows.id);
  if ("refus" in rendered) notWrittenSecond = rendered.refus;
  show();
});
listMachines.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  choiceOfMachine = undefined;
  show();
});
/** @param {string} balise @param {string} text @param {string} [className] */
function block(balise, text, className = "") {
  const created = document.createElement(balise);
  created.textContent = text;
  if (className !== "") created.className = className;
  return created;
}
/** @param {{ line: string, detail: string }} older */
function olderKitchen(older) {
  const fold = document.createElement("details");
  fold.append(block("summary", older.line), block("p", older.detail));
  return fold;
}
/** @param {{ line: string, detail: string }} refusal */
function refusedKitchen(refusal) {
  return folded(document, { titre: refusal.line, resume: "" }, [block("p", refusal.detail)]);
}
const AT_PHONE = "GitHub was reached, and did not give this project's queue as the app expects. This phone tries again every 30 s.";
/** @param {Project} project @param {import("../box.ts").Failure & { projet: string }} receivedOne @param {string} morePilotable ce qui se dit d'une box jointe dont le code ne dit aucun cas */
function obtainedInOneLine(project, receivedOne, morePilotable) {
  const [line, suite] = receivedOne.atteinte ? ["the station answered, but not as the app expects", morePilotable] : ["the station did not answer", undefined];
  return [lineError(document, line, suite === undefined ? receivedOne.erreur : `${receivedOne.erreur}\n\n${suite}`)];
}
function tint() {
  document.documentElement.style.setProperty("--accent", (adds ? undefined : current?.couleurs?.accent) ?? "");
}
/** @param {import("../removal.ts").Opinion} said */
function setOpinion(said) {
  opinion.replaceChildren(block("strong", said.titre), ...said.lignes.map((line) => block("p", line)), button("Got it", () => (opinion.hidden = true)));
  opinion.hidden = false;
}
/** @param {string} word @param {string | undefined} your */
function pill(word, your) {
  const created = brandOfPill(document, your);
  created.title = word;
  return created;
}
/** @param {string} name */
function markPill(name) {
  const setOne = pills.get(name);
  if (setOne === undefined) return;
  const held = heldOnes.get(name);
  delete setOne.dataset.ton;
  delete setOne.dataset.forme;
  setOne.dataset.lu = held === undefined ? "en-cours" : "tableau" in held ? "oui" : "non";
  if (held !== undefined && "tableau" in held && held.tableau.ton !== undefined) {
    setOne.dataset.ton = held.tableau.ton;
    const shape = shapeOf(held.tableau.ton);
    if (shape !== undefined) setOne.dataset.forme = shape;
  }
  const outsideLine = outsideLines.get(name);
  const said =
    outsideLine !== undefined
      ? `offline since ${hourShort(outsideLine)}${held !== undefined && "tableau" in held ? ` — ${held.tableau.mot ?? held.tableau.etat} when last read` : ""}`
      : held === undefined
        ? "first read in progress…"
        : "tableau" in held
          ? (held.tableau.mot ?? held.tableau.etat)
          : `no facts read — ${held.titre}`;
  setOne.textContent = held !== undefined && !("tableau" in held) ? "!" : "";
  const entry = /** @type {HTMLElement} */ (setOne.parentElement);
  entry.title = `${name} — ${said}`;
  entry.ariaLabel = entry.title;
}
/** @param {Project} project @param {import("../facts.ts").Card} cardItem */
function renderCardOfOthers(project, cardItem) {
  const { ticket, titre: title, ouvrable: openable, attendu: expected } = cardItem;
  const cardKey = `${project.nom}#${ticket}`;
  if (title === undefined && openable && !titles.has(cardKey)) void readTitle(project, ticket);
  const named = title ?? /** @type {{ titre?: string } | undefined} */ (titles.get(cardKey))?.titre;
  if (expected && cardItem.todo !== undefined) {
    const [made] = setTheCardOfTodoOf(todoEnv, project, ticket, cardItem.todo, { title: named, openSheet: (element) => sheet.open(project, cardItem, element) });
    return heldCard.hold(project, ticket, cardItem.todo.question, made, made);
  }
  const asksTheChef = expected || isRed(cardItem);
  const gestures = {
    openIssue: () => { if (openable) void openIssue(project, ticket); },
    openCard: (/** @type {unknown} */ _, /** @type {HTMLElement} */ element) => sheet.open(project, cardItem, element),
    showCard: () => undefined,
  };
  const made = cardOfTheBoard(document, /** @type {any} */ ({ ticket, title: named ?? `Ticket #${ticket}`, size: asksTheChef ? "large" : "medium", ...(cardItem.ligne === undefined ? {} : { fact: { text: cardItem.ligne } }) }), { gestures });
  const number = /** @type {HTMLElement} */ (made.children[0]?.children[0]);
  if (!openable) number.title = "the address GitHub returned for this ticket is not https: the app does not open it";
  if (asksTheChef && cardItem.qui === undefined) made.children[0]?.append(pillOfTheFamily(document, "awaiting", "awaiting you"));
  made.addEventListener("click", (/** @type {Event} */ event) => {
    const target = /** @type {Element | null | undefined} */ (event.target);
    if (target?.closest?.("button, a, summary, input, textarea, select, form") || String(globalThis.getSelection?.() ?? "") !== "") return;
    sheet.open(project, cardItem, made);
  });
  if (cardItem.parque !== undefined) {
    made.dataset.parque = "";
    made.append(lineParked(document, cardItem.parque));
  }
  if (cardItem.signal !== undefined) made.append(block("p", cardItem.signal, "signal"));
  if (expected && cardItem.chef !== undefined) {
    made.dataset.form = "read";
    made.append(detailsOfCard(document, cardItem.chef.texte));
  }
  if (expected) {
    const second = requestsAtSecond.get(cardKey);
    made.append(rowOfSecond(document, ticket, second, () => void askAtSecond(project, ticket, () => brigade.passerAuSecond(project.nom, ticket, null))));
  }
  return made;
}
function renderCard() {
  card.hidden = sheet.one === undefined;
  rail.inert = !content.hidden || !card.hidden;
  if (sheet.one === undefined) return card.replaceChildren();
  const { project, card: cardItem } = sheet.one;
  const { ticket, fiche, tableau: board } = cardItem;
  const key = `${project.nom}#${ticket}`;
  const one = board?.carte;
  const priority = "valeur" in fiche.priorite ? [["priority", fiche.priorite.valeur]] : [];
  const lines = one === undefined ? [...priority, ...cardItem.dit.filter(({ libelle }) => libelle !== "right now").map(({ libelle, valeur }) => [libelle, valeur])] : [
    ...(one.durationMs === undefined ? [] : [["time", shortDuration(one.durationMs)]]),
    ...(one.tries > 0 ? [["tries", `${one.tries} of 3`]] : []),
    ...(one.epic === undefined ? [] : [["epic", `#${one.epic}`]]),
    ...(one.pr === null ? [] : [["PR", `#${one.pr.number}${one.lines === undefined ? "" : `, +${one.lines.added} \u2212${one.lines.removed}`}`]]),
    ...(one.waitsFor === undefined || one.waitsFor.length === 0 ? [] : [waitsForRow(one.waitsFor)]),
  ];
  const close = Object.assign(button(narrow() ? "Back to the project" : "Close", sheet.close, "discret"), { className: "fermer", title: narrow() ? "back to the project (Esc)" : "close the sheet (Esc)" });
  card.ariaLabel = `the sheet of #${ticket}`;
  card.replaceChildren(
    ...renderSheet(document, {
      projet: project.nom,
      ticket,
      colonne: board?.colonne ?? cardItem.etape,
      titre: one?.title ?? ("valeur" in fiche.titre ? fiche.titre.valeur : /** @type {{ titre?: string } | undefined} */ (titles.get(key))?.titre),
      fait: one === undefined ? fiche.attendu : (one.action ?? one.fact?.text),
      lignes: /** @type {[string, string][]} */ (lines),
      details: detailsOfCards.get(key),
      bouton: (text, gesture) => button(text, gesture),
      fermer: close,
      relire: () => void readDetails(project, cardItem),
      conversation: talks.conversations.get(key),
      ...(talks.refusals.has(key) ? { refus: talks.refusals.get(key) } : {}),
      brouillon: talks.drafts.get(key) ?? "",
      surBrouillon: (text) => void talks.drafts.set(key, text),
      envoyer: (text) => void talks.send(project, ticket, text),
      gestes: renderCardActions(actionsEnv, project, cardItem),
      pied: cardItem.attendu && cardItem.todo !== undefined ? setTheCardOfTodoOf(todoEnv, project, ticket, cardItem.todo) : [],
    }),
  );
}
/** @param {Project} project @param {import("../facts.ts").Card} cardItem */
async function readDetails(project, cardItem) {
  const { ticket, tableau: board } = cardItem;
  const key = `${project.nom}#${ticket}`;
  detailsOfCards.delete(key);
  renderCard();
  const one = board?.carte;
  /** @type {import("../details-github.ts").Details} */
  let read;
  try {
    read = await brigade.lireDetailsDeFiche(project.nom, ticket, one?.pr?.number ?? null, { key: JSON.stringify([board?.colonne, one?.tries, one?.pr, one?.mergedAt]), ...(one?.waitsFor === undefined ? {} : { waitsFor: one.waitsFor }), ...(one?.epic === undefined ? {} : { epic: one.epic }) });
  } catch (error) {
    read = { sans: `not read: ${messageOf(error)}` };
  }
  if (!sheet.cardOf(project, ticket) || sheet.one?.card !== cardItem) return;
  detailsOfCards.set(key, read);
  renderCard();
}
/** @param {Project} project @param {number} ticket @param {() => Promise<Terminal | { refus: string }>} [write] */
async function askAtSecond(project, ticket, write = () => brigade.demanderAuSecond(project.nom, ticket)) {
  const key = `${project.nom}#${ticket}`;
  const before = requestsAtSecond.get(key);
  if (before !== undefined && "envoi" in before) return;
  heldCard.releaseOf(project.nom, ticket);
  const rest = () => {
    if (sheet.cardOf(project, ticket)) renderCard();
    if (current?.nom === project.nom) setRail(project);
  };
  requestsAtSecond.set(key, { envoi: true });
  rest();
  /** @type {{ envoi: true } | { parti: string } | { refus: string }} */
  let said;
  try {
    const rendered = await write();
    if ("refus" in rendered) said = { refus: rendered.refus };
    else {
      keep(project.nom, rendered);
      said = rendered.demandeEcrite === true ? { parti: `request about #${ticket} written in the second, without Enter — it is waiting for your Enter` } : { refus: `nothing was written: ${rendered.note}` };
    }
  } catch (error) {
    said = { refus: `nothing was written: ${messageOf(error)}` };
  }
  requestsAtSecond.set(key, said);
  rest();
  show();
}
/** @type {Map<string, { envoi: true } | { parti: string } | { refus: string }>} */
const requestsOfDirection = new Map();
/** @param {Project} project @param {string} question */
async function askDirection(project, question) {
  if (requestsOfDirection.get(project.nom) !== undefined && "envoi" in /** @type {object} */ (requestsOfDirection.get(project.nom))) return;
  requestsOfDirection.set(project.nom, { envoi: true });
  if (current?.nom === project.nom) setRail(project);
  /** @type {{ envoi: true } | { parti: string } | { refus: string }} */
  let said;
  try {
    const rendered = await brigade.passerLaDirectionAuSecond(project.nom, question);
    if ("refus" in rendered) said = { refus: rendered.refus };
    else {
      keep(project.nom, rendered);
      said = rendered.demandeEcrite === true ? { parti: "the long-term question is written in the second, without Enter — it is waiting for your Enter" } : { refus: `nothing was written: ${rendered.note}` };
    }
  } catch (error) {
    said = { refus: `nothing was written: ${messageOf(error)}` };
  }
  requestsOfDirection.set(project.nom, said);
  if (current?.nom === project.nom) setRail(project);
  show();
}
/** @param {Project} project @param {number} ticket */
async function readTitle(project, ticket) {
  const key = `${project.nom}#${ticket}`;
  titles.set(key, undefined);
  try {
    titles.set(key, (await brigade.lireTitre(project.nom, ticket)) ?? { sans: "no address" });
  } catch (error) {
    titles.set(key, { sans: messageOf(error) });
  }
  if (current?.nom === project.nom && !rail.hidden && heldOnes.has(project.nom)) setRail(current);
}
card.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  event.stopPropagation();
  sheet.close();
});
/** @param {number | string} a */
function freshness(a) {
  const stale = staleSentence(a, Date.now());
  return stale === undefined ? [] : [block("p", stale, "fraicheur")];
}
/** @param {{ depuis: string, raison: string }} perime @param {number | string} readOne */
function signStale({ raison: reason }, readOne) {
  const saidOne = tellTheRead({ reading: true, readAt: readOne, stale: true, refusal: { kind: "other" } }, { maintenant: Date.now(), pourquoi: reason, panneauVisible: panelAFicher() });
  return setTheRead(document, saidOne);
}
window.addEventListener?.("online", () => {
  if (outsideLines.size > 0) readTheFacts();
});
/** @type {Map<string, number>} */
const waitsOfRail = new Map();
setInterval(() => {
  if (current !== undefined && (heldOnes.has(current.nom) || waitsOfRail.has(current.nom)) && !rail.hidden) setRail(current);
}, 15_000);
/** @param {Project} project @returns {{ dit: string, survol: string } | undefined} */
function labelOfStation(project) {
  if (project.sansStation === true) return { dit: `${THIS_COMPUTER} · stopped`, survol: STATION_STOPPED };
  const taken = counterOf(project.nom, "taken") ?? 0;
  return taken > 0 ? { dit: "cooking", survol: `${taken} ticket${taken === 1 ? "" : "s"} taken, read on GitHub` } : undefined;
}
/** @param {Project} project */
function sayOfNoRail(project) {
  if (stationsViews === undefined || projectsSeen === undefined) return "the rail is not read: which station cooks this project has not been read yet";
  return sentenceOfTop(topOfProject(project, Date.now()).haut);
}
/** @type {Map<string, string | undefined>} */
const labelsOfStation = new Map();
/** @param {Project} project */
function restTheLabelOfStation(project) {
  const said = labelOfStation(project)?.dit;
  if (labelsOfStation.get(project.nom) === said && labelsOfStation.has(project.nom)) return;
  labelsOfStation.set(project.nom, said);
  if (current?.nom === project.nom) show();
}
const STATION_STOPPED = `${THIS_COMPUTER}'s station is not running`;
/** @param {Project} project */
function setCooking(project) {
  setCookingOf({ document, alertOfKitchen, open: () => chooseTab(STATIONS) }, projectSeen(project));
}
/** @type {Map<string, Set<string>>} */
const detailsOpen = new Map();
/** @type {{ projet: string, id: string, enCours: boolean } | undefined} */
let stopRequest;
let stopSaysFor = { projet: "", texte: "", refus: false, detail: "" };
/** @type {Map<string, { de: string, vers: string, depuis: number }>} */
const displacementsRequests = new Map();
/** @type {ReturnType<typeof setTimeout> | undefined} */
let minuteOfDisplacement;
/** @param {Project} project @param {number} now */
function readOfServing(project, now) {
  const held = heldOnes.get(project.nom);
  const stations = stationsViews?.stations ?? [];
  const locale = projectsSeen?.locale ?? null;
  const readEntries = stationsViews !== undefined && projectsSeen !== undefined;
  const readThe = held === undefined ? Number.NaN : Date.parse(held.a);
  const hereServes = servedByThisComputer(project);
  const base = {
    projet: project.nom,
    lignes: [],
    stations,
    locale,
    ici: project.ici === true,
    maintenant: now,
    ...(Number.isNaN(readThe) ? {} : { lu: readThe }),
    ...(hereServes === undefined ? {} : { iciSert: hereServes, hote: WORKSTATION.nom }),
    ...(project.redemarre === undefined ? {} : { redemarre: project.redemarre }),
  };
  return { base, lues: readEntries, locale };
}
/** @param {Project} project @param {number} now */
function topOfProject(project, now) {
  const seenOfProject = projectSeen(project);
  const { base, lues: readEntries, locale } = readOfServing(project, now);
  const stations = base.stations;
  const server = serverOf(project);
  const declared = server === undefined ? {} : { declarees: [{ nom: server.nom, distante: true }] };
  const without = servingOf({ ...base, ...declared });
  const displacement = displacementTracking({ publie: seenOfProject?.demenagement, demande: displacementsRequests.get(project.nom), servantes: without, stations });
  if (displacement === null) displacementsRequests.delete(project.nom);
  const servingOnes = displacement === null ? without : servingOf({ ...base, ...declared, vers: displacement.vers });
  const fire = counterOf(project.nom, "rail");
  const top = topOf({ servantes: servingOnes, deplacement: displacement, maintenant: now, ...(fire === undefined ? {} : { fire }) });
  return { vuDuProjet: seenOfProject, lues: readEntries, locale, servantes: servingOnes, haut: top };
}
const { guardHere, warned: warnedHere, confirm: confirmHere, giveUp: giveUpHere } = holdGuardHere(() => restTheTabStations());
/** @param {Project} project */
function tabOfStations(project) {
  const now = Date.now();
  const { vuDuProjet: seenOfProject, lues: readEntries, locale, servantes: servingOnes, haut: top } = topOfProject(project, now);
  clearTimeout(minuteOfDisplacement);
  if (top.etat === "deplacement" && top.bloque === null) minuteOfDisplacement = setTimeout(restTheTabStations, top.depuis + ONE_MINUTE_MS - now);
  const or = orCooked(project, kitchenOf(project).stations);
  const server = serverOf(project);
  const inProgress = seenOfProject?.demenagement ?? null;
  const movable = displacementOf(project, or, inProgress, stationsViews !== undefined && projectsSeen !== undefined);
  const moveChoice = choiceOfDisplacement(movable.destinations, { locale, ordinateur: isOneComputer });
  const { ajout: addition } = additionOfStationOf(project);
  const stateOfTheAddition = additionOfStation.etatDe(project.nom);
  const reading = narrow();
  const itsOwnHere = local.station();
  const broughtBack = top.etat === "hors-ligne" ? BRING_BACK(top.station, top.sorte !== "box") : top.etat === "eteint" ? top.releve : "";
  const toHereByDisplacement = movable.offert && moveChoice.some(({ cle: key }) => key === locale);
  const toHere = !reading && top.etat === "hors-ligne" && !top.ici && (toHereByDisplacement || addition?.donnees.iciOffert === true);
  const cookHere = !reading && top.etat === "personne" && addition?.donnees.iciOffert === true;
  /** @type {import("./stations-tab/stations-tab.js").SeenOfTheTab["choix"]} */
  let choice;
  if (!reading && theMove.now?.projet === project.nom && or !== undefined) {
    choice = { titre: OR_DISPLACE(project.nom, or.ici && or.nom === "" ? WORKSTATION.nom : or.nom), choix: moveChoice, deplacement: true, ...(theMove.now.vers === undefined ? {} : { enCours: theMove.now.vers }) };
  } else if (!reading && addition !== undefined && stateOfTheAddition.ouvert) {
    const offered = choiceOfStation({ ici: addition.donnees.iciOffert, hote: itsOwnHere?.nom ?? "", serveur: server?.nom });
    choice = { titre: servingOnes.length > 0 ? WHO_OF_OTHER(project.nom) : WHO_COOKED_TAB(project.nom), choix: offered, deplacement: false, ...(stateOfTheAddition.enCours === undefined ? {} : { enCours: stateOfTheAddition.enCours }), ...(stateOfTheAddition.refus === undefined ? {} : { refus: stateOfTheAddition.refus }) };
  }
  const refusalByIt = refusalOfMove(project, inProgress);
  const saidOnes = [
    ...(stopSaysFor.projet === project.nom && stopSaysFor.texte !== "" ? [stopSaysFor] : []),
    ...(moveSaysFor.projet === project.nom && moveSaysFor.refus ? [{ texte: moveSaysFor.dit, refus: true, detail: moveSaysFor.detail }] : refusalByIt === "" ? [] : [{ texte: refusalByIt, refus: true, detail: "" }]),
    ...(addition !== undefined && !stateOfTheAddition.ouvert && stateOfTheAddition.fait !== undefined ? [{ texte: DONE_SAYS(stateOfTheAddition, project.nom), refus: false, detail: "" }] : []),
  ];
  const openOnes = detailsOpen.get(project.nom) ?? new Set();
  detailsOpen.set(project.nom, openOnes);
  const details = new Map(reading ? [] : servingOnes.map((station) => [keyOf(station), local.details(project, station)]));
  const serveHere = () => {
    if (addition === undefined) return;
    guardHere(project, server, () => {
      addition.gestes.ouvrir();
      addition.gestes.servirIci();
    });
  };
  return setTheTabOfStations(
    document,
    {
      projet: project.nom,
      poste: WORKSTATION.nom,
      lues: readEntries,
      haut: top,
      ramener: broughtBack,
      versIci: toHere,
      cuireIci: cookHere,
      ...(server === undefined ? {} : { serveur: server.nom }),
      ...(warnedHere()?.projet === project.nom ? { avertir: MAY_STILL_COOK(/** @type {{ serveur: string }} */ (warnedHere()).serveur, project.nom) } : {}),
      servantes: servingOnes,
      ...(choice === undefined ? {} : { choix: choice }),
      ...(saidOnes.length === 0 ? {} : { dit: saidOnes[0] }),
      deplacable: { offert: !reading && movable.offert, pourquoi: reading ? "" : movable.pourquoiPas },
      ...(stopRequest?.projet === project.nom ? { arret: { id: stopRequest.id, enCours: stopRequest.enCours } } : {}),
      details,
      ouverts: openOnes,
      lecture: reading,
      quiCuit: addition !== undefined,
      ...(tableauOf(project.nom)?.quotaGithub === undefined ? {} : { quota: tableauOf(project.nom)?.quotaGithub }),
      ...(local.engineOf(project.nom) === undefined ? {} : { moteurIci: /** @type {NonNullable<ReturnType<typeof local.engineOf>>} */ (local.engineOf(project.nom)) }),
    },
    {
      choisirQuiCuit: () => addition?.gestes.ouvrir(),
      deplacer: () => openTheChoiceOfMachine(),
      versIci: () => {
        if (toHereByDisplacement && locale !== null && or !== undefined) {
          return guardHere(project, server, () => {
            theMove.open(project.nom);
            void relocate(project, locale, { nomme: itsOwnHere?.nom ?? WORKSTATION.nom, depuis: or.nom, garder: false });
          });
        }
        serveHere();
      },
      cuireIci: serveHere,
      confirmerIci: confirmHere,
      renoncerIci: giveUpHere,
      choisir: (oneOf) => {
        if (theMove.now?.projet === project.nom && or !== undefined) {
          const station = movable.destinations.find(({ id }) => id === oneOf.cle);
          return void relocate(project, oneOf.cle, { nomme: station?.nom ?? oneOf.nom, depuis: or.ici && or.nom === "" ? WORKSTATION.nom : or.nom, garder: oneOf.cle === or.id });
        }
        if (addition === undefined) return;
        if (oneOf.cle === HERE) return guardHere(project, server, () => addition.gestes.servirIci());
      },
      annuler: () => {
        if (theMove.now?.projet === project.nom) {
          theMove.close();
          return restTheTabStations();
        }
        addition?.gestes.annuler();
      },
      arreter: (key) => {
        stopRequest = { projet: project.nom, id: key, enCours: false };
        stopSaysFor = { projet: "", texte: "", refus: false, detail: "" };
        restTheTabStations();
      },
      confirmerArret: (key) => void stopTheStation(project, servingOnes.find((station) => keyOf(station) === key)),
      renoncerArret: () => {
        stopRequest = undefined;
        restTheTabStations();
      },
      basculer: (key, opened) => void (opened ? openOnes.add(key) : openOnes.delete(key)),
    },
  );
}
/** @param {Project} project @param {import("./stations-tab/state.js").Serving | undefined} station */
async function stopTheStation(project, station) {
  if (station === undefined || stopRequest?.projet !== project.nom || stopRequest.enCours) return;
  const servedHere = depotsServedHere();
  const gesture = actionOfStop(
    {
      projet: project.nom,
      depot: repositoryOf(project),
      station: { nom: station.nom, ici: station.ici },
      ...(servedHere === undefined ? {} : { liste: servedHere }),
    },
    {
      retirerIci: async (oneOf) => (await brigade.servirUnProjet?.(oneOf, false)) ?? { refus: NOT_REACHED(`${THIS_COMPUTER}'s station`) },
    },
  );
  if (gesture === undefined) {
    stopRequest = undefined;
    stopSaysFor = { projet: project.nom, texte: WITHOUT_ACTION(station.nom), refus: true, detail: "" };
    return restTheTabStations();
  }
  stopRequest.enCours = true;
  restTheTabStations();
  const said = await haltStation(gesture);
  stopRequest = undefined;
  stopSaysFor = { projet: project.nom, ...said };
  void servedOnes.lire();
  if (current?.nom === project.nom) restTheTabStations();
}
const local = localStationReader({
  doc: document,
  pont: brigade,
  poste: () => WORKSTATION,
  telephone: () => phoneSeen !== undefined,
  stations: () => stationsViews?.stations ?? [],
  locale: () => (projectsSeen === undefined ? undefined : (projectsSeen.locale ?? null)),
  redessiner: (name) => {
    if (current?.nom === name) restTheTabStations();
  },
});
/** @param {Project} project */
function setRail(project) {
  if (keepTheCardInMain(project)) return;
  if ((railOf.poseOf() !== project.nom) || tabOf(project) !== RAIL) for (const name of new Set([project.nom, railOf.poseOf()])) unfoldsOfTop.delete(name);
  setTheRail(project);
  restTheLabelOfStation(project);
}
const knowledgeOfProject = holdTheKnowledgeOfProjects(document, { pont: brigade, reposer: (project, keep) => restTheKnowHow(/** @type {Project} */ (project), keep) });
const railOf = holdTheRail({
  draftsOfLooks, document, rail, tabOf, agentsOfProject, knowledgeOfProject, outsideLines, stale, heldOnes, waitsOfRail, markRead, block, button, refusedKitchen, olderKitchen, itselfLit, sayOfNoRail, alertOfKitchen, obtainedInOneLine, panelAFicher, setCooking, renderCardOfOthers, openIssue, openPr, openDesign, cardOnTheRail, readOnlyOf, unfoldsOf, foldsOfTodo, othersUnfolded, opinionOfRepository, setTheCardsResolved, readTheFacts, signStale, freshness, narrow, brigade, AT_PHONE, STATION_STOPPED, RAIL,
  setTabStations: (/** @type {Project} */ project) => rail.replaceChildren(tabOfStations(project)),
  answersHeld: { answers: answersAtCards, drafts: draftsOfCards, questions: questionsOfDrafts },
  stateOfTheCard: (/** @type {Project} */ project, /** @type {number} */ ticket, /** @type {any} */ todo) => stateOfTheCard(project, ticket, todo),
  openOne: () => sheet.one,
  closeCard: () => sheet.close(),
  openCard: (/** @type {Project} */ project, /** @type {import("../facts.ts").Card} */ cardItem, /** @type {HTMLElement} */ back) => sheet.open(project, cardItem, back),
  followCard: (/** @type {import("../facts.ts").Card[]} */ cards, /** @type {Map<import("../facts.ts").Card, HTMLElement>} */ setEntries) => sheet.follow(cards, setEntries),
  followBoardCard: (/** @type {HTMLElement} */ grid) => sheet.followBoard(grid),
  phoneSeen: () => phoneSeen,
  gestureOfKnowHow: () => gestureOfKnowHow,
  actionsOfTodo: () => ACTIONS_OF_TODO,
  askDirection,
  requestOfDirection: (/** @type {Project} */ project) => requestsOfDirection.get(project.nom),
});
const { setTheRail } = railOf;
/** @param {HTMLElement} cardItem @param {string | undefined} said */
function tellTheCardResolved(cardItem, said) {
  const before = [...cardItem.children].find(({ className }) => className === "resolue-entre-temps");
  if (said === undefined) return before?.remove();
  if (before !== undefined) return void (before.textContent = said);
  const line = block("p", said, "resolue-entre-temps");
  const sentence = [...cardItem.children].find(({ className }) => className === "phrase");
  if (sentence === undefined) cardItem.append(line);
  else sentence.after(line);
}
/** @param {Project} project */
function keepTheCardInMain(project) {
  const inMain = heldCard.held();
  if (inMain === undefined || inMain.project !== project.nom || !rail.contains(inMain.entry)) return false;
  rail.hidden = false;
  inMain.frozen = true;
  const board = tableauOf(project.nom);
  if (board !== undefined) tellTheCardResolved(inMain.card, resolvedBetweenTime(board.rail, inMain.ticket, inMain.question));
  return true;
}
/** @param {Project} project @param {import("../facts.ts").Rail} readOne */
function setTheCardsResolved(project, readOne) {
  const scopes = questionsOfCards(project, readOne.colonnes);
  return [...draftsOfCards].flatMap(([key, text]) => {
    if (!key.startsWith(`${project.nom}#`) || scopes.has(key) || text.trim() === "") return [];
    const ticket = Number(key.slice(project.nom.length + 1));
    const cardItem = cardOfTheBoard(document, /** @type {any} */ ({ ticket, title: `Ticket #${ticket}`, size: "large" }), { gestures: { openIssue: () => void openIssue(project, ticket), openCard: () => undefined, showCard: () => undefined } });
    cardItem.children[1]?.remove();
    cardItem.dataset.form = "kept";
    cardItem.ariaLabel = `your answer to #${ticket}, kept after its card left TODO`;
    const asked = questionsOfDrafts.get(key);
    if (asked != null) cardItem.append(block("p", asked, "question-carte"));
    const sentence = block("div", "", "phrase");
    const input = Object.assign(document.createElement("textarea"), { value: text, rows: 2, ariaLabel: `your text for #${ticket}` });
    input.dataset.cle = key;
    input.dataset.champ = FIELD_OF_CARD;
    input.addEventListener("input", () => void draftsOfCards.set(key, input.value));
    const setAside = button("dismiss", () => {
      draftsOfCards.delete(key);
      questionsOfDrafts.delete(key);
      heldCard.release(cardItem, false);
      if (current?.nom === project.nom) setRail(project);
    }, "discret");
    setAside.title = "forget this text: nothing was sent, and nothing will be";
    sentence.append(input, setAside);
    cardItem.append(sentence);
    tellTheCardResolved(cardItem, resolvedBetweenTime(readOne, ticket, undefined));
    return [heldCard.hold(project, ticket, undefined, cardItem, cardItem)];
  });
}
const todoEnv = {
  document,
  brigade,
  answers: answersAtCards,
  drafts: draftsOfCards,
  questions: questionsOfDrafts,
  seconds: requestsAtSecond,
  redraw: (/** @type {Project} */ project) => {
    if (current?.nom === project.nom) setRail(project);
    if (sheet.one?.project.nom === project.nom) renderCard();
    renderTheQuestion();
  },
  release: heldCard.releaseOf,
  readFacts: () => readTheFacts(),
  readOnly: (/** @type {Project} */ project) => readOnlyOf(project) !== undefined,
  askAtSecond,
  askDirection,
  requestOfDirection: (/** @type {Project} */ project) => requestsOfDirection.get(project.nom),
  openIssue: (/** @type {Project} */ project, /** @type {number} */ ticket) => void openIssue(project, ticket),
  openDesign: (/** @type {Project} */ project, /** @type {number} */ ticket) => void openDesign(project, ticket, document.activeElement),
};
/** @param {Project} project @param {number} ticket @param {import("../card-todo.ts").CardOfTodo} todo */
const stateOfTheCard = (project, ticket, todo) => stateOfTheCardOf(todoEnv, project, ticket, todo);
/** @param {Project} project @param {number} ticket @param {import("../card-todo.ts").Answer} answer */
const answerAtTheCard = (project, ticket, answer) => answerAtTheCardOf(todoEnv, project, ticket, answer);
/** @typedef {import("./home/question.js").Card} CardOfChef */
/** @type {CardOfChef | undefined} */
let questionAsked;
/** @returns {CardOfChef[]} */
const theCardsOfChef = () => cardsAwaiting(configuration.projets, (project) => heldOnes.get(project.nom), LIST_OF_CHEF, stateOfTheCard);
function renderTheQuestion() {
  if (questionOpen.hidden || questionAsked === undefined) return;
  const { projet: name, ticket } = questionAsked;
  const project = configuration.projets.find((oneOf) => oneOf.nom === name);
  if (project === undefined) return closeTheQuestion();
  const todo = theCardsOfChef().find((oneOf) => oneOf.projet === name && oneOf.ticket === ticket)?.todo ?? questionAsked.todo;
  questionAsked = { projet: name, ticket, todo };
  const renderTheField = keepTheKeyboard(document.activeElement, questionOpen);
  questionOpen.replaceChildren(...setTheQuestion(document, { ticket, projet: name, ...colorOfTheHome(project), carte: setTheCardOfTodoOf(todoEnv, project, ticket, todo)[0], retour: closeTheQuestion }));
  renderTheField();
}
function closeTheQuestion() {
  questionAsked = undefined;
  mark();
}
/** @type {Record<import("./kitchen/kitchen.js").KindOfAction, (project: Project, ticket: number, answer?: import("../card-todo.ts").Answer) => void>} */
const ACTIONS_OF_TODO = {
  repondre: (project, ticket, answer) => void answerAtTheCard(project, ticket, /** @type {import("../card-todo.ts").Answer} */ (answer)),
};
/** @param {Project} project @param {"page" | "todo"} place */
function opinionOfRepository(project, place) {
  if (!itselfLit(project) || project.depot === undefined || readOnlyOf(project) !== undefined) return undefined;
  const state = repositories.get(project.nom);
  if (state === undefined) {
    repositories.set(project.nom, REPOSITORY_UNKNOWN);
    void readTheRepository(project);
    return undefined;
  }
  const prepare = () => void prepareTheRepository(project);
  return place === "page" ? setOpinionOfRepository(document, "page", state, prepare) : setOpinionOfTodo(document, state, prepare);
}
/** @param {Project} project @param {import("./page-project/repository-not-prepare.js").State} state */
function setTheRepository(project, state) {
  repositories.set(project.nom, state);
  requestsOfStation.preparation(project.nom, state.etape);
  if (current?.nom !== project.nom) return;
  setTheBand(project);
  setRail(project);
}
/** @param {Project} project @returns {Promise<string | undefined>} */
async function readTheRepository(project) {
  const read = /** @type {any} */ (brigade).checkRepoSetup;
  if (typeof read !== "function" || project.depot === undefined) return NOT_REACHED("the setup check");
  try {
    setTheRepository(project, afterTheReadOfRepository(await read(project.depot)));
    return undefined;
  } catch (error) {
    repositories.delete(project.nom);
    return sentenceOfRefusal(error);
  }
}
/** @param {Project} project */
async function prepareTheRepository(project) {
  const state = repositories.get(project.nom);
  const prepare = /** @type {any} */ (brigade).runRepoSetup;
  if (state === undefined || (state.etape !== "manque" && state.etape !== "refus") || typeof prepare !== "function" || project.depot === undefined) return;
  const { verif: check } = state;
  setTheRepository(project, { etape: "en-route", verif: check });
  try {
    setTheRepository(project, afterTheReadOfRepository(await prepare(project.depot)));
  } catch (error) {
    setTheRepository(project, { etape: "refus", verif: check, dit: sentenceOfRefusal(error) });
  }
}
/** @param {string} name @param {number} ticket */
async function openTicketSinceTheCosts(name, ticket) {
  const project = projectOf(name);
  if (project === undefined) return;
  await open(project);
  if (current !== project) return;
  openCostCard(name, ticket, rail);
}
/** @param {string} name @param {number} ticket */
function cardOnTheRail(name, ticket) {
  const board = tableauOf(name);
  if (board === undefined) return undefined;
  const { colonnes: columns, hors: outside } = board.rail;
  return [...columns.flatMap(({ cartes: cards, autres: others }) => [...cards, ...(others ?? [])]), ...outside].find((cardItem) => cardItem.ticket === ticket);
}
/** @param {string} name @param {number} ticket @param {HTMLElement} back */
function openCostCard(name, ticket, back) {
  const project = configuration.projets.find((candidate) => candidate.nom === name);
  if (project === undefined) return;
  const without = { sans: "not communicated — the rail of this project is not read" };
  const cardItem =
    cardOnTheRail(name, ticket) ??
    { ticket, ouvrable: false, attendu: false, attend: [], dit: [], fiche: { titre: without, priorite: without, issue: without } };
  sheet.open(project, cardItem, back);
}
/** @param {Project} project @param {number} ticket @param {Element | null} opener */
async function openDesign(project, ticket, opener) {
  const read = () => brigade.readDesign(project.nom, ticket).catch((error) => ({ refused: sentenceOfRefusal(error) }));
  const seen = await read();
  if ("refused" in seen) {
    notWritten = `the design review was not opened: ${seen.refused}`;
    return show();
  }
  const close = () => {
    reviewOfDesign.replaceChildren();
    reviewOfDesign.hidden = true;
    frameOfApp.inert = false;
    const back = /** @type {any} */ (opener !== null && (rail.contains(opener) || questionOpen.contains(opener)) ? opener : rail);
    back.focus?.();
  };
  const view = designReview(document, {
    project: { name: project.nom, accent: project.couleurs?.accent ?? "", repository: repositoryOf(project) },
    seen,
    phone: narrow(),
    send: async (answer) => {
      const sent = await brigade.answerDesign(project.nom, ticket, answer);
      if ("sent" in sent) readTheFacts();
      return sent;
    },
    retry: async () => {
      const again = await read();
      if (!("refused" in again)) return view.update(again);
      view.failed(again.refused);
    },
    openPr: () => void openPr(project, ticket),
    close,
  });
  reviewOfDesign.replaceChildren(view);
  reviewOfDesign.hidden = false;
  frameOfApp.inert = true;
  view.focus();
}
/** @param {Project} project @param {number} ticket */
async function openIssue(project, ticket) {
  notWritten = (await brigade.ouvrirIssue(project.nom, ticket)) ? "" : `issue #${ticket} was not opened: it is no longer in the latest facts read, its address is not https, or the workstation could not open it`;
  show();
}
/** @param {Project} project @param {number} ticket */
async function openPr(project, ticket) {
  notWritten = (await brigade.ouvrirPr(project.nom, ticket)) ? "" : `the PR of #${ticket} was not opened: it is no longer among the served tickets of the latest facts read, its address is not https, or the workstation could not open it`;
  show();
}
const theDemo = holdTheDemo({ pont: brigade, render: () => setHome(), openAddition: () => openAddition() });
const { setHome } = holdTheHome(document, {
  brigade,
  draftsOfLooks,
  demo: theDemo.see,
  restartTheKitchen: () => void brigade.relancerLaStation?.(),
  homeSeen: () => homeSeen,
  configuration: () => configuration,
  heldOnes,
  outsideLines,
  stale,
  stationsViews: () => stationsViews,
  phoneSeen: () => phoneSeen,
  serverOf,
  narrow,
  stateOfTheCard,
  answerAtTheCard,
  foldsOfTodo,
  openCard: (project, cardItem) => {
    void open(project);
    sheet.open(project, cardItem, rail);
  },
  openDesign: (project, ticket) => void openDesign(project, ticket, document.activeElement),
  open: (project) => open(project),
  openAddition: () => openAddition(),
  pill,
  ask: (one) => (questionAsked = one),
  mark,
  renderTheQuestion,
  forgetThePhone: () => forgetThePhone(brigade, location),
  headOfTheHome,
  projectsOfTheHome,
  blockOfProjects,
});
/** @param {Project} project */
function kitchenOf(project) {
  const request = projectSeen(project);
  const servedCards = (stationsViews?.stations ?? []).filter(({ projets: projects }) => projects.includes(project.nom));
  const stations = [
    ...servedCards.map(({ id, nom: name }) => ({ id, nom: name, bloquee: false })),
    ...(request?.stations ?? [])
      .filter(({ id }) => !servedCards.some((served) => served.id === id))
      .map((station) => {
        const readEntry = (stationsViews?.stations ?? []).find(({ id }) => id === station.id);
        const notServed = station.etat === "attendu" && readEntry !== undefined && readEntry.projets.length > 0 && !readEntry.projets.includes(project.nom);
        return { id: station.id, nom: station.nom, bloquee: notServed };
      }),
  ];
  return { stations };
}
/** @param {Project} project */
function additionOfStationOf(project) {
  const repository = repositoryOf(project);
  if (narrow() || repository === "" || readOnlyOf(project) !== undefined) return {};
  const servedHere = depotsServedHere();
  return {
    ajout: {
      donnees: {
        projet: project.nom,
        ici: WORKSTATION.nom,
        iciOffert: servedHere !== undefined && !lists(servedHere, repository),
      },
      etat: additionOfStation.etatDe(project.nom),
      gestes: {
        ouvrir: () => {
          additionOfStation.ouvrir(project.nom);
          void servedOnes.lire().then(restTheTabStations);
        },
        annuler: () => additionOfStation.annuler(project.nom),
        servirIci: () => additionOfStation.servirIci(project.nom, repository, WORKSTATION.nom),
      },
    },
  };
}
/** @param {Project} project @param {ReturnType<typeof kitchenOf>["stations"]} stations @returns {{ id: string | null, nom: string, ici: boolean } | undefined} */
function orCooked(project, stations) {
  const locale = projectsSeen?.locale ?? null;
  const said = projectSeen(project)?.cuitSur;
  if (said !== undefined && said !== null) return { ...said, ici: said.ici || (said.id !== null && said.id === locale) };
  const trackingBy = projectSeen(project)?.suiviPar;
  const itsOwnOne = stations.find(({ id }) => id === trackingBy?.id) ?? stations.find(({ bloquee: blocked }) => !blocked);
  if (itsOwnOne !== undefined) return { id: itsOwnOne.id, nom: itsOwnOne.nom, ici: itsOwnOne.id === locale || project.ici === true };
  if (project.ici === true && servedByThisComputer(project) !== false) return { id: null, nom: "", ici: true };
  return undefined;
}
/** @param {Project} project @param {ReturnType<typeof orCooked>} or @param {import("../projects/projects.ts").MoveInProgress | null} inProgress @param {boolean} readEntries */
function displacementOf(project, or, inProgress, readEntries) {
  const entrusted = projectsSeen?.projets.some(({ nom: name, suiviPar: trackingBy }) => name === project.nom && trackingBy !== undefined) ?? false;
  const frozen = inProgress !== null && (inProgress.etape === "acceptee" || inProgress.etape === "remise");
  const resumed = inProgress !== null && !frozen;
  const paired = (stationsViews?.stations ?? []).filter(({ etat: state, cuisine: kitchen }) => state !== "illisible" && kitchen !== false);
  const destinations = paired.filter(({ id }) => id !== or?.id || resumed);
  const whyNot = !readEntries
    ? "your stations are still being read on GitHub"
    : !entrusted
      ? `${project.nom} was not added to a station from this app: the app does not move its kitchen`
      : or === undefined || or.id === null
        ? "the app does not know yet which station it cooks on"
        : frozen
          ? "a move is already under way: it finishes first"
          : destinations.length === 0
            ? "no other station of yours can take it: pair another one first"
            : "";
  return { offert: whyNot === "", pourquoiPas: whyNot, destinations };
}
/** @param {Project} project @param {import("../projects/projects.ts").MoveInProgress | null} inProgress */
const refusalOfMove = (project, inProgress) => (inProgress !== null && inProgress.etape === "refusee" ? `${project.nom} stays on ${inProgress.de}: ${inProgress.vers} refused to take it over — ${inProgress.dit}` : "");
/** @param {Project} project @param {ReturnType<typeof orCooked>} or @param {import("../projects/projects.ts").MoveInProgress | null} inProgress @param {boolean} readEntries */
function setTheMove(project, or, inProgress, readEntries) {
  if (theMove.now !== undefined && theMove.now.projet !== project.nom) theMove.close();
  const { offert, destinations } = displacementOf(project, or, inProgress, readEntries);
  if (!offert) theMove.close();
  const ofIt = moveSaysFor.projet === project.nom && moveSaysFor.dit !== "";
  const refusalByIt = refusalOfMove(project, inProgress);
  const said = ofIt ? moveSaysFor.dit : refusalByIt;
  const refusal = ofIt ? moveSaysFor.refus : refusalByIt !== "";
  moveSays.classList.toggle("refus", refusal);
  moveSays.replaceChildren(...(said === "" ? [] : [block("span", said)]), ...(ofIt && moveSaysFor.detail !== "" ? [hover(document, moveSaysFor.detail)] : []));
  moveSays.hidden = said === "";
  if (theMove.now === undefined || or === undefined) return;
  const since = or.ici && or.nom === "" ? WORKSTATION.nom : or.nom;
  const recommended = projectsSeen?.recommandee ?? null;
  const aims = theMove.now;
  const machines = destinations.map((station) => {
    const keep = station.id === or.id;
    const title = [projectsSeen?.machines[station.id]?.implique ?? "", station.etat === "en-ligne" ? "" : station.dit].filter((line) => line !== "").join(" · ");
    const choice = Object.assign(button(keep ? `keep it on ${station.nom}` : station.nom, () => void relocate(project, station.id, { nomme: station.nom, depuis: since, garder: keep }), !keep && station.id === recommended ? "recommande" : "secondaire"), { disabled: aims.part, title });
    choice.dataset.vers = station.id;
    return choice;
  });
  const cancel = Object.assign(button(CANCEL, () => (theMove.close(), setStationsOfProject()), "discret"), { disabled: aims.part });
  const theMachines = Object.assign(document.createElement("div"), { className: "machines-du-demenagement" });
  theMachines.append(...machines, cancel);
  choiceOfMove.replaceChildren(block("p", `Move ${project.nom}'s kitchen from ${since} to:`, "titre"), theMachines, block("p", "Its cooks in flight stop and their tickets go back to the rail; its whole journal follows it.", "prix"));
  choiceOfMove.hidden = false;
}
function openTheChoiceOfMachine() {
  if (current === undefined) return;
  theMove.open(current.nom);
  moveSaysFor = { projet: "", dit: "", refus: false, detail: "" };
  setStationsOfProject();
  restTheTabStations();
}
/** @param {Project} project @param {string} to @param {{ nomme: string, depuis: string, garder: boolean }} dits */
async function relocate(project, to, { nomme: named, depuis: since, garder: keep }) {
  if (theMove.now === undefined || theMove.now.projet !== project.nom) return;
  const aims = theMove.now;
  aims.part = true;
  aims.vers = to;
  moveSaysFor = { projet: project.nom, dit: `asking your stations to move ${project.nom}'s kitchen…`, refus: false, detail: "" };
  setStationsOfProject();
  restTheTabStations();
  try {
    const rendered = await brigade.demenagerLaCuisine(project.nom, to);
    if (!("refus" in rendered)) {
      if (keep) displacementsRequests.delete(project.nom);
      else displacementsRequests.set(project.nom, { de: since, vers: named, depuis: Date.now() });
    }
    moveSaysFor =
      "refus" in rendered
        ? { projet: project.nom, dit: `${project.nom} stays on ${since}: ${rendered.refus}`, refus: true, detail: rendered.detail ?? "" }
        : keep
          ? { projet: project.nom, dit: `${project.nom} keeps cooking on ${named}: the move is called off`, refus: false, detail: "" }
          : { projet: project.nom, dit: `${project.nom}'s kitchen moves to ${named}: ${since} hands it over as soon as ${named} is ready — until then it cooks on ${since}`, refus: false, detail: "" };
  } catch (error) {
    moveSaysFor = { projet: project.nom, dit: `${project.nom} stays on ${since}: nothing was sent`, refus: true, detail: messageOf(error) };
  }
  if (theMove.now === aims) theMove.close();
  if (current?.nom === project.nom) setStationsOfProject();
  restTheTabStations();
}
function setStationsOfProject() {
  const project = current;
  stationsOfProject.hidden = project === undefined;
  if (project === undefined) return;
  const { stations } = kitchenOf(project);
  const readEntries = stationsViews !== undefined && projectsSeen !== undefined;
  const or = orCooked(project, stations);
  const inProgress = projectSeen(project)?.demenagement ?? null;
  if (stations.length > 0 || or !== undefined) lineOfStationsOfProject.replaceChildren(...(inProgress !== null && inProgress.etape !== "refusee" ? [inMovement(document, inProgress)] : []));
  else lineOfStationsOfProject.textContent = readEntries ? `No station cooks ${project.nom} yet.` : READ_OF("your stations on GitHub");
  setTheMove(project, or, inProgress, readEntries);
  const seenOne = projectSeen(project);
  const retained = setRepositoryHeld(document, { acces: seenOne?.acces ?? null, clone: seenOne?.clone ?? null, refus: seenOne?.refus ?? null, worktree: seenOne?.worktree ?? null, maintenant: Date.now(), copier: (command) => void navigator.clipboard.writeText(command), ouvrir: (url) => void brigade.autoriserSurGitHub(url) });
  repositoryHeld.hidden = retained === null;
  repositoryHeld.replaceChildren(...(retained === null ? [] : [retained]));
  const saysByTheAlert = (seenOne?.acces ?? seenOne?.worktree?.acces ?? seenOne?.refus ?? null) !== null;
  const rows = narrow() && tabOf(project) !== RAIL;
  const onStations = tabOf(project) === STATIONS;
  lineOfStationsOfProject.hidden = onStations || lineOfStationsOfProject.childElementCount === 0;
  if (onStations) for (const pose of [moveSays, choiceOfMove]) pose.hidden = true;
  stationsOfProject.hidden =
    rows ||
    (itselfLit(project) && (repositoryHeld.hidden || saysByTheAlert) && theMove.now?.projet !== project.nom) ||
    (onStations && repositoryHeld.hidden) ||
    ((repositoryHeld.hidden || saysByTheAlert) && theMove.now?.projet !== project.nom && moveSays.hidden && lineOfStationsOfProject.hidden);
}
/** @param {Project} project @param {boolean} [keep] */
function restTheKnowHow(project, keep = false) {
  if (current?.nom !== project.nom || active() !== undefined || tabOf(project) !== KNOW_HOW) return;
  gestureOfKnowHow = !keep;
  try {
    setRail(project);
  } finally {
    gestureOfKnowHow = false;
  }
}
let gestureOfKnowHow = false;
function draw() {
  band.hidden = true;
  rail.hidden = true;
  setStationsOfProject();
  if (current !== undefined && readOnlyOf(current) !== undefined) state.dataset.lectureSeule = "";
  else delete state.dataset.lectureSeule;
  if (current === undefined) return;
  setTheBand(current);
  setRail(current);
}
const KEY_OF_THE_SCREEN = "brigade.ecran";
function holdTheScreen() {
  const screen = current !== undefined ? { projet: current.nom } : adds ? { ajout: true } : {};
  try {
    window.sessionStorage?.setItem(KEY_OF_THE_SCREEN, JSON.stringify(screen));
  } catch {}
}
function resumeTheScreen() {
  /** @type {{ projet?: unknown, ajout?: unknown, station?: unknown, page?: unknown }} */
  let readOne = {};
  try {
    readOne = JSON.parse(window.sessionStorage?.getItem(KEY_OF_THE_SCREEN) ?? "{}") ?? {};
  } catch {
    return;
  }
  const project = configuration.projets.find(({ nom: name }) => name === readOne.projet);
  if (project !== undefined) current = project;
  else if (readOne.ajout === true) adds = true;
}
function mark() {
  holdTheScreen();
  const refuses = configuration.refus !== undefined;
  const shownEntry = adds ? [...bar.children].findIndex(({ id }) => id === "entree-ajout") : current === undefined ? 0 : configuration.projets.indexOf(current) + 1;
  [...bar.children].forEach((entry, rank) => (entry.ariaCurrent = String(rank === shownEntry)));
  if (sheet.one !== undefined && sheet.one.project.nom !== current?.nom) sheet.close();
  all.hidden = refuses || adds || current !== undefined;
  if (current !== undefined || adds) questionAsked = undefined;
  const onTheQuestion = narrow() && !all.hidden && questionAsked !== undefined;
  questionOpen.hidden = !onTheQuestion;
  if (onTheQuestion) {
    all.hidden = true;
    renderTheQuestion();
  }
  addition.hidden = !adds;
  tint();
  principal.hidden = !refuses && current === undefined;
  columnSecond.hidden = current === undefined;
  setTheRequestOfStationHere();
}
function openAll() {
  current = undefined;
  adds = false;
  mark();
  setHome();
  all.replaceChildren(headOfTheHome, blockOfProjects);
  brigade.tous(++request);
}
const theOpening = holdTheOpening({
  pont: brigade,
  adds: () => adds,
  phone: () => phoneSeen,
  setTheAddition: () => theAddition.setTheAddition(),
  readTheRepositories: () => theAddition.readTheRepositories(),
  setOpinion,
  projectOf,
  open: (project) => open(project),
});
/** @param {Project} project @param {string} repository @param {readonly string[]} servedHere */
function servedByOneStation(project, repository, servedHere) {
  const said = projectSeen(project)?.cuitSur;
  return (
    lists(servedHere, repository) ||
    (stationsViews?.stations ?? []).some(({ projets: projects }) => projects.includes(project.nom)) ||
    (said !== undefined && said !== null) ||
    project.ici === true
  );
}
function setTheRequestOfStationHere() {
  const project = current;
  const close = () => {
    sectionOfTheRequest.hidden = true;
    sectionOfTheRequest.replaceChildren();
  };
  if (project === undefined || readOnlyOf(project) !== undefined) return close();
  const name = project.nom;
  const repository = project.depot ?? projectSeen(project)?.depot;
  const state = requestsOfStation.de(name);
  if (state === undefined || repository === undefined) return close();
  const servedHere = depotsServedHere();
  if (state.etape === "a-juger") {
    if (servedHere === undefined || stationsViews === undefined) return close();
    const served = servedByOneStation(project, repository, servedHere);
    return requestsOfStation.juger(name, served);
  }
  const choice = choiceOfStation({
    ici: servedHere !== undefined,
    hote: WORKSTATION.nom === THIS_COMPUTER ? "" : WORKSTATION.nom,
  });
  sectionOfTheRequest.replaceChildren(
    setTheRequestOfStation(
      document,
      { depot: repository, etat: state, choix: choice },
      {
        choisir: async (oneOf) => {
          if (requestsOfStation.de(name)?.etape === "enCours") return;
          requestsOfStation.choisir(name, oneOf.cle);
          const rendered = await addTheStation(oneOf.nom, () => (oneOf.cle === HERE ? serveHereTheRepository(repository) : Promise.resolve({ refus: `${oneOf.nom} is no longer one of your stations` })));
          requestsOfStation.choisi(name, rendered, { nom: oneOf.nom, ici: oneOf.cle === HERE, absente: oneOf.horsLigne });
        },
        ecarter: () => requestsOfStation.ecarter(name),
        fermer: () => requestsOfStation.fermer(name),
      },
    ),
  );
  sectionOfTheRequest.hidden = false;
}
const theAddition = holdTheAddition(document, {
  pont: brigade,
  screen: addition,
  opening: theOpening,
  adds: () => adds,
  enter: () => {
    current = undefined;
    adds = true;
  },
  phone: () => phone,
  mark,
  projectOf,
  readOnlyOf,
  repositories,
  readTheRepository,
});
const { openAddition, followTheSetup } = theAddition;

const open = holdTheOpeningOfProject({
  pont: brigade,
  enter: (project) => {
    current = project;
    notWritten = notWrittenSecond = "";
    adds = false;
  },
  current: () => current,
  nextRequest: () => ++request,
  mark,
  draw,
  show,
  settings,
  servedOnes,
  receive,
  rightOf: (project) => aRight.get(project),
  focus: (id) => (aFocus = id),
});

/** @param {number} id */
function forget(id) {
  const closedOne = views.get(id);
  closedOne?.xterm.dispose();
  closedOne?.cadre.remove();
  views.delete(id);
  closed.add(id);
}

let terminalsFoundAgain = false;
brigade.surSortie((id, data) => {
  if (terminalsFoundAgain && !closed.has(id)) vue(id).xterm.write(data);
});
brigade.surEtat((terminal) => {
  if (terminal.genre === "shell" && terminal.arrete) {
    forget(terminal.id);
    if (aRight.get(terminal.projet) === terminal.id) aRight.delete(terminal.projet);
  } else receive(terminal);
  show();
});
brigade.surFaits((receivedOne) => {
  if (receivedOne.demande !== factsRequest) return;
  inRead.delete(receivedOne.projet);
  const outsideLine = !("tableau" in receivedOne) && "horsLigne" in receivedOne && receivedOne.horsLigne === true;
  if (outsideLine) outsideLines.set(receivedOne.projet, outsideLines.get(receivedOne.projet) ?? receivedOne.a);
  else outsideLines.delete(receivedOne.projet);
  const keptOne = heldOnes.get(receivedOne.projet);
  const missed = !("tableau" in receivedOne) && !outsideLine;
  if ("tableau" in receivedOne) stale.delete(receivedOne.projet);
  else if (missed && keptOne !== undefined && "tableau" in keptOne) stale.set(receivedOne.projet, { depuis: stale.get(receivedOne.projet)?.depuis ?? receivedOne.a, raison: reasonOfTheFailure(receivedOne) });
  if (outsideLine && (keptOne === undefined || !("tableau" in keptOne))) heldOnes.delete(receivedOne.projet);
  else if (!((outsideLine || missed) && keptOne !== undefined && "tableau" in keptOne)) heldOnes.set(receivedOne.projet, receivedOne);
  markPill(receivedOne.projet);
  followTheSetup(receivedOne.projet);
  renderTheQuestion();
  if (current === undefined && !adds) setHome();
  if (current?.nom === receivedOne.projet) {
    draw();
    setStationsOfProject();
  }
});
brigade.surMiseAJour((seenOne) => {
  updateVue = seenOne;
  bannerOfVersion.suivre(seenOne);
});
const bannerOfVersion = holdBanner(element("nouvelle-version"), document, { telecharger: (url) => brigade.telechargerVersion(url), installer: () => brigade.installerMiseAJour() });
brigade.surAvisDeVersion((opinion) => bannerOfVersion.recevoir(opinion));
void Promise.resolve(brigade.avisDeVersion()).then((opinion) => bannerOfVersion.recevoir(opinion), () => undefined);
const noticeOfBackground = element("avis-de-fond");
let seenAfterWelcome = false;
let noticeMarked = false;
const markBackgroundNoticeSeen = () => { if (!noticeMarked) { noticeMarked = true; void brigade.avisDeFondVu?.(); } };
/** @param {{ title: string, body: string } | undefined} notice */
const showBackgroundNotice = (notice) => {
  if (notice === undefined || !noticeOfBackground.hidden) return;
  const title = document.createElement("strong");
  title.textContent = notice.title + ". ";
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "OK";
  close.addEventListener("click", () => { markBackgroundNoticeSeen(); noticeOfBackground.replaceChildren(); noticeOfBackground.hidden = true; });
  noticeOfBackground.replaceChildren(title, notice.body, " ", close);
  noticeOfBackground.hidden = false;
  if (element("bienvenue").hidden) markBackgroundNoticeSeen(); else seenAfterWelcome = true;
};
brigade.surAvisDeFond?.(showBackgroundNotice);
void Promise.resolve(brigade.avisDeFond?.()).then(showBackgroundNotice, () => undefined);
waitForQuiet(bannerOfVersion, brigade.finDuSilence?.());
brigade.surStations((seenOne) => {
  stationsViews = seenOne;
  setTheRequestOfStationHere();
  setStationsOfProject();
  if (current !== undefined) setCooking(current);
  restTheTabStations();
});
brigade.surAccueil((seenOne) => {
  homeSeen = seenOne;
  if (current !== undefined) setCooking(current);
  restTheTabStations();
  if (current !== undefined || adds) return;
  setHome();
});
brigade.surProjetsDesStations((seenOne) => {
  projectsSeen = seenOne;
  setStationsOfProject();
  if (current !== undefined) {
    const before = alertOfKitchen.hidden;
    setCooking(current);
    restTheLabelOfStation(current);
    if (before !== alertOfKitchen.hidden) setRail(current);
    else restTheTabStations();
  }
});
new ResizeObserver(() => {
  if (!thread.hidden) showsARight()?.ajuste.fit();
}).observe(thread);

const SLIDES = "application/x-brigade-projet";
/** @type {{ nom: string, rang: number | undefined } | undefined} */
let slides;
/** @param {DragEvent} event */
const slidesHere = (event) => slides !== undefined && event.dataTransfer?.types.includes(SLIDES) === true;

/** @param {HTMLElement} entry @param {Project} project */
function renderTidyable(entry, project) {
  entry.draggable = true;
  entry.addEventListener("dragstart", (event) => {
    slides = { nom: project.nom, rang: undefined };
    event.dataTransfer?.setData(SLIDES, project.nom);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    entry.classList.toggle("glissee", true);
  });
  entry.addEventListener("dragover", (event) => {
    if (slides === undefined || !slidesHere(event)) return;
    const of = configuration.projets.findIndex(({ nom: name }) => name === slides?.nom);
    const to = configuration.projets.indexOf(project);
    slides.rang = of === to ? undefined : to;
    markRepository(bar, slides.rang === undefined ? undefined : entry, of > to ? "avant" : "apres");
  });
  entry.addEventListener("drop", (event) => {
    if (!slidesHere(event) || slides?.nom !== project.nom || slides.rang !== undefined) return;
    event.preventDefault();
    event.stopPropagation();
    finishSlides();
    void open(project);
  });
  entry.addEventListener("dragend", finishSlides);
}

function finishSlides() {
  slides = undefined;
  markRepository(bar, undefined, "avant");
  for (const entry of bar.children) entry.classList.toggle("glissee", false);
}

bar.addEventListener("dragover", (event) => {
  if (!slidesHere(event) || event.dataTransfer === null) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "move";
});
bar.addEventListener("drop", (event) => {
  if (slides === undefined || !slidesHere(event)) return;
  event.preventDefault();
  const { nom: name, rang: rank } = slides;
  finishSlides();
  if (rank !== undefined) void tidy(name, rank);
});
bar.addEventListener("dragleave", (event) => {
  if (slides === undefined || bar.contains(/** @type {Node | null} */ (event.relatedTarget))) return;
  slides.rang = undefined;
  markRepository(bar, undefined, "avant");
});

/** @param {string} name @param {number} rank */
async function tidy(name, rank) {
  const refusal = await brigade.ranger(name, rank);
  if (refusal !== undefined) setOpinion({ titre: `“${name}” was not moved in the bar`, lignes: [refusal] });
}

function display() {
  review.hidden = configuration.nonRelu === undefined;
  review.textContent = configuration.nonRelu === undefined ? "" : [
    `${configuration.chemin} changed, and could not be re-read:`,
    `  → ${configuration.nonRelu}`,
    "Your projects are the ones from before, and nothing is closed. The app re-reads it as soon as it changes.",
  ].join("\n");
  for (const name of [...heldOnes.keys()]) if (!configuration.projets.some((project) => project.nom === name)) heldOnes.delete(name);
  pills.clear();
  bar.replaceChildren(
    ...configuration.projets.map((project) => {
      const entry = icon("", project.nom, () => void open(project));
      const label = document.createElement("span");
      label.className = "sigle-de-case";
      label.textContent = project.etiquette;
      entry.append(label);
      renderTidyable(entry, project);
      entry.classList.toggle("refuse", project.refus !== undefined);
      const tab = project.couleurs?.onglet;
      entry.classList.toggle("teinte", tab !== undefined);
      if (tab !== undefined) entry.style.setProperty("--teinte", tab);
      if (itselfLit(project)) {
        const setOne = brandOfPill(document, undefined, { coin: true });
        entry.append(setOne);
        pills.set(project.nom, setOne);
        markPill(project.nom);
      }
      return entry;
    }),
  );
  bar.append(...(configuration.partages ?? []).map((shared) => {
    const entry = icon("", shared.illisible === undefined ? `${shared.nom} · no folder on ${THIS_COMPUTER}` : `${shared.nom} · 404`, () => setOpinion({ titre: shared.nom, lignes: [shared.illisible ?? `No folder on ${THIS_COMPUTER}: it is prepared when you open the project here.`] }));
    entry.classList.toggle("refuse", true);
    entry.classList.toggle("partage", true);
    entry.classList.toggle("illisible", shared.illisible !== undefined);
    entry.textContent = shared.sigle;
    return entry;
  }));
  readTheFacts(false);
  if (configuration.refus !== undefined) {
    current = undefined;
    adds = false;
    mark();
    message.textContent = [
      "The app could not read your projects file, and does not touch it.",
      "",
      configuration.chemin,
      `  → ${configuration.refus}`,
      "",
      "Its shape — nothing in it is to be copied as is, each value between < > is to be replaced:",
      "",
      example,
      "",
      "The app re-reads this file as soon as it changes: fix it, and it follows.",
    ].join("\n");
    return show();
  }
  const entry = icon("", "All projects", openAll);
  entry.id = "entree-tous";
  entry.append(logoOfBrigade());
  const foot = icon("+", ADD_ONE_PROJECT, openAddition);
  foot.id = "entree-ajout";
  bar.prepend(entry);
  bar.append(foot);
  if (configuration.listePasAJour !== undefined) {
    const late = document.createElement("span");
    late.id = "liste-pas-a-jour";
    late.textContent = configuration.listePasAJour.lueLe === null ? "not up to date" : `not up to date\nlist of ${new Date(configuration.listePasAJour.lueLe).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
    bar.append(late);
  }

  const same = configuration.projets.find((project) => project.nom === current?.nom);
  const expected = theOpening.takeTheOpened(projectOf);
  if (expected !== undefined) void open(expected);
  else if (same !== undefined) void open(same);
  else if (adds) openAddition();
  else openAll();
  show();
}

const startup = await brigade.demarrage();
WORKSTATION = startup.poste ?? WORKSTATION;
const example = startup.exemple;
PALETTE = startup.palette;
HEADINGS = startup.rubriques;
stationsViews ??= startup.stations;
projectsSeen ??= startup.projetsDesStations;
homeSeen ??= startup.accueil;
updateVue ??= startup.miseAJour;
bannerOfVersion.suivre(updateVue);
if (brigade.migration !== undefined) void holdMigration(element("migration"), document, brigade);
let configuration = startup.configuration;
if (configuration.projets.length === 0 && startup.telephone === undefined && brigade.prerequis !== undefined) {
  theDemo.hold();
  void holdWelcome(element("bienvenue"), document, { pont: /** @type {any} */ (brigade), apres: () => (theDemo.release(), setHome(), seenAfterWelcome && markBackgroundNoticeSeen()) });
}
if (brigade.iconeDeFond !== undefined) {
  void settings.readTheIcon();
  setInterval(() => void settings.readTheIcon(), 60_000);
}
const phone = startup.telephone;
phoneSeen = phone;
brigade.surTelephone?.((seenOne) => {
  phoneSeen = seenOne;
  if (current === undefined && !adds) setHome();
});
brigade.surOuvrirProjet(async (name) => {
  const project = configuration.projets.find((candidate) => candidate.nom === name);
  if (project === undefined) return;
  if (current?.nom !== name) await open(project);
  if (current?.nom !== name) return;
  if (sheet.one !== undefined) sheet.close();
});
brigade.surOuvrirCarte?.((name, ticket) => void openTicketSinceTheCosts(name, ticket));
holdConnectionOfPhone(element("connexion-github"), frameOfApp, document, phone, {
  pont: brigade,
  apres: (account) => {
    phoneSeen = { github: { compte: account } };
    openAll();
    show();
  },
});
await Promise.all(["13px", "bold 13px"].map((body) => document.fonts.load(`${body} ${token("--police-mono")}`))).catch(() => undefined);
await findAgainTheTerminals(brigade, { receive, write: (id, text) => vue(id).xterm.write(text) });
terminalsFoundAgain = true;
resumeTheScreen();
display();
brigade.surConfiguration((receivedOne, gone) => {
  for (const id of gone) {
    forget(id);
    for (const [project, shell] of aRight) if (shell === id) aRight.delete(project);
  }
  configuration = receivedOne;
  if (servedOnes.etat !== undefined) setTheProjectsServedHere();
  display();
});
