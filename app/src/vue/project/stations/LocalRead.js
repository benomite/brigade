// @ts-check
// La lecture de la station de cet ordinateur, pour l'onglet Stations (LocalStation.js) : ses dossiers et son moteur, lus à
// l'ouverture de l'onglet puis toutes les trente secondes ; ses lignes restent posées tant que ce qu'elles montrent ne
// change pas — le chef peut être en train d'écrire combien de cooks à la fois : une relecture ne le lui ôte pas.
// Ce module ne touche ni `document` ni le pont : la vue lui donne ce qu'elle a lu, le pont et de quoi redessiner.

import { nameOf } from "../../stations/engines.js";
import { RECORDING } from "../../lexicon.js";
import { connectionAtTheStation, linesOfTheStationLocale } from "./LocalStation.js";

const REVIEW_MS = 30_000;
/** @typedef {Omit<import("./LocalStation.js").StateOfTheStationLocale, "poste" | "projet" | "station"> & { projet: string, a: number, moteurs?: import("./LocalStation.js").EnginesOffered, moteurDit?: import("../../components/setting/setting.js").Says, moteur?: { name: string, fallback: boolean, until: number | null, lacks?: string, fallbackLacks?: string } }} Read */
/** @typedef {{ nom: string }} Named */
/**
 * `pont` : le pont de l'app ; `poste` : le nom que l'écran donne à cet ordinateur ; `telephone` : l'app est celle d'un
 * téléphone ; `stations` : les stations du compte, `locale` : l'identifiant de celle de cet ordinateur (nul : aucune,
 * indéfini : pas lu) ; `redessiner` : redessine l'onglet quand une lecture arrive pour le projet affiché.
 * @typedef {{
 *   doc: import("../../bricks.js").Fabrique,
 *   pont: any,
 *   poste: () => { nom: string },
 *   telephone: () => boolean,
 *   stations: () => readonly any[],
 *   locale: () => string | null | undefined,
 *   redessiner: (project: string) => void,
 * }} Deps
 */

/** @param {Deps} deps */
export function localStationReader(deps) {
  /** @type {Read} */
  let read = { projet: "", a: 0 };
  /** @type {any[] | undefined} */
  let linesSet;
  let linesPose = "";
  // La station de cet ordinateur, telle que GitHub la publie : nulle sur un appareil qui n'en a pas — un téléphone, un poste
  // de travail —, indéfinie tant qu'elle n'est pas lue.
  const station = () => {
    if (deps.telephone()) return null;
    const locale = deps.locale();
    if (locale === undefined) return undefined;
    return locale === null ? null : deps.stations().find(({ id }) => id === locale);
  };
  /** @param {Read} readOne */
  const rest = (readOne) => {
    if (read === readOne) deps.redessiner(readOne.projet);
  };
  /** @param {unknown} error */
  const says = (error) => (error instanceof Error ? error.message : String(error));
  /** @param {string} name */
  function readIt(name) {
    /** @type {Read} */
    const readOne = { projet: name, a: Date.now() };
    read = readOne;
    void Promise.resolve(deps.pont.dossiersDeLaStation?.(name) ?? { refus: "its folders could not be read", detail: "this app does not read them" }).then(
      (rendered) => (readOne.dossiers = rendered),
      (error) => (readOne.dossiers = { refus: "its folders could not be read", detail: says(error) }),
    ).then(() => rest(readOne));
    // Le moteur choisi, son secours et celui qui cuit maintenant (ce que la cuisine annonce) : illisibles, la carte n'en dit rien.
    void Promise.resolve(deps.pont.lireReglagesDeLaStation?.()).then(
      (readOnes) => {
        if (readOnes === undefined || "refus" in readOnes) return;
        const { engines = [], cooking } = /** @type {Partial<import("../../../settings-of-the-station.ts").SettingsShown>} */ (readOnes);
        readOne.moteurs = { choix: readOnes.engine, secours: readOnes.fallbackEngine, offerts: engines };
        // The engine that cooks (the one the kitchen announces, else the chosen one) lacking safeguards here cooks nothing: the card says why.
        // A fallback that lacks them is only unusable: the main engine still cooks, and the card says that instead.
        const cookingId = cooking?.id ?? readOnes.engine;
        const lacksOf = (/** @type {string | undefined} */ id) => engines.find((one) => one.id === id && one.lacks !== undefined)?.lacks;
        const lacks = lacksOf(cookingId);
        const fallbackLacks = cookingId === readOnes.fallbackEngine ? undefined : lacksOf(readOnes.fallbackEngine);
        readOne.moteur = { name: nameOf(engines, cookingId), fallback: cooking?.fallback ?? false, until: cooking?.until ?? null, ...(lacks === undefined ? {} : { lacks }), ...(fallbackLacks === undefined ? {} : { fallbackLacks }) };
      },
      () => undefined,
    ).then(() => rest(readOne));
  }
  // Changer le moteur ou son secours : écrit dans les réglages, relu ensuite ; un refus se lit sous la rangée.
  /** @param {{ engine?: string, fallbackEngine?: string | null }} change */
  function changeEngine(change) {
    const name = read.projet;
    read.moteurDit = { enCours: RECORDING };
    rest(read);
    const refused = (/** @type {unknown} */ error) => ({ refus: "nothing was changed", detail: says(error) });
    void Promise.resolve(deps.pont.ecrireReglagesDeLaStation?.(change) ?? { refus: "this app cannot change it" }).catch(refused).then((done) => {
      readIt(name);
      if (read.projet === name) read.moteurDit = "refus" in done ? done : { fait: done.fait };
      linesSet = undefined;
      rest(read);
    });
  }
  /** @param {Named} project @returns {any[]} */
  function lines(project) {
    if (read.projet !== project.nom || Date.now() - read.a > REVIEW_MS) readIt(project.nom);
    const readOne = read;
    const here = station();
    /** @type {import("./LocalStation.js").StateOfTheStationLocale} */
    const state = {
      poste: deps.poste().nom,
      projet: project.nom,
      station: here == null ? here : { id: here.id, nom: here.nom, max: here.max },
      ...(readOne.dossiers === undefined ? {} : { dossiers: readOne.dossiers }),
      ...(readOne.moteurs === undefined ? {} : { moteurs: readOne.moteurs }),
      ...(readOne.moteurDit === undefined ? {} : { moteurDit: readOne.moteurDit }),
    };
    const pose = JSON.stringify(state);
    if (linesSet !== undefined && pose === linesPose) return linesSet;
    linesPose = pose;
    linesSet = linesOfTheStationLocale(deps.doc, state, { moteur: changeEngine });
    return linesSet;
  }
  /** « Details » d'une station : ses lectures, chacune avec son contrôle ; celles de cet ordinateur, ou sa connexion à Claude pour une autre.
   * @param {Named} project @param {{ id: string, ici: boolean }} servingOne */
  function details(project, servingOne) {
    const readEntry = deps.stations().find(({ id }) => id === servingOne.id);
    return servingOne.ici ? lines(project) : readEntry === undefined ? [] : [connectionAtTheStation(deps.doc, readEntry)];
  }
  return {
    station,
    details,
    /** Le moteur que cet ordinateur a choisi, pour ce projet. @param {string} project */
    engineOf: (project) => (read.projet === project ? read.moteur : undefined),
  };
}
