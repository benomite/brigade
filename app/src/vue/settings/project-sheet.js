// @ts-check

import { created } from "../components/element/element.js";
import { hover } from "../components/hover/hover.js";
import { button } from "../components/button/button.js";
import { lineError } from "../components/line-error/line-error.js";
import { RECORDING, NOT_REACHED } from "../lexicon/lexicon.js";

/** @typedef {import("../components/element/element.js").Fabrique} Fabrique */
/** @typedef {{ lire(path: string): Promise<string | null>, ecrire(path: string, text: string): Promise<unknown> }} Files */
/** @typedef {Record<string, unknown>} Card */
/** @typedef {{ lecture: "absente" } | { lecture: "illisible", detail: string } | { lecture: "lue", fiche: Card }} Reading */

const CARD = ".brigade/fiche-projet.json";

const ARTICLES = /** @type {const} */ ([
  { cle: "work", nom: "The cook's work", requis: true, aide: "What a cook makes for this project: code and its tests, an episode, a page." },
  { cle: "stages", nom: "Stages", requis: true, aide: "The steps a ticket goes through, each through the pass. One by default." },
  { cle: "tools", nom: "Tools", requis: false, aide: "What the cooks use to do the work." },
  { cle: "rules", nom: "House rules", requis: false, aide: "The locked pass checks. Only the chef changes them." },
  { cle: "risks", nom: "Risks", requis: false, aide: "The actions that require the chef's opinion." },
  { cle: "served", nom: "Served", requis: true, aide: "What counts as served: where a dish reaches the table." },
  { cle: "recurring", nom: "Recurring", requis: false, aide: "The work that comes back on a rhythm." },
  { cle: "humans", nom: "Humans in the kitchen", requis: false, aide: "The people who take a part of the work." },
]);

const TITLE = "Project sheet";
const WORDS = {
  aide: "What this project declares to the kitchen, kept in its repository (.brigade/fiche-projet.json). Each item is one line, or one entry per line for a list.",
  illisible: NOT_REACHED("project sheet"),
  parLigne: "one per line",
  enregistrer: "Save",
  enCours: RECORDING,
  enregistre: "Saved.",
  nonEnregistre: "Project sheet not saved.",
  /** @param {string} name */
  requis: (name) => `${name} cannot be empty: nothing was saved.`,
};

/** @param {unknown} error */
const message = (error) => (error instanceof Error ? error.message : String(error));
/** @param {unknown} value */
const isList = (value) => Array.isArray(value) && value.every((element) => typeof element === "string");

/**
 * @param {Files["lire"]} read
 * @returns {Promise<Reading>}
 */
async function readTheCard(read) {
  /** @type {string | null} */
  let text;
  try {
    text = await read(CARD);
  } catch (error) {
    if (/** @type {any} */ (error)?.code === "ENOENT") return { lecture: "absente" };
    return { lecture: "illisible", detail: message(error) };
  }
  if (text === null || text === undefined) return { lecture: "absente" };
  /** @type {unknown} */
  let card;
  try {
    card = JSON.parse(text);
  } catch (error) {
    return { lecture: "illisible", detail: `${CARD} is not JSON: ${message(error)}` };
  }
  if (typeof card !== "object" || card === null || Array.isArray(card)) return { lecture: "illisible", detail: `${CARD} is not a JSON object` };
  const object = /** @type {Card} */ (card);
  const badlyDone = ARTICLES.find(({ cle: key }) => typeof object[key] !== "string" && !isList(object[key]));
  if (badlyDone !== undefined) return { lecture: "illisible", detail: `${badlyDone.nom} (${badlyDone.cle}) is not a text or a list of texts in ${CARD}` };
  return { lecture: "lue", fiche: object };
}

/**
 * @param {unknown} before
 * @param {string} typed
 */
function valueInput(before, typed) {
  if (Array.isArray(before)) return typed.split("\n").map((line) => line.trim()).filter((line) => line !== "");
  return typed.trim();
}

/** @param {Card} card */
function articlesEmpty(card) {
  return ARTICLES.filter(({ cle: key, requis: required }) => required && /** @type {string | string[]} */ (card[key]).length === 0);
}

/**
 * @param {Fabrique} doc
 * @param {(typeof ARTICLES)[number]} article
 * @param {unknown} value
 */
function setOneArticle(doc, article, value) {
  const row = created(doc, "div");
  row.className = "article";
  const name = created(doc, "span", article.nom);
  name.className = "nom";
  name.append(hover(doc, article.aide));
  const list = Array.isArray(value);
  const field = created(doc, list ? "textarea" : "input");
  if (!list) field.type = "text";
  field.className = "champ";
  field.dataset.item = article.cle;
  field.ariaLabel = article.nom;
  field.value = list ? value.join("\n") : String(value);
  const input = created(doc, "span");
  input.className = "saisie";
  input.append(field);
  if (list) {
    field.rows = 3;
    const byLine = created(doc, "small", WORDS.parLigne);
    byLine.className = "par-ligne";
    input.append(byLine);
  }
  row.append(name, input);
  return { rangee: row, champ: field };
}

/**
 * @param {Fabrique} doc
 * @param {Files} fichiers
 * @returns {Promise<any>}
 */
export async function openProjectSheet(doc, { lire: read, ecrire: write }) {
  const readEntry = await readTheCard(read);
  if (readEntry.lecture === "absente") return undefined;
  const root = created(doc, "section");
  root.className = "fiche-du-projet";
  root.ariaLabel = "The project sheet";
  const head = created(doc, "div");
  head.className = "tete";
  const title = created(doc, "span", TITLE);
  title.className = "nom";
  title.append(hover(doc, WORDS.aide));
  head.append(title);
  root.append(head);

  if (readEntry.lecture === "illisible") {
    root.append(lineError(doc, WORDS.illisible, readEntry.detail));
    return root;
  }

  let card = readEntry.fiche;
  const fields = ARTICLES.map((article) => ({ article, ...setOneArticle(doc, article, card[article.cle]) }));
  const foot = created(doc, "div");
  foot.className = "pied";
  const said = created(doc, "div");
  said.className = "dit";
  said.ariaLive = "polite";
  const record = button(doc, WORDS.enregistrer, () => void save(), { sorte: "recommande" });
  record.dataset.geste = "enregistrer";
  foot.append(record, said);
  root.append(...fields.map(({ rangee: row }) => row), foot);

  async function save() {
    /** @type {Card} */
    const newEntry = { ...card };
    for (const { article, champ: field } of fields) newEntry[article.cle] = valueInput(card[article.cle], field.value);
    const empty = articlesEmpty(newEntry);
    for (const { article, champ: field } of fields) field.ariaInvalid = empty.includes(article) ? "true" : "";
    if (empty.length > 0) {
      said.replaceChildren(...empty.map(({ nom: name }) => lineError(doc, WORDS.requis(name), "", { classe: "refus", alerte: true })));
      return;
    }
    record.disabled = true;
    said.replaceChildren(created(doc, "span", WORDS.enCours));
    try {
      await write(CARD, `${JSON.stringify(newEntry, null, 2)}\n`);
    } catch (error) {
      said.replaceChildren(lineError(doc, WORDS.nonEnregistre, message(error), { classe: "refus", alerte: true }));
      return;
    } finally {
      record.disabled = false;
    }
    card = newEntry;
    for (const { article, champ: field } of fields) field.value = Array.isArray(card[article.cle]) ? /** @type {string[]} */ (card[article.cle]).join("\n") : String(card[article.cle]);
    const done = created(doc, "span", WORDS.enregistre);
    done.className = "enregistre";
    said.replaceChildren(done);
  }

  return root;
}
