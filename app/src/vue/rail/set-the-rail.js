// @ts-check
import { setThePause } from "../agents/github-pause.js";
import { waitExhausted, RAIL_NOT_READ } from "../wait/wait-of-rail.js";
import { nameOfStep } from "./name-of-step.js";
import { hourOf, ageOfRail } from "./age-of-rail.js";
import { tellTheRead, setTheRead } from "./read-stale.js";
import { reasonOfTheFailure } from "./reason-of-failure.js";
import { setTheStateLine, setTheEpicBand } from "../project/top/top.js";
import { tidyTheRail } from "../todo/todo.js";
import { setTheDirectionCard } from "../components/card/todo-direction.js";
import { setThePlayCard } from "../components/card/todo-play.js";
import { setTheOthers } from "../todo/others.js";
import { setTheLooks } from "../todo/look.js";
import { setTheUnasked } from "../todo/not-asked.js";
import { narrowBoard } from "../project/narrow/narrow.js";
import { kitchenBoardGrid } from "../kitchen-board/kitchen-board.js";
import { lineOfHiddenColumns } from "../kitchen-board/hidden-columns.js";
import { cardOfBoard } from "../components/card/of-board.js";
import { aOneAction, whatAwaitingYou, setTheTodo } from "../kitchen/kitchen.js";
import { STATIONS, AGENTS, KNOW_HOW } from "../project/menu/menu.js";
import { forgetTheAnswersStale } from "./forget-answers-stale.js";
import { signOutsideLine } from "./sign-outside-line.js";
import { AT_PHONE, olderKitchen, refusedKitchen, obtainedInOneLine } from "./lines-of-kitchen.js";

/** @typedef {import("../../bar.ts").Shown} Configuration */
/** @typedef {Configuration["projets"][number]} Project */

/** @param {any} env */
export function holdTheRail(env) {
  const { draftsOfLooks, document, rail, tabOf, agentsOfProject, tokensBand, knowledgeOfProject, outsideLines, stale, heldOnes, waitsOfRail, markRead, closeCard, block, button, itselfLit, sayOfNoRail, alertOfKitchen, panelAFicher, setCooking, setTabStations, renderCardOfOthers, openIssue, openPr, openDesign, openCard, cardOnTheRail, readOnlyOf, unfoldsOf, foldsOfTodo, othersUnfolded, opinionOfRepository, setTheCardsResolved, followCard, followBoardCard, readTheFacts, signStale, freshness, narrow, brigade, STATION_STOPPED, RAIL } = env;
  /** @type {Map<string, string>} */
  const columnsChosen = new Map();
  let railPoseOf = "";
  /** @type {Map<string, HTMLElement>} */
  const rows = new Map();

  /** @param {Project} project */
  function setTheRail(project) {
    const held = heldOnes.get(project.nom);
    rail.hidden = false;
    const tab = tabOf(project);
    rail.dataset.onglet = [STATIONS, AGENTS, KNOW_HOW].includes(tab) ? tab : RAIL;
    rail.ariaLabel = tab === STATIONS ? "The stations" : tab === AGENTS ? "The agents" : tab === KNOW_HOW ? "The know-how" : "The rail";
    if (tab === STATIONS) {
      setCooking(project);
      const resumption = resumptionOfKeyboard();
      setTabStations(project);
      return renderTheKeyboard(resumption);
    }
    if (tab === AGENTS) {
      agentsOfProject.montrer(project.nom);
      if (rail.children[0] !== agentsOfProject.element) rail.replaceChildren(agentsOfProject.element);
      return;
    }
    if (tab === KNOW_HOW) {
      setCooking(project);
      const tape = /** @type {HTMLElement | null} */ (document.activeElement);
      if (!env.gestureOfKnowHow() && tape?.tagName === "INPUT" && rail.contains(tape)) return;
      rail.replaceChildren(knowledgeOfProject(project).poser());
      return;
    }
    const outsideLine = outsideLines.get(project.nom);
    const outdated = stale.get(project.nom);
    delete rail.dataset.horsLigne;
    markRead(project);
    if (rail.hidden && env.openOne() !== undefined) closeCard();
    if (rail.hidden) return rail.replaceChildren();
    const ofBoard = (held !== undefined && "tableau" in held) || outsideLine !== undefined;
    if (!ofBoard && held !== undefined && "pause" in held && held.pause !== undefined) return rail.replaceChildren(setThePause(document, held.pause));
    const stopped = project.sansStation === true
      ? [block("p", project.cuisineArretee ?? STATION_STOPPED), ...(project.cuisineArretee === undefined || brigade.relancerLaStation === undefined ? [] : [button("Start it again", () => void brigade.relancerLaStation?.())])]
      : [];
    if (!ofBoard && !itselfLit(project)) return rail.replaceChildren(...(project.cuisineRefusee === undefined ? [] : [refusedKitchen(document, project.cuisineRefusee)]), block("h3", sayOfNoRail(project)));
    /** @type {Map<import("../../facts.ts").Card, HTMLElement>} */
    const setEntries = new Map();
    setCooking(project);
    /** @param {(HTMLElement | string)[]} poses */
    const set = (...poses) => rail.replaceChildren(...stopped, ...(alertOfKitchen.hidden ? [] : [alertOfKitchen]), ...(project.cuisineAncienne === undefined ? [] : [olderKitchen(document, project.cuisineAncienne)]), ...(project.cuisineRefusee === undefined ? [] : [refusedKitchen(document, project.cuisineRefusee)]), ...poses);
    if (outsideLine !== undefined && (held === undefined || !("tableau" in held))) return set(signOutsideLine(document, outsideLine));
    if (held === undefined) {
      const exhausted = waitExhausted(waitsOfRail, project.nom, Date.now());
      return set(block("h3", exhausted ? RAIL_NOT_READ : `the rail: first read of ${nameOfStep("facts")} in progress…`));
    }
    waitsOfRail.delete(project.nom);
    const atPhone = env.phoneSeen() !== undefined;
    if (held === undefined || !("tableau" in held)) {
      if (atPhone && held !== undefined && "erreur" in held) return set(block("h3", `the rail is not drawn — tried at ${hourOf(held.a)}`), ...obtainedInOneLine(document, held, AT_PHONE));
      const without = held === undefined ? [] : setTheRead(document, tellTheRead({ reading: null, readAt: null, stale: false, refusal: { kind: "other" } }, { maintenant: Date.now(), essaiA: held.a, titre: held.titre, pourquoi: reasonOfTheFailure(held), panneauVisible: panelAFicher() }));
      return set(setTheStateLine(document, undefined, { now: Date.now(), dim: false }), ...without);
    }
    /** @type {import("../../facts.ts").Column[]} */
    const readEntries = held.tableau.rail.colonnes;
    forgetTheAnswersStale(env.answersHeld, project, readEntries);
    const { colonnes: columns, autres: ofOthers } = tidyTheRail(readEntries);
    const theCards = readEntries.flatMap(({ cartes: itsOwn, autres: ofOthers }) => [...itsOwn, ...(ofOthers ?? [])]);
    /** @param {import("../../facts.ts").Card[]} cards */
    const cardsList = (cards) => {
      const list = document.createElement("ol");
      list.append(
        ...cards.map((cardItem) => {
          const made = renderCardOfOthers(project, cardItem);
          setEntries.set(cardItem, made);
          return made;
        }),
      );
      return list;
    };
    const gestures = {
      openIssue: (/** @type {number} */ ticket) => void openIssue(project, ticket),
      openPr: (/** @type {number} */ ticket) => void openPr(project, ticket),
      showCard: (/** @type {number} */ ticket) => {
        if (todo === undefined) void openIssue(project, ticket);
        else todo.scrollIntoView({ block: "start" });
      },
      openCard: (/** @type {import("../../board/kitchen-board.ts").BoardCard} */ one, /** @type {HTMLElement} */ element) => openCard(project, cardOnTheRail(project.nom, one.ticket) ?? cardOfBoard(one, held.tableau.kitchenBoard?.columns.find((/** @type {{ cards: unknown[] }} */ column) => column.cards.includes(one))?.key ?? ""), element),
    };
    const board = held.tableau.kitchenBoard;
    const grid = board === undefined ? document.createElement("div") : narrow() ? narrowBoard(document, board, gestures, { selected: columnsChosen.get(project.nom), select: (key) => void columnsChosen.set(project.nom, key) }) : kitchenBoardGrid(document, board, gestures);
    const hiddenOnes = board === undefined || narrow() ? undefined : lineOfHiddenColumns(document, grid);
    const todo = setTheTodo(document, {
      cartes: whatAwaitingYou(columns),
      ouvrir: (cardItem) => (cardItem.todo?.design !== undefined ? void openDesign(project, cardItem.ticket, document.activeElement) : openCard(project, cardItem, setEntries.get(cardItem) ?? rail)),
      ...(readOnlyOf(project) === undefined ? { gestes: { etat: (ticket, todo) => env.stateOfTheCard(project, ticket, todo), jouer: (ticket, kind, answer) => env.actionsOfTodo()[kind](project, ticket, answer) } } : {}),
      deplie: { get ouvert() { return unfoldsOf(project.nom).has("todo"); }, set ouvert(yes) { void (yes ? unfoldsOf(project.nom).add("todo") : unfoldsOf(project.nom).delete("todo")); } },
      ...(foldsOfTodo.get(project.nom) ?? foldsOfTodo.set(project.nom, { answered: new Map(), later: new Set() }).get(project.nom)),
    });
    const aSide = [opinionOfRepository(project, "todo")].flatMap((opinion) => opinion ?? []);
    const resolved = setTheCardsResolved(project, held.tableau.rail);
    if (resolved.length > 0) {
      const list = document.createElement("ol");
      list.append(...resolved);
      aSide.push(list);
    }
    const fromOtherPeople = setTheOthers(document, { autres: ofOthers, cartes: cardsList, deplie: othersUnfolded.has(project.nom), deplier: (opened) => void (opened ? othersUnfolded.add(project.nom) : othersUnfolded.delete(project.nom)) });
    if (fromOtherPeople !== undefined) aSide.push(fromOtherPeople);
    const toLookAt = readOnlyOf(project) === undefined ? setTheLooks(document, { cartes: held.tableau.toLookAt ?? [], projet: project.nom, lire: (ticket) => brigade.readLook(project.nom, ticket), ecarter: (ticket) => brigade.dismissLook(project.nom, ticket), remarquer: (ticket, remark) => brigade.remarkOnLook(project.nom, ticket, remark), brouillons: draftsOfLooks, deplie: unfoldsOf(project.nom).has("looks"), deplier: (opened) => void (opened ? unfoldsOf(project.nom).add("looks") : unfoldsOf(project.nom).delete("looks")), telephone: narrow() }) : undefined;
    const afterTodo = [setTheUnasked(document, theCards), toLookAt].flatMap((one) => one ?? []);
    const outsideTodo = document.createElement("div");
    outsideTodo.className = "a-cote-du-todo";
    outsideTodo.append(...aSide);
    const underTheColumns = aSide.length === 0 ? [] : [outsideTodo];
    const { haut: top } = held.tableau;
    const asked = held.tableau.questionDeDirection;
    const directionCard = todo === undefined && asked !== undefined && readOnlyOf(project) === undefined ? [setTheDirectionCard(document, asked, { ask: () => void env.askDirection(project, asked.question), said: env.requestOfDirection(project) })] : [];
    const played = readOnlyOf(project) === undefined ? env.playOf(project, held.tableau.carteJouer) : undefined;
    const playCard = played === undefined ? [] : [setThePlayCard(document, played.card, played.state, { play: () => void env.play(project), write: (text) => env.writePlay(project, text), answer: (text) => void env.answerPlay(project, text) })];
    const headOfProject = top === undefined ? [] : [setTheStateLine(document, top.ligne, { now: Date.now(), dim: outsideLine !== undefined || outdated !== undefined }), ...playCard, ...(todo === undefined ? directionCard : [todo]), ...afterTodo, setTheEpicBand(document, top.epics, (ticket) => void openIssue(project, ticket))];
    if (env.openOne() !== undefined) followCard(theCards, setEntries);
    const resumption = resumptionOfKeyboard();
    const oldOne = rows.get(project.nom);
    const scrolls = oldOne === undefined ? undefined : { gauche: oldOne.scrollLeft, haut: oldOne.scrollTop };
    const sameRail = railPoseOf === project.nom;
    const topOfRail = rail.scrollTop;
    railPoseOf = project.nom;
    if (outsideLine !== undefined) rail.dataset.horsLigne = "";
    /** @param {HTMLElement[]} lines */
    const rereadable = (lines) => {
      if (lines.length === 0 || aOneAction(lines)) return lines;
      const frame = document.createElement("div");
      frame.className = "relisible";
      frame.append(...lines, button("read again", () => readTheFacts()));
      return [frame];
    };
    const status = [rereadable(outsideLine !== undefined ? [signOutsideLine(document, outsideLine)] : outdated !== undefined ? signStale(outdated, held.a) : held.pause !== undefined ? [] : freshness(held.a))].find((lines) => lines.length > 0 && aOneAction(lines)) ?? [];
    const age = held.publieLe === undefined ? undefined : ageOfRail(held.publieLe, held.a);
    if (age !== undefined) for (const carrier of [status[0], grid]) if (carrier !== undefined && !carrier.title) carrier.title = age;
    const lineOfPause = held.pause === undefined ? [] : [setThePause(document, held.pause)];
    tokensBand.lire(project.nom);
    set(...lineOfPause, ...status, tokensBand.element, ...(top === undefined ? [...(todo === undefined ? [] : [todo]), ...afterTodo] : []), ...headOfProject, ...(hiddenOnes === undefined ? [] : [hiddenOnes.line]), grid, ...underTheColumns);
    renderTheKeyboard(resumption);
    followBoardCard(grid);
    placeTheRow(project, grid, sameRail ? scrolls : undefined);
    hiddenOnes?.follow();
    if (sameRail) rail.scrollTop = topOfRail;
  }

  /**
 * @param {Project} project
 * @param {HTMLElement} grid
 * @param {{ gauche: number, haut: number } | undefined} scrolls
 */
  function placeTheRow(project, grid, scrolls) {
    rows.set(project.nom, grid);
    if (narrow() || scrolls === undefined) return;
    grid.scrollLeft = scrolls.gauche;
    grid.scrollTop = scrolls.haut;
  }

  function resumptionOfKeyboard() {
    const tape = /** @type {HTMLInputElement | null | undefined} */ (document.activeElement);
    return tape?.dataset?.cle === undefined ? undefined : { cle: tape.dataset.cle, champ: tape.dataset.champ, debut: tape.selectionStart, fin: tape.selectionEnd };
  }
  /** @param {ReturnType<typeof resumptionOfKeyboard>} resumption */
  function renderTheKeyboard(resumption) {
    if (resumption === undefined) return;
    const resumed = /** @type {HTMLInputElement[]} */ ([...rail.querySelectorAll("input, textarea, li")]).find(({ dataset }) => dataset.cle === resumption.cle && dataset.champ === resumption.champ);
    resumed?.focus();
    if (resumed !== undefined && resumption.debut !== null && resumption.fin !== null) resumed.setSelectionRange?.(resumption.debut, resumption.fin);
  }

  return { setTheRail, poseOf: () => railPoseOf };
}
