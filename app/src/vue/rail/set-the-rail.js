// @ts-check
// Le rail d'un projet, posé dans la page : l'onglet Stations, Agents, Know-how, ou le rail lu sur GitHub — TODO en tête, le
// kanban dessous. La vue lui prête ce qu'elle tient (`env`) ; il ne tient que la rangée des colonnes et son défilement.
import { setThePause } from "../cooks/github-pause.js";
import { waitExhausted, RAIL_NOT_READ } from "../wait-of-rail.js";
import { nameOfStep } from "../name-of-step.js";
import { hourOf, ageOfRail } from "../rail-age.js";
import { tellTheRead, setTheRead } from "../rail-read-stale.js";
import { reasonOfTheFailure } from "../reason-of-failure.js";
import { setTheStateLine, setTheEpicBand } from "../project/top/top.js";
import { tidyTheRail } from "../todo/todo.js";
import { setTheDirectionCard } from "../todo-card/direction-card.js";
import { setTheOthers } from "../todo/others.js";
import { setTheLooks } from "../todo/look.js";
import { setTheUnasked } from "../todo/not-asked.js";
import { narrowBoard } from "../project/narrow/narrow.js";
import { kitchenBoardGrid } from "../kitchen-board/kitchen-board.js";
import { cardOfBoard } from "../card-of-board.js";
import { aOneAction, whatAwaitingYou, setTheTodo } from "../kitchen/kitchen.js";
import { STATIONS, AGENTS, KNOW_HOW } from "../project/menu/menu.js";
import { forgetTheAnswersStale } from "./forget-answers-stale.js";
import { signOutsideLine } from "./sign-outside-line.js";

/** @typedef {import("../../bar.ts").Shown} Configuration */
/** @typedef {Configuration["projets"][number]} Project */

/**
 * @param {any} env ce que la vue tient et prête au rail : ses éléments, ses cartes lues, ses gestes ; les valeurs qui changent
 * (`openOne`, `phoneSeen`, `gestureOfKnowHow`, `actionsOfTodo`) sont des fonctions qui les lisent à l'appel.
 */
export function holdTheRail(env) {
  const { draftsOfLooks, document, rail, tabOf, agentsOfProject, knowledgeOfProject, outsideLines, stale, heldOnes, waitsOfRail, markRead, closeCard, block, button, refusedKitchen, olderKitchen, itselfLit, sayOfNoRail, alertOfKitchen, obtainedInOneLine, panelAFicher, setCooking, setTabStations, renderCardOfOthers, openIssue, openPr, openDesign, openCard, cardOnTheRail, readOnlyOf, unfoldsOf, foldsOfTodo, othersUnfolded, opinionOfRepository, setTheCardsResolved, followCard, followBoardCard, readTheFacts, signStale, freshness, narrow, brigade, AT_PHONE, STATION_STOPPED, RAIL } = env;
  /** @type {Map<string, string>} */
  const columnsChosen = new Map();
  // Les projets dont la rangée des colonnes a déjà été placée à l'ouverture : ensuite, la lecture suivante garde le défilement du chef.
  const rowsPlaced = new Set();
  // Le projet et l'onglet que le rail montrait à sa dernière pose : redessiné pour le même, il garde le défilement de la
  // page — un clic sur une carte (« Give it to a station ») ne la ramène pas en haut.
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
    // Agents : l'onglet tenu par agents/, relu pour un autre projet ; posé une fois, il garde le champ où le chef écrit.
    if (tab === AGENTS) {
      agentsOfProject.montrer(project.nom);
      if (rail.children[0] !== agentsOfProject.element) rail.replaceChildren(agentsOfProject.element);
      return;
    }
    // Know-how : le bloc du savoir-faire, lu sur GitHub (know-how/), posé seul ; un champ en cours de frappe n'est pas reposé.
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
    // Aucune station connue ne sert le projet : la page dit pourquoi. Sur Rail, son rail se lit quand même sur GitHub : lu, c'est le même
    // rail que celui d'un projet servi ici, TODO en tête avec ses cartes et leurs gestes. Hors ligne, le signe seul, comme pour tout rail.
    const ofBoard = (held !== undefined && "tableau" in held) || outsideLine !== undefined;
    // Le quota de GitHub retient la lecture, sans rail gardé : ce n'est pas qu'aucune station ne sert le projet.
    if (!ofBoard && held !== undefined && "pause" in held && held.pause !== undefined) return rail.replaceChildren(setThePause(document, held.pause));
    const stopped = project.sansStation === true
      ? [block("p", project.cuisineArretee ?? STATION_STOPPED), ...(project.cuisineArretee === undefined || brigade.relancerLaStation === undefined ? [] : [button("Start it again", () => void brigade.relancerLaStation?.())])]
      : [];
    if (!ofBoard && !itselfLit(project)) return rail.replaceChildren(...(project.cuisineRefusee === undefined ? [] : [refusedKitchen(project.cuisineRefusee)]), block("h3", sayOfNoRail(project)));
    // Le bon posé pour chaque carte, celles des stations comprises : celui de la fiche ouverte y reprend le clavier.
    /** @type {Map<import("../../facts.ts").Card, HTMLElement>} */
    const setEntries = new Map();
    setCooking(project);
    /** @param {(HTMLElement | string)[]} poses */
    const set = (...poses) => rail.replaceChildren(...stopped, ...(alertOfKitchen.hidden ? [] : [alertOfKitchen]), ...(project.cuisineAncienne === undefined ? [] : [olderKitchen(project.cuisineAncienne)]), ...(project.cuisineRefusee === undefined ? [] : [refusedKitchen(project.cuisineRefusee)]), ...poses);
    if (outsideLine !== undefined && (held === undefined || !("tableau" in held))) return set(signOutsideLine(document, outsideLine));
    // Ce que dit le rail qui n'est pas lu : la carte du projet le dit déjà, sur Cooks.
    if (held === undefined) {
      // Une minute sans rien lu : la page le dit, elle n'attend pas toujours.
      const exhausted = waitExhausted(waitsOfRail, project.nom, Date.now());
      return set(block("h3", exhausted ? RAIL_NOT_READ : `the rail: first read of ${nameOfStep("facts")} in progress…`));
    }
    waitsOfRail.delete(project.nom);
    // La box ne répond pas : rien de ce que dit le rail n'est lu à neuf. Il garde sa dernière lecture, marquée, et les tickets `fire`
    // que GitHub dit encore passent au-dessus (fire.ts) ; le téléphone ne lit pas GitHub : rien n'y passe.
    const atPhone = env.phoneSeen() !== undefined;
    if (held === undefined || !("tableau" in held)) {
      // Le téléphone n'a pas de panneau à droite : ce qui a été obtenu se dit sous le titre, en une ligne, son détail au survol.
      if (atPhone && held !== undefined && "erreur" in held) return set(block("h3", `the rail is not drawn — tried at ${hourOf(held.a)}`), ...obtainedInOneLine(project, held, AT_PHONE));
      // Sans rien lu : une ligne d'erreur, sans renvoi ; ce que l'app a obtenu s'y ajoute si le panneau est à l'écran.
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
    // Le kanban d'un projet, tiré des labels seuls (kitchen-board/). Le TODO du chef reste la ligne au-dessus des colonnes.
    const gestures = {
      openIssue: (/** @type {number} */ ticket) => void openIssue(project, ticket),
      openPr: (/** @type {number} */ ticket) => void openPr(project, ticket),
      // A card's question waits at the top of the project, in the chef's TODO: go there, or to the issue when there is no TODO.
      showCard: (/** @type {number} */ ticket) => {
        if (todo === undefined) void openIssue(project, ticket);
        else todo.scrollIntoView({ block: "start" });
      },
      openCard: (/** @type {import("../../board/kitchen-board.ts").BoardCard} */ one, /** @type {HTMLElement} */ element) => openCard(project, cardOnTheRail(project.nom, one.ticket) ?? cardOfBoard(one, held.tableau.kitchenBoard?.columns.find((/** @type {{ cards: unknown[] }} */ column) => column.cards.includes(one))?.key ?? ""), element),
    };
    const board = held.tableau.kitchenBoard;
    // A narrow screen: the six columns as a 3x2 grid of tiles, a tap showing a column's cards; the choice is kept per project.
    const grid = board === undefined ? document.createElement("div") : narrow() ? narrowBoard(document, board, gestures, { selected: columnsChosen.get(project.nom), select: (key) => void columnsChosen.set(project.nom, key) }) : kitchenBoardGrid(document, board, gestures);
    // Le TODO du chef : une ligne, « 2 wait for you », dont un clic montre les tickets parked pour lui, une entrée chacun (question,
    // boutons, numéro qui ouvre sa carte). Un projet en lecture seule : ses cartes se lisent, aucun bouton ne les tranche d'ici.
    const todo = setTheTodo(document, {
      cartes: whatAwaitingYou(columns),
      ouvrir: (cardItem) => (cardItem.todo?.design !== undefined ? void openDesign(project, cardItem.ticket, document.activeElement) : openCard(project, cardItem, setEntries.get(cardItem) ?? rail)),
      ...(readOnlyOf(project) === undefined ? { gestes: { etat: (ticket, todo) => env.stateOfTheCard(project, ticket, todo), jouer: (ticket, kind, answer) => env.actionsOfTodo()[kind](project, ticket, answer) } } : {}),
      deplie: { get ouvert() { return unfoldsOf(project.nom).has("todo"); }, set ouvert(yes) { void (yes ? unfoldsOf(project.nom).add("todo") : unfoldsOf(project.nom).delete("todo")); } },
      ...(foldsOfTodo.get(project.nom) ?? foldsOfTodo.set(project.nom, { answered: new Map(), later: new Set() }).get(project.nom)),
    });
    // À côté du TODO, hors des colonnes : le projet pas préparé pour Brigade, qui n'est pas un ticket ; les réponses tapées sur une
    // carte partie entre-temps, résolues ; puis ce qui attend un autre humain du projet, replié.
    const aSide = [opinionOfRepository(project, "todo")].flatMap((opinion) => opinion ?? []);
    const resolved = setTheCardsResolved(project, held.tableau.rail);
    if (resolved.length > 0) {
      const list = document.createElement("ol");
      list.append(...resolved);
      aSide.push(list);
    }
    const fromOtherPeople = setTheOthers(document, { autres: ofOthers, cartes: cardsList, deplie: othersUnfolded.has(project.nom), deplier: (opened) => void (opened ? othersUnfolded.add(project.nom) : othersUnfolded.delete(project.nom)) });
    if (fromOtherPeople !== undefined) aSide.push(fromOtherPeople);
    // What the pass merged and the chef looks at afterwards: apart, never counted, never blocking. A project read only shows no gesture.
    const toLookAt = readOnlyOf(project) === undefined ? setTheLooks(document, { cartes: held.tableau.toLookAt ?? [], projet: project.nom, lire: (ticket) => brigade.readLook(project.nom, ticket), ecarter: (ticket) => brigade.dismissLook(project.nom, ticket), remarquer: (ticket, remark) => brigade.remarkOnLook(project.nom, ticket, remark), brouillons: draftsOfLooks, deplie: unfoldsOf(project.nom).has("looks"), deplier: (opened) => void (opened ? unfoldsOf(project.nom).add("looks") : unfoldsOf(project.nom).delete("looks")) }) : undefined;
    // A ticket parked for the chef that asks nothing: not in the TODO, but said under it, as the kitchen's failure.
    const afterTodo = [setTheUnasked(document, theCards), toLookAt].flatMap((one) => one ?? []);
    const outsideTodo = document.createElement("div");
    outsideTodo.className = "a-cote-du-todo";
    outsideTodo.append(...aSide);
    const underTheColumns = aSide.length === 0 ? [] : [outsideTodo];
    // The top of the project: the state line, the first question, the open epics in three groups, then the board.
    const { haut: top } = held.tableau;
    const asked = held.tableau.questionDeDirection;
    const directionCard = todo === undefined && asked !== undefined && readOnlyOf(project) === undefined ? [setTheDirectionCard(document, asked, { ask: () => void env.askDirection(project, asked.question), said: env.requestOfDirection(project) })] : [];
    const headOfProject = top === undefined ? [] : [setTheStateLine(document, top.ligne, { now: Date.now(), dim: outsideLine !== undefined || outdated !== undefined }), ...(todo === undefined ? directionCard : [todo]), ...afterTodo, setTheEpicBand(document, top.epics, (ticket) => void openIssue(project, ticket))];
    if (env.openOne() !== undefined) followCard(theCards, setEntries);
    const resumption = resumptionOfKeyboard();
    const oldOne = rows.get(project.nom);
    const scrolls = oldOne === undefined ? undefined : { gauche: oldOne.scrollLeft, haut: oldOne.scrollTop };
    const sameRail = railPoseOf === project.nom;
    const topOfRail = rail.scrollTop;
    railPoseOf = project.nom;
    // Hors ligne, le rail lu en dernier est atténué, et le signe dit depuis quand à la place de son âge.
    if (outsideLine !== undefined) rail.dataset.horsLigne = "";
    // Au-dessus des colonnes, au plus une ligne : une lecture hors ligne ou périmée, qui offre de relire.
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
    // Sans ligne d'état ni bandeau, la rangée des colonnes la porte : l'âge n'est jamais perdu, jamais une ligne de plus.
    if (age !== undefined) for (const carrier of [status[0], grid]) if (carrier !== undefined && !carrier.title) carrier.title = age;
    // Les lectures retenues pour le quota GitHub : une ligne au-dessus du rail, qui part avec la pause.
    const lineOfPause = held.pause === undefined ? [] : [setThePause(document, held.pause)];
    set(...lineOfPause, ...status, ...(top === undefined ? [...(todo === undefined ? [] : [todo]), ...afterTodo] : []), ...headOfProject, grid, ...underTheColumns);
    renderTheKeyboard(resumption);
    followBoardCard(grid);
    placeTheRow(project, grid, scrolls);
    if (sameRail) rail.scrollTop = topOfRail;
  }

  // La rangée des colonnes, une fois posée : la lecture qui suit garde le défilement du chef ; à l'ouverture du rail, la
  // première colonne d'une grande carte (ce qui attend un humain) est à gauche de la vue, sans qu'il défile.
  /** @param {Project} project @param {HTMLElement} grid @param {{ gauche: number, haut: number } | undefined} scrolls */
  function placeTheRow(project, grid, scrolls) {
    rows.set(project.nom, grid);
    if (narrow()) return;
    if (rowsPlaced.has(project.nom) && scrolls !== undefined) {
      grid.scrollLeft = scrolls.gauche;
      grid.scrollTop = scrolls.haut;
      return;
    }
    const active = /** @type {HTMLElement | undefined} */ ([...grid.children].find((column) => /** @type {HTMLElement} */ (column).querySelector?.('[data-size="large"]')));
    if (active === undefined || active.getBoundingClientRect === undefined) return;
    rowsPlaced.add(project.nom);
    grid.scrollLeft = Math.max(0, active.getBoundingClientRect().left - grid.getBoundingClientRect().left + grid.scrollLeft - 16);
  }

  // Le champ où le chef tapait garde le clavier, et son curseur : le rail redessiné le lui rend — celui d'une carte, d'un
  // formulaire, ou d'une ligne du tableau de la cuisine.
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
