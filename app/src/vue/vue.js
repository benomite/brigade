// @ts-check
import { FitAddon } from "@xterm/addon-fit";
import { Terminal as Xterm } from "@xterm/xterm";
import { holdBanner, waitForQuiet } from "./update/banner.js";
import { holdMigration } from "./migration/migration.js";
import { holdWelcome } from "./welcome/welcome.js";
import { holdConnectionOfPhone } from "./connection-github/connection-github.js";
import { holdTheProjectsServedHere, isListed } from "./projects-served/hold-the-projects-served-here.js";
import { holdTheSheet } from "./sheet/hold-the-sheet.js";
import { holdTheSettings } from "./settings/settings.js";
import { button as buttonOfTheFamily } from "./components/button/button.js";
import { created } from "./components/element/element.js";
import { holdTheAgents } from "./agents/agents.js";
import { holdTheTokensBand } from "./tokens/tokens-band.js";
import { openCardOf } from "./components/card/opened.js";
import { conversationsOfCards } from "./sheet/conversations.js";
import { readActions } from "./sheet/actions.js";
import { heldCardOf } from "./components/card/held.js";
import { keepTheKeyboard } from "./keyboard/keep-the-keyboard.js";
import { holdTheDesignReview } from "./design-review/open-design.js";
import { cardsAwaiting, setTheQuestion } from "./home/question.js";
import { stateOfTheCard as stateOfTheCardOf, setTheCardOfTodo as setTheCardOfTodoOf, answerAtTheCard as answerAtTheCardOf } from "./components/card/todo-answer.js";
import { holdTheRepositoryOpinion } from "./project/hold-the-repository-opinion.js";
import { holdTheRestOfKnowHow } from "./know-how/hold-the-rest-of-know-how.js";
import { holdTheRequestOfStationHere } from "./install-project/hold-the-request-of-station.js";
import { holdTheTidyOfTheBar } from "./home/tidy-the-bar.js";
import { holdTheBar, sayOfNotRead, sayOfRefused } from "./home/hold-the-bar.js";
import { holdTheOpinion } from "./project/hold-the-opinion.js";
import { holdTheBackgroundNotice } from "./update/background-notice.js";
import { holdTheTerminalViews } from "./terminal/terminal-views.js";
import { labelOfStation, machinesToOpenOn, setTheNoteOfTheSecond, STATION_STOPPED, tabsOfTheProject, tabsOfTheTerminals } from "./project/tabs-of-project.js";
import { LIST_OF_CHEF } from "./todo/todo.js";
import { narrowScreen } from "./project/narrow/narrow.js";
import { setCooking as setCookingOf } from "./rail/set-cooking.js";
import { sayOfNoRail as sayOfNoRailOf } from "./rail/say-of-no-rail.js";
import { cardOnTheRail as cardOnTheRailOf } from "./rail/card-on-the-rail.js";
import { holdTheRail } from "./rail/set-the-rail.js";
import { holdTheStaleRail } from "./rail/hold-the-stale-rail.js";
import { holdTheCardsResolved } from "./rail/hold-the-cards-resolved.js";
import { holdTheCardsOfOthers } from "./rail/hold-the-cards-of-others.js";
import { holdTheStationsTab } from "./stations/stations-of-project.js";
import { holdTheEnginesAllowed } from "./stations/engines-allowed.js";
import { AGENTS, MENU, KNOW_HOW, STATIONS } from "./project/menu/menu.js";
import { holdTheAdditionOfStation } from "./project/stations/AddStation.js";
import { mountThePanel } from "./project/panel-second/panel-second.js";
import { setBlockOfProjects } from "./home/projects/ProjectsBlock.js";
import { holdTheKitchen } from "./kitchen/hold-the-kitchen.js";
import { holdTheKnowledgeOfProjects } from "./know-how/hold-the-know-how-of-projects.js";
import { findAgainTheTerminals } from "./terminal/terminals-found-again.js";
import { forgetThePhone } from "./connection-github/phone-forgotten.js";
import { holdTheOpening } from "./project/hold-the-opening.js";
import { holdTheAddition } from "./add-project/hold-the-addition.js";
import { holdTheOpeningOfProject } from "./project/hold-the-opening-of-project.js";
import { holdTheHome, colorOfTheHome } from "./home/hold-the-home.js";
import { holdTheDemo } from "./demo/demo.js";
import { tabMemory } from "./tab-memory/tab-memory.js";
import { holdThePhoneSecond } from "./phone-second/phone-second.js";
import { reasonOfTheFailure } from "./rail/reason-of-failure.js";
import { THIS_COMPUTER } from "./lexicon/lexicon.js";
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
/**
 * @template {HTMLElement} T
 * @param {string} id
 * @returns {T}
 */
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
const setOpinion = holdTheOpinion(document, element("avis"));
const settings = holdTheSettings(document, { pont: brigade, projet: () => current, configuration: () => configuration, palette: () => PALETTE, poste: () => WORKSTATION, telephone: () => phone, avis: setOpinion });
const projectsServedHere = holdTheProjectsServedHere(document, {
  pont: brigade,
  section: element("projets-servis"),
  projects: () => configuration.projets,
  workstationName: () => WORKSTATION.nom,
  repositoryOf: (project) => repositoryOf(project),
  afterSet: () => requestOfStationHere.set(),
  rest: () => restTheTabStations(),
});
const { servedOnes, repositoriesServedHere, isServedByThisComputer, serveTheRepository } = projectsServedHere;
const requestOfStationHere = holdTheRequestOfStationHere(document, {
  section: element("installation-projet"),
  current: () => current,
  readOnlyOf: (project) => readOnlyOf(project),
  repositoryOf: (project) => repositoryOf(project),
  projectSeen: (project) => projectSeen(project),
  stationsViews: () => stationsViews,
  workstationName: () => WORKSTATION.nom,
  repositoriesServedHere,
  serveTheRepository,
  locale: () => projectsSeen?.locale ?? null,
  enginesAllowedOf: (project) => enginesAllowed.of(project.nom),
  askStation: (project, station) => askStation(project.nom, station),
});
const { requestsOfStation } = requestOfStationHere;
const enginesAllowed = holdTheEnginesAllowed({
  pont: brigade,
  rest: () => {
    restTheTabStations();
    requestOfStationHere.set();
  },
});
/**
 * @param {string} project
 * @param {string} station
 */
const askStation = (project, station) => brigade.cuireSurUneStation?.(project, station) ?? Promise.resolve({ refus: "this app cannot reach your stations" });
const repositoryOpinion = holdTheRepositoryOpinion(document, {
  pont: brigade,
  band,
  current: () => current,
  itselfLit: (project) => itselfLit(project),
  readOnlyOf: (project) => readOnlyOf(project),
  requestsOfStation,
  setRail: (project) => setRail(project),
});
const { repositories, setTheBand, opinionOfRepository, readTheRepository } = repositoryOpinion;
const restTheKnowHowOf = holdTheRestOfKnowHow({ current: () => current, active: () => active(), tabOf: (project) => tabOf(project), setRail: (project) => setRail(project) });
/** @param {Project} project */
const projectSeen = (project) => projectsSeen?.projets.find(({ nom: name }) => name === project.nom);
/** @param {Project} project */
const repositoryOf = (project) => project.depot ?? projectSeen(project)?.depot ?? "";
/** @param {unknown} error */
const messageOf = (error) => (error instanceof Error ? error.message : String(error));
const additionOfStation = holdTheAdditionOfStation({
  servirIci: (repository) => serveTheRepository(repository),
  cuireSur: askStation,
  rendre: () => restTheTabStations(),
});
function restTheTabStations() {
  if (current !== undefined && tabOf(current) === STATIONS) setRail(current);
}
const alertOfKitchen = Object.assign(created(document, "div"), { id: "alerte-de-cuisine" });
const addition = element("ajout");
const review = element("relecture");
const projectsOfTheHome = Object.assign(created(document, "section"), { id: "accueil-projets", className: "liste", ariaLabel: "Projects" });
const blockOfProjects = setBlockOfProjects(document, projectsOfTheHome);
const headOfTheHome = Object.assign(created(document, "section"), { id: "accueil-tete" });
const stationsOfProject = element("stations-du-projet");
const tokensBand = holdTheTokensBand(document);
const agentsOfProject = holdTheAgents(document, { stations: (name) => { const project = projectOf(name); return project && stationsTab.top(project, Date.now()); } });
/** @type {Set<string>} */
const othersUnfolded = new Set();
/** @type {Map<string, string>} */
const draftsOfLooks = new Map();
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
/** @type {Map<string, { question: string | null, etat: import("./components/card/todo.js").State }>} */
const answersAtCards = new Map();
/** @type {Map<string, string>} */
const draftsOfCards = new Map();
/** @type {Map<string, string | null>} */
const questionsOfDrafts = new Map();
let notWritten = "";
let notWrittenSecond = "";
/** @type {number | undefined} */
let aFocus;
/** @type {import("../home.ts").Home | undefined} */
let homeSeen;
/** @type {import("./bridge.d.ts").Phone | undefined} */
let phoneSeen;
/** @type {Map<string, Drawable>} */
const heldOnes = new Map();
/**
 * @param {{ nom: string }} project
 * @returns {string | undefined}
 */
function readOnlyOf(project) {
  return tableauOf(project.nom)?.lectureSeule?.depot;
}
/** @param {string} name */
const tableauOf = (name) => {
  const held = heldOnes.get(name);
  return held !== undefined && "tableau" in held ? held.tableau : undefined;
};
/**
 * @param {string} name
 * @param {string} wording
 */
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
/** @type {Map<string, { envoi: true } | { parti: string } | { refus: string }>} */
const requestsAtSecond = new Map();
/** @type {Map<string, import("../card-actions.ts").Proposes[] | { sans: string }>} */
const cardsActions = new Map();
const cardsOfOthers = holdTheCardsOfOthers({ document, brigade, rail, heldOnes, current: () => current, setRail, messageOf, sheet: () => sheet, heldCard: () => heldCard, todoEnv: () => todoEnv, requestsAtSecond, openIssue, askAtSecond });
const { renderCardOfOthers, titles } = cardsOfOthers;
const { renderCard, readDetails } = holdTheSheet({ document, brigade, card, rail, content, narrow, button, messageOf, sheet: () => sheet, talks: () => talks, actionsEnv: () => actionsEnv, todoEnv: () => todoEnv, titles: () => titles });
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
/** @type {Map<string, { de: string, vers: string, depuis: number }>} */
const displacementsRequests = new Map();
const kitchen = holdTheKitchen({
  document, brigade, stationsOfProject, current: () => current, projectSeen, stationsViews: () => stationsViews, projectsSeen: () => projectsSeen, workstation: () => WORKSTATION,
  servedByThisComputer: isServedByThisComputer, narrow, tabOf, tabRail: RAIL, tabStations: STATIONS, itselfLit, restTheTabStations, displacementsRequests, button, block, messageOf,
});
const { kitchenOf, orCooked, displacementOf, refusalOfMove, theMove, relocate, openTheChoiceOfMachine, setStationsOfProject } = kitchen;
let WORKSTATION = { nom: THIS_COMPUTER, mac: true };
const { views, vue, forget, token, isClosed } = holdTheTerminalViews({ document, brigade, thread, workstation: () => WORKSTATION, Xterm, FitAddon });
const sectionOfPhoneSecond = element("second-du-telephone");
const phoneSecond = holdThePhoneSecond({ document, brigade, section: sectionOfPhoneSecond, Xterm, FitAddon, token, storage: storageOfTheVue(), stationsSeen: () => stationsViews });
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
  const station = opened === undefined ? undefined : labelOfStationOf(opened);
  labelOfTheStation.hidden = station === undefined;
  labelOfTheStation.textContent = station?.dit ?? "";
  labelOfTheStation.title = station?.survol ?? "";
  tabsOfProject.replaceChildren(
    ...(opened === undefined
      ? []
      : tabsOfTheProject(document, {
          menu: MENU,
          headings: HEADINGS,
          conversation: narrow() ? CONVERSATION_TAB : undefined,
          selectedPage: visible === undefined ? tabOf(opened) : undefined,
          headingShown: headingOf(visible)?.id,
          choosePage: chooseTab,
          chooseHeading: activerHeading,
        })),
  );
  tabsTerminals.replaceChildren(
    ...(current === undefined
      ? []
      : tabsOfTheTerminals(document, {
          right: right?.terminal,
          second: secondOfCurrent()?.terminal,
          shells: ofCurrent().map(({ terminal: shell }) => shell).filter(({ genre: kind }) => kind !== "second"),
          openable,
          showARight,
          openShell,
        })),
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
      : machinesToOpenOn(document, choice, {
          openOn: (machine) => void openOn(choice.projet, machine),
          cancel: () => void ((choiceOfMachine = undefined), show()),
        })),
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
/**
 * @param {boolean} openable
 * @param {Terminal | undefined} shows
 */
function setSecond(openable, shows) {
  const conversation = conversationShown();
  columnSecond.hidden = current === undefined || (narrow() && !conversation);
  panelOfSecond.poser(current?.nom, !narrow());
  center.hidden = conversation;
  principal.toggleAttribute("data-conversation", conversation);
  headOfSecond.hidden = phoneSeen !== undefined;
  const onThePhone = phoneSeen !== undefined;
  if (!onThePhone) setTheNoteOfTheSecond(document, { column: columnSecond, noteElement: noteSecond, project: current, written: notWrittenSecond, shows, openable, resume: (id) => brigade.ecrire(id, "") });
  noteSecond.hidden = onThePhone;
  thread.hidden = !openable || onThePhone;
  sectionOfPhoneSecond.hidden = !(onThePhone && conversation);
  if (current !== undefined && onThePhone && conversation) phoneSecond.enter(current.nom);
  else phoneSecond.leave();
}
/**
 * @param {string} project
 * @param {Terminal} terminal
 */
function keep(project, terminal) {
  receive(terminal);
  if (terminal.genre === "second") aRight.delete(project);
  else aRight.set(project, terminal.id);
  if (project === current?.nom) aFocus = terminal.id;
}
/**
 * @param {string} text
 * @param {(() => void) | undefined} gesture
 * @param {import("./components/button/button.js").Kind} [kind]
 */
function button(text, gesture, kind = "secondaire") {
  return buttonOfTheFamily(document, text, gesture, { sorte: kind });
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
/**
 * @param {string} project
 * @param {string} machine
 */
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
/**
 * @param {string} tag
 * @param {string} text
 * @param {string} [className]
 */
function block(tag, text, className) {
  return created(document, tag, text, className);
}
function tint() {
  document.documentElement.style.setProperty("--accent", (adds ? undefined : current?.couleurs?.accent) ?? "");
}
/**
 * @param {Project} project
 * @param {number} ticket
 * @param {() => Promise<Terminal | { refus: string }>} [write]
 */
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
/**
 * @param {Project} project
 * @param {string} question
 */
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
/** @type {Map<string, { card: import("./components/card/todo-play.js").PlayCard, state: import("./components/card/todo-play.js").PlayState }>} */
const playsOfProjects = new Map();
/** @type {Map<string, string>} */
const commitsAnswered = new Map();
/**
 * @param {Project} project
 * @param {import("./components/card/todo-play.js").PlayCard | undefined} offered
 */
function playOf(project, offered) {
  const held = playsOfProjects.get(project.nom);
  if (offered !== undefined && held?.card.commit !== offered.commit && commitsAnswered.get(project.nom) !== offered.commit) {
    const fresh = { card: offered, state: { launching: false, launched: false, failure: null, draft: "" } };
    playsOfProjects.set(project.nom, fresh);
    return fresh;
  }
  return held;
}
/** @param {Project} project */
function redrawPlay(project) {
  if (current?.nom === project.nom) setRail(project);
  show();
}
/** @param {Project} project */
async function play(project) {
  const held = playsOfProjects.get(project.nom);
  if (held === undefined || held.state.launching) return;
  held.state = { ...held.state, launching: true, failure: null };
  redrawPlay(project);
  try {
    const launch = await brigade.jouer(project.nom);
    held.state = { ...held.state, launching: false, launched: launch.launched, failure: launch.launched ? null : launch.reason };
  } catch (error) {
    held.state = { ...held.state, launching: false, failure: messageOf(error) };
  }
  redrawPlay(project);
}
/**
 * @param {Project} project
 * @param {string} text
 */
function writePlay(project, text) {
  const held = playsOfProjects.get(project.nom);
  if (held !== undefined) held.state = { ...held.state, draft: text };
}
/**
 * @param {Project} project
 * @param {string} text
 */
async function answerPlay(project, text) {
  const held = playsOfProjects.get(project.nom);
  if (held === undefined || (held.state.said !== undefined && "envoi" in held.state.said)) return;
  held.state = { ...held.state, draft: text, said: { envoi: true } };
  redrawPlay(project);
  try {
    const rendered = await brigade.passerLaReponseDeJeuAuSecond(project.nom, held.card.commit, text);
    if ("refus" in rendered) held.state = { ...held.state, said: { refus: rendered.refus } };
    else {
      keep(project.nom, rendered);
      if (rendered.demandeEcrite === true) {
        commitsAnswered.set(project.nom, held.card.commit);
        playsOfProjects.delete(project.nom);
      }
      else held.state = { ...held.state, said: { refus: `nothing was written: ${rendered.note}` } };
    }
  } catch (error) {
    held.state = { ...held.state, said: { refus: `nothing was written: ${messageOf(error)}` } };
  }
  redrawPlay(project);
}
card.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  event.stopPropagation();
  sheet.close();
});
window.addEventListener?.("online", () => {
  if (outsideLines.size > 0) readTheFacts();
});
/** @param {Project} project */
const labelOfStationOf = (project) => labelOfStation(project, counterOf(project.nom, "taken") ?? 0);
/** @param {Project} project */
const sayOfNoRail = (project) => sayOfNoRailOf({ stationsViews, projectsSeen, topOfProject: stationsTab.top }, project);
/**
 * @param {string} name
 * @param {number} ticket
 */
const cardOnTheRail = (name, ticket) => cardOnTheRailOf(tableauOf(name), ticket);
/** @type {Map<string, string | undefined>} */
const labelsOfStation = new Map();
/** @param {Project} project */
function restTheLabelOfStation(project) {
  const said = labelOfStationOf(project)?.dit;
  if (labelsOfStation.get(project.nom) === said && labelsOfStation.has(project.nom)) return;
  labelsOfStation.set(project.nom, said);
  if (current?.nom === project.nom) show();
}
/** @param {Project} project */
function setCooking(project) {
  setCookingOf({ document, alertOfKitchen, open: () => chooseTab(STATIONS) }, projectSeen(project));
}
const stationsTab = holdTheStationsTab({
  document,
  brigade,
  heldOnes,
  projectSeen,
  serverOf,
  servedByThisComputer: isServedByThisComputer,
  depotsServedHere: repositoriesServedHere,
  repositoryOf,
  counterOf,
  tableauOf,
  orCooked,
  kitchenOf,
  displacementOf,
  additionOfStationOf,
  additionOfStation,
  refusalOfMove,
  theMove,
  openTheChoiceOfMachine,
  relocate,
  servedOnes,
  rest: () => restTheTabStations(),
  later: (/** @type {() => void} */ gesture, /** @type {number} */ ms) => setTimeout(gesture, ms),
  narrow,
  current: () => current,
  stationsViews: () => stationsViews,
  projectsSeen: () => projectsSeen,
  workstation: () => WORKSTATION,
  phoneSeen: () => phoneSeen,
  moveSaysFor: () => kitchen.moveSaysFor,
  displacementsRequests,
});
const knowledgeOfProject = holdTheKnowledgeOfProjects(document, { pont: brigade, reposer: (project, keep) => restTheKnowHowOf.rest(/** @type {Project} */ (project), keep) });
const openDesign = holdTheDesignReview({
  document,
  brigade,
  place: reviewOfDesign,
  frameOfApp,
  openers: [rail, questionOpen],
  fallbackOpener: rail,
  repositoryOf,
  narrow,
  openPr,
  readTheFacts,
  refuse: (said) => {
    notWritten = said;
    show();
  },
});
/** @param {Project} project */
function setRail(project) {
  if (keepTheCardInMain(project)) return;
  if ((railOf.poseOf() !== project.nom) || tabOf(project) !== RAIL) for (const name of new Set([project.nom, railOf.poseOf()])) unfoldsOfTop.delete(name);
  setTheRail(project);
  restTheLabelOfStation(project);
}
const { freshness, signStale, waitsOfRail } = holdTheStaleRail({ document, rail, current: () => current, heldOnes, panelAFicher, setRail, every: (poll, ms) => setInterval(poll, ms) });
const { keepTheCardInMain, setTheCardsResolved } = holdTheCardsResolved({ document, rail, heldCard, tableauOf, draftsOfCards, questionsOfDrafts, current: () => current, setRail, openIssue, button });
const railOf = holdTheRail({
  draftsOfLooks, document, rail, tabOf, agentsOfProject, tokensBand, knowledgeOfProject, outsideLines, stale, heldOnes, waitsOfRail, markRead, block, button, itselfLit, sayOfNoRail, alertOfKitchen, panelAFicher, setCooking, renderCardOfOthers, openIssue, openPr, openDesign, cardOnTheRail, readOnlyOf, unfoldsOf, foldsOfTodo, othersUnfolded, opinionOfRepository, setTheCardsResolved, readTheFacts, signStale, freshness, narrow, brigade, STATION_STOPPED, RAIL,
  setTabStations: (/** @type {Project} */ project) => rail.replaceChildren(stationsTab.tab(project)),
  answersHeld: { answers: answersAtCards, drafts: draftsOfCards, questions: questionsOfDrafts },
  stateOfTheCard: (/** @type {Project} */ project, /** @type {number} */ ticket, /** @type {any} */ todo) => stateOfTheCard(project, ticket, todo),
  openOne: () => sheet.one,
  closeCard: () => sheet.close(),
  openCard: (/** @type {Project} */ project, /** @type {import("../facts.ts").Card} */ cardItem, /** @type {HTMLElement} */ back) => sheet.open(project, cardItem, back),
  followCard: (/** @type {import("../facts.ts").Card[]} */ cards, /** @type {Map<import("../facts.ts").Card, HTMLElement>} */ setEntries) => sheet.follow(cards, setEntries),
  followBoardCard: (/** @type {HTMLElement} */ grid) => sheet.followBoard(grid),
  phoneSeen: () => phoneSeen,
  gestureOfKnowHow: restTheKnowHowOf.isGesture,
  actionsOfTodo: () => ACTIONS_OF_TODO,
  askDirection,
  requestOfDirection: (/** @type {Project} */ project) => requestsOfDirection.get(project.nom),
  playOf,
  play,
  writePlay,
  answerPlay,
});
const { setTheRail } = railOf;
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
/**
 * @param {Project} project
 * @param {number} ticket
 * @param {import("../card-todo.ts").CardOfTodo} todo
 */
const stateOfTheCard = (project, ticket, todo) => stateOfTheCardOf(todoEnv, project, ticket, todo);
/**
 * @param {Project} project
 * @param {number} ticket
 * @param {import("../card-todo.ts").Answer} answer
 */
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
/**
 * @param {string} name
 * @param {number} ticket
 */
async function openTicketSinceTheCosts(name, ticket) {
  const project = projectOf(name);
  if (project === undefined) return;
  await open(project);
  if (current !== project) return;
  openCostCard(name, ticket, rail);
}
/**
 * @param {string} name
 * @param {number} ticket
 * @param {HTMLElement} back
 */
function openCostCard(name, ticket, back) {
  const project = configuration.projets.find((candidate) => candidate.nom === name);
  if (project === undefined) return;
  const without = { sans: "not communicated — the rail of this project is not read" };
  const cardItem =
    cardOnTheRail(name, ticket) ??
    { ticket, ouvrable: false, attendu: false, attend: [], dit: [], fiche: { titre: without, priorite: without, issue: without } };
  sheet.open(project, cardItem, back);
}
/**
 * @param {Project} project
 * @param {number} ticket
 */
async function openIssue(project, ticket) {
  notWritten = (await brigade.ouvrirIssue(project.nom, ticket)) ? "" : `issue #${ticket} was not opened: it is no longer in the latest facts read, its address is not https, or the workstation could not open it`;
  show();
}
/**
 * @param {Project} project
 * @param {number} ticket
 */
async function openPr(project, ticket) {
  notWritten = (await brigade.ouvrirPr(project.nom, ticket)) ? "" : `the PR of #${ticket} was not opened: it is no longer among the served tickets of the latest facts read, its address is not https, or the workstation could not open it`;
  show();
}
const theBar = holdTheBar(document, {
  bar,
  configuration: () => configuration,
  heldOnes,
  outsideLines,
  itselfLit,
  renderTidyable: (entry, project) => renderTidyable(entry, project),
  open: (project) => void open(project),
  openAll: () => openAll(),
  openAddition: () => openAddition(),
  setOpinion,
});
const { pill, markPill } = theBar;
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
function additionOfStationOf(project) {
  const repository = repositoryOf(project);
  if (narrow() || repository === "" || readOnlyOf(project) !== undefined) return {};
  const servedHere = repositoriesServedHere();
  return {
    ajout: {
      donnees: {
        projet: project.nom,
        ici: WORKSTATION.nom,
        iciOffert: servedHere !== undefined && !isListed(servedHere, repository),
        depot: repository,
        moteurs: enginesAllowed.of(project.nom),
      },
      etat: additionOfStation.etatDe(project.nom),
      gestes: {
        ouvrir: () => {
          enginesAllowed.forget(project.nom);
          additionOfStation.ouvrir(project.nom);
          void servedOnes.lire().then(restTheTabStations);
        },
        annuler: () => additionOfStation.annuler(project.nom),
        servirIci: () => additionOfStation.servirIci(project.nom, repository, WORKSTATION.nom),
        cuireSur: (/** @type {string} */ station, /** @type {string} */ name) => additionOfStation.cuireSur(project.nom, station, name),
      },
    },
  };
}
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
  if (current === undefined) phoneSecond.leave();
  requestOfStationHere.set();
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

let terminalsFoundAgain = false;
brigade.surSortie((id, data) => {
  if (terminalsFoundAgain && !isClosed(id)) vue(id).xterm.write(data);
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
const noticeOfBackground = holdTheBackgroundNotice(document, { place: element("avis-de-fond"), welcome: element("bienvenue"), brigade });
const showBackgroundNotice = noticeOfBackground.show;
brigade.surAvisDeFond?.(showBackgroundNotice);
void Promise.resolve(brigade.avisDeFond?.()).then(showBackgroundNotice, () => undefined);
waitForQuiet(bannerOfVersion, brigade.finDuSilence?.());
brigade.surStations((seenOne) => {
  stationsViews = seenOne;
  phoneSecond.refresh();
  requestOfStationHere.set();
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

const renderTidyable = holdTheTidyOfTheBar({ bar, pont: brigade, projects: () => configuration.projets, open: (project) => open(project), setOpinion });

function display() {
  review.hidden = configuration.nonRelu === undefined;
  review.textContent = sayOfNotRead(configuration);
  for (const name of [...heldOnes.keys()]) if (!configuration.projets.some((project) => project.nom === name)) heldOnes.delete(name);
  theBar.setTheEntries();
  readTheFacts(false);
  if (configuration.refus !== undefined) {
    current = undefined;
    adds = false;
    mark();
    message.textContent = sayOfRefused(configuration, example);
    return show();
  }
  theBar.setTheEnds();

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
  void holdWelcome(element("bienvenue"), document, { pont: /** @type {any} */ (brigade), apres: () => (theDemo.release(), setHome(), noticeOfBackground.markSeenAfterWelcome()) });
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
  if (servedOnes.etat !== undefined) projectsServedHere.set();
  display();
});
