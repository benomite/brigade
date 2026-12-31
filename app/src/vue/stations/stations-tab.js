import { buttonAction } from "../components/action-button/action-button.js";
import { created } from "../components/element/element.js";
import { folded } from "../components/folded/folded.js";
import { hover } from "../components/hover/hover.js";
import { confirmationOfAction } from "../components/confirmation/confirmation.js";
import { lineError } from "../components/line-error/line-error.js";
import { lineEmpty } from "../components/line-empty/line-empty.js";
import { brand } from "../components/pill/pill.js";
import { addServer } from "../components/add-server/add-server.js";
import { CANCEL, THIS_COMPUTER, RECORDING, READ_OF, YES } from "../lexicon/lexicon.js";
import { setTheQuota } from "./stations-quota.js";
import { setTheChoice } from "./choice.js";
import { BLOCKED, CHOOSE, COOK_HERE, sentenceOfTop, TO_HERE } from "./state.js";
import { linesOfEngine } from "./CardEngine.js";
import { nameOfRun } from "./engines.js";

/** @typedef {{ createElement(balise: string): any }} Fabrique */
/** @typedef {import("./state.js").Top} Top */
/** @typedef {import("./state.js").Serving} Serving */
/** @typedef {import("./state.js").Kind} Kind */
/** @typedef {import("./choice.js").Choice} Choice */
/** @typedef {{ projet: string, poste: string, lues: boolean, haut: Top, ramener?: string, versIci?: boolean, cuireIci?: boolean, servantes: readonly Serving[], enCuisson?: boolean, choix?: { titre: string, choix: readonly Choice[], deplacement: boolean, enCours?: string, refus?: { ligne: string, detail: string } }, dit?: { texte: string, refus: boolean, detail?: string }, deplacable: { offert: boolean, pourquoi: string }, arret?: { id: string, enCours: boolean }, details: ReadonlyMap<string, readonly any[]>, ouverts: ReadonlySet<string>, lecture?: boolean, quiCuit?: boolean, quota?: import("./stations-quota.js").QuotaGithub, serveur?: string, avertir?: string, moteurIci?: { name: string, fallback: boolean, until: number | null }, ajoutDeServeur?: boolean, }} SeenOfTheTab */
/** @typedef {{ choisirQuiCuit(): void, deplacer(): void, versIci(): void, cuireIci(): void, confirmerIci(): void, renoncerIci(): void, choisir(choice: Choice): void, annuler(): void, arreter(id: string): void, confirmerArret(id: string): void, renoncerArret(): void, basculer(id: string, opened: boolean): void, basculerServeur(opened: boolean): void, copier(command: string): Promise<unknown> | undefined, }} ActionsOfTheTab */

export const READING = READ_OF("your stations on GitHub");
export const DISPLACE = "Move to another station";
export const STOP = "Stop cooking here";
export const DETAILS = "Details";
const DETAILS_RESUME = "folders, sandbox, Claude connection, cooks at once, ordinary tickets";
export const AT_REST = "idle";
/** @type {(workstation: string) => Record<Kind, string>} */
const WHAT_IT_IS = (workstation) => ({
  ici: `${workstation}: cooks while the app is open`,
  box: "always-on box: cooks while your computer sleeps",
  ordinateur: "another computer: cooks while Brigade is open on it",
});
const IN_LINE = "online";
const STARTS = "starting";
/** @param {string} project */
export const WHO_COOKED = (project) => `Who cooks ${project}?`;
export const ADD = "Add a station";
/** @param {string} project */
export const WHO_OF_OTHER = (project) => `Which station also cooks ${project}?`;
const NO_CHOICE = "No other station can take it: each of yours already cooks it.";
/**
 * @param {string} project
 * @param {string} of
 */
export const OR_DISPLACE = (project, of) => `Move ${project}'s kitchen from ${of} to:`;
const PRICE_OF_DISPLACEMENT = "Its cooks in flight stop and their tickets go back to the rail; its whole journal follows it.";
/**
 * @param {string} project
 * @param {string} station
 */
export const STOP_LABEL = (project, station) => `Stop cooking ${project} on ${station}?`;
/**
 * @param {string} project
 * @param {string} station
 */
const PRICE_OF_THE_STOP = (project, station) => `${station} takes no more of ${project}'s tickets; its cooks in flight finish.`;
const YES_STOP = YES("stop cooking here");

/** @param {Top} top */
export const yourOfTop = (top) => (top.vert ? "vert" : top.etat === "deplacement" || top.etat === "redemarre" ? "jaune" : top.etat === "hors-ligne" ? "rouge" : "gris");

/**
 * @param {Fabrique} doc
 * @param {SeenOfTheTab} seenOne
 * @param {ActionsOfTheTab} actions
 */
function lineOfTop(doc, seenOne, actions) {
  const { haut: top } = seenOne;
  const line = created(doc, "div");
  line.className = "haut-des-stations";
  line.dataset.etat = top.etat;
  line.dataset.ton = yourOfTop(top);
  line.ariaLive = "polite";
  const sentence = created(doc, "p");
  sentence.className = "phrase";
  sentence.append(brand(doc, yourOfTop(top)), created(doc, "strong", sentenceOfTop(top)));
  if ((top.etat === "hors-ligne" || top.etat === "eteint") && seenOne.ramener !== undefined && seenOne.ramener !== "") sentence.append(hover(doc, seenOne.ramener));
  line.append(sentence);
  if (top.etat === "deplacement" && top.bloque !== null) {
    const blocked = created(doc, "p", BLOCKED(top.bloque));
    blocked.className = "bloque";
    line.append(blocked);
  }
  if (seenOne.avertir !== undefined) {
    line.append(confirmationOfAction(doc, { titre: seenOne.avertir, oui: YES("cook it here anyway"), non: CANCEL }, { oui: actions.confirmerIci, non: actions.renoncerIci }));
    return line;
  }
  if (seenOne.choix !== undefined || seenOne.lecture === true) return line;
  const here = top.etat === "personne" && seenOne.cuireIci === true;
  const recommendHere = seenOne.serveur === undefined;
  const buttons = [
    ...(here ? [buttonAction(doc, COOK_HERE, actions.cuireIci, { recommande: recommendHere })] : []),
    ...((top.etat === "personne" || (top.etat === "eteint" && !top.servi)) && seenOne.quiCuit === true ? [buttonAction(doc, CHOOSE, actions.choisirQuiCuit, { recommande: !here || !recommendHere })] : []),
    ...(top.etat === "hors-ligne" && seenOne.versIci === true ? [buttonAction(doc, TO_HERE, actions.versIci, { recommande: recommendHere })] : []),
    ...((top.etat === "cuit" || top.etat === "hors-ligne" || (top.etat === "eteint" && top.servi)) && seenOne.quiCuit === true ? [buttonAction(doc, ADD, actions.choisirQuiCuit)] : []),
  ];
  if (buttons.length > 0) {
    const foot = created(doc, "p");
    foot.className = "gestes";
    foot.append(...buttons);
    line.append(foot);
  }
  return line;
}

/**
 * @param {Fabrique} doc
 * @param {SeenOfTheTab} seenOne
 * @param {ActionsOfTheTab} actions
 */
const addServerOf = (doc, seenOne, actions) => addServer(doc, { ouvert: seenOne.ajoutDeServeur === true, basculer: actions.basculerServeur, copier: actions.copier });

/**
 * @param {Fabrique} doc
 * @param {SeenOfTheTab} vu
 * @param {ActionsOfTheTab} actions
 */
function buttonOfDisplacement(doc, { deplacable: movable }, actions) {
  const action = buttonAction(doc, DISPLACE, actions.deplacer);
  const button = action.children?.[0];
  if (button !== undefined && !movable.offert) {
    button.disabled = true;
    button.title = movable.pourquoi;
  }
  return action;
}

/**
 * @param {Fabrique} doc
 * @param {NonNullable<SeenOfTheTab["choix"]>} choice
 * @param {SeenOfTheTab} seenOne
 * @param {ActionsOfTheTab} actions
 */
function theChoice(doc, choice, seenOne, actions) {
  const root = created(doc, "section");
  root.className = "choix-des-stations";
  root.ariaLabel = choice.titre;
  const expected = created(doc, "p", choice.titre);
  expected.className = "attendu";
  root.append(expected);
  const state = { choix: choice.choix, ...(choice.enCours === undefined ? {} : { enCours: choice.enCours }), ...(choice.refus === undefined ? {} : { refus: choice.refus }) };
  root.append(...setTheChoice(doc, state, actions.choisir));
  if (choice.choix.length === 0) root.append(lineEmpty(doc, NO_CHOICE, { classe: "aucun-choix" }));
  if (!choice.deplacement) root.append(addServerOf(doc, seenOne, actions));
  if (choice.deplacement) {
    const price = created(doc, "p", PRICE_OF_DISPLACEMENT);
    price.className = "prix";
    root.append(price);
  }
  const foot = created(doc, "p");
  foot.className = "gestes";
  const cancel = buttonAction(doc, CANCEL, actions.annuler);
  const button = cancel.children?.[0];
  if (button !== undefined) button.disabled = choice.enCours !== undefined;
  foot.append(cancel);
  root.append(foot);
  return root;
}

/** @param {Serving} station */
const stateSays = ({ etat: state, dit: said }) =>
  state === "en-ligne" ? { mot: IN_LINE, ton: "vert" } : state === "demarre" ? { mot: STARTS, ton: "jaune" } : state === "redemarre" ? { mot: said, ton: "jaune" } : { mot: said, ton: state === "illisible" ? "gris" : "rouge" };

/** @param {Pick<Serving, "id" | "nom">} station */
export const keyOf = ({ id, nom: name }) => (id === "" ? name : id);

/** @param {Serving} station */
const engineOfRemote = ({ moteur }) => (moteur === undefined ? undefined : { name: nameOfRun(moteur.id), fallback: moteur.fallback, until: moteur.until });

/**
 * @param {Fabrique} doc
 * @param {SeenOfTheTab} seenOne
 * @param {Serving} station
 * @param {ActionsOfTheTab} actions
 */
function card(doc, seenOne, station, actions) {
  const root = created(doc, "section");
  root.className = "carte-de-station";
  const key = keyOf(station);
  root.dataset.station = key;
  root.dataset.etat = station.etat;
  root.ariaLabel = station.nom;
  const head = created(doc, "header");
  const name = created(doc, "h4");
  const called = created(doc, "strong", station.ici ? THIS_COMPUTER : station.nom);
  if (!station.ici) called.className = "mono";
  name.append(called);
  if (station.ici) {
    const host = created(doc, "span", station.nom);
    host.className = "hote mono";
    name.append(host);
  }
  const { mot: word, ton: your } = stateSays(station);
  const state = created(doc, "span");
  state.className = "pilule etat";
  state.dataset.ton = your;
  state.append(brand(doc, your), created(doc, "strong", word));
  if (station.note !== undefined && station.note !== "") {
    const note = created(doc, "small", station.note);
    note.className = "note";
    state.append(note);
  }
  head.append(name, state);
  const whatItIs = created(doc, "p", WHAT_IT_IS(seenOne.poste)[station.sorte]);
  whatItIs.className = "ce-qu-elle-est";
  root.append(head, whatItIs);
  root.append(...linesOfEngine(doc, station.ici ? seenOne.moteurIci : engineOfRemote(station)));
  if (station.lacks !== undefined) {
    const lack = created(doc, "p", `Could not run a ticket: ${station.lacks}`);
    lack.className = "manque";
    root.append(lack);
  }
  root.append(lineEmpty(doc, AT_REST, { classe: "au-repos" }));
  if (seenOne.arret?.id === key && seenOne.arret.enCours) {
    const inProgress = created(doc, "p", RECORDING);
    inProgress.className = "dit";
    root.append(inProgress);
  } else if (seenOne.arret?.id === key) {
    root.append(
      confirmationOfAction(
        doc,
        { titre: STOP_LABEL(seenOne.projet, station.nom), phrase: PRICE_OF_THE_STOP(seenOne.projet, station.nom), oui: YES_STOP, non: CANCEL },
        { oui: () => actions.confirmerArret(key), non: actions.renoncerArret },
      ),
    );
  } else if (seenOne.choix === undefined && seenOne.lecture !== true && station.etat !== "demarre") {
    const foot = created(doc, "p");
    foot.className = "gestes";
    foot.append(buttonOfDisplacement(doc, seenOne, actions), buttonAction(doc, STOP, () => actions.arreter(key), { sorte: "discret" }));
    root.append(foot);
  }
  const lines = seenOne.details.get(key) ?? [];
  if (lines.length > 0) {
    const content = created(doc, "div");
    content.className = "details-de-station";
    content.append(...lines);
    root.append(folded(doc, { titre: DETAILS, resume: DETAILS_RESUME, ouvert: seenOne.ouverts.has(key), basculer: (opened) => actions.basculer(key, opened) }, [content]));
  }
  return root;
}

/**
 * @param {Fabrique} doc
 * @param {SeenOfTheTab} seenOne
 * @param {ActionsOfTheTab} actions
 */
export function setTheTabOfStations(doc, seenOne, actions) {
  const root = created(doc, "section");
  root.className = "onglet-des-stations";
  root.dataset.bloc = "stations-tab";
  root.ariaLabel = "Stations";
  if (!seenOne.lues) {
    root.append(lineEmpty(doc, READING, { classe: "lecture" }));
    return root;
  }
  root.append(lineOfTop(doc, seenOne, actions));
  if (seenOne.quiCuit === true && seenOne.choix === undefined && seenOne.lecture !== true && seenOne.avertir === undefined) root.append(addServerOf(doc, seenOne, actions));
  if (seenOne.quota !== undefined) root.append(setTheQuota(doc, seenOne.quota));
  if (seenOne.dit !== undefined && seenOne.dit.texte !== "") {
    const said = created(doc, "p", seenOne.dit.texte);
    said.className = "dit-des-stations";
    root.append(seenOne.dit.refus ? lineError(doc, seenOne.dit.texte, seenOne.dit.detail ?? "", { classe: "dit-des-stations" }) : said);
  }
  if (seenOne.choix !== undefined) root.append(theChoice(doc, seenOne.choix, seenOne, actions));
  if (seenOne.servantes.length > 0) {
    const cards = created(doc, "div");
    cards.className = "cartes-des-stations";
    cards.append(...seenOne.servantes.map((station) => card(doc, seenOne, station, actions)));
    root.append(cards);
  }
  return root;
}
