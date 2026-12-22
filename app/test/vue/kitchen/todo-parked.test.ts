// Chaque entrée du TODO du chef (vue/kitchen/kitchen.js) dit ce qui est demandé au chef et porte les boutons de sa carte ;
// un clic y répond. L'entrée est jouée seule, devant un faux document.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { CardOfTodo } from "../../../src/card-todo.ts";
import type { Card } from "../../../src/facts.ts";
import { actionsOfTodo, setTheTodo } from "../../../src/vue/kitchen/kitchen.js";
import { Fake } from "../../helpers/false-vue.ts";

const doc = { createElement: (balise: string) => new Fake(balise) };
const PARKED = { qui: "the chef", jusqua: null, chef: true };
const card = (ticket: number, more: Partial<Card> = {}): Card => ({ ticket, titre: `Ticket ${ticket}`, ouvrable: true, attendu: true, attend: [], dit: [], fiche: {} as Card["fiche"], parque: PARKED, ...more }) as Card;
const todo = (more: Partial<CardOfTodo> = {}): CardOfTodo => ({ sorte: "product-question", question: "Ship it?", choix: [{ texte: "Yes", prix: "" }, { texte: "No", prix: "" }], prixDuTexte: "", ...more });
type Plays = [number, string, unknown];
function actions(step: "repos" | "envoi" | "refus" = "repos") {
  const played: Plays[] = [];
  const state = step === "envoi" ? { etape: step, reponse: { question: "Ship it?", choix: 1 } } : step === "refus" ? { etape: step, dit: "no", detail: "" } : { etape: step };
  return { joues: played, gestes: { etat: () => state as never, jouer: (ticket: number, kind: string, answer?: unknown) => void played.push([ticket, kind, answer]) } };
}
const buttons = (or: Fake) => or.dessous("button").filter(({ dataset }) => dataset.bouton !== "discret");

describe("chaque entrée du TODO dit ce qui est demandé, avec ses boutons", () => {
  test("la question, puis un bouton par choix, le premier recommandé ; un clic y répond", () => {
    const { joues: played, gestes: itsOwn } = actions();
    const setOne = setTheTodo(doc, { deplie: { ouvert: true }, cartes: [card(50, { todo: todo(), parque: { ...PARKED, quoi: "Ship it?" } })], ouvrir: () => {}, gestes: itsOwn as never }) as unknown as Fake;
    const [li] = setOne.dessous("li");
    assert.ok(li !== undefined);
    assert.deepEqual(li.dessous("p").map(({ className, textContent }) => [className, textContent]), [["demande-du-todo", "Ship it?"]]);
    assert.deepEqual(buttons(li).map(({ textContent, className }) => [textContent, className]), [["Yes", "recommande"], ["No", ""]]);
    buttons(li)[1]?.click();
    assert.deepEqual(played, [[50, "repondre", { question: "Ship it?", choix: 2 }]]);
  });

  test("sa réponse en route, ses choix attendent ; refusée, ils reviennent", () => {
    assert.deepEqual(actionsOfTodo(card(50, { todo: todo() }), actions("envoi").gestes as never), []);
    assert.equal(actionsOfTodo(card(50, { todo: todo() }), actions("refus").gestes as never).length, 2);
  });

  test("une carte de WAITING sans question n'a aucun bouton : ni « resume », ni « it arrived »", () => {
    const { gestes: itsOwn } = actions();
    const setOne = setTheTodo(doc, { deplie: { ouvert: true }, cartes: [card(51, { attendu: false }), card(52)], ouvrir: () => {}, gestes: itsOwn as never }) as unknown as Fake;
    const [first, second] = setOne.dessous("li");
    assert.deepEqual(buttons(first as Fake), []);
    assert.deepEqual(buttons(second as Fake), []);
  });

  test("sans gestes — un projet en lecture seule —, la question se lit, aucun bouton ; sans question, aucune ligne", () => {
    const setOne = setTheTodo(doc, { deplie: { ouvert: true }, cartes: [card(50, { todo: todo(), parque: { ...PARKED, quoi: "Ship it?" } }), card(53, { titre: undefined })], ouvrir: () => {} }) as unknown as Fake;
    const [first, second] = setOne.dessous("li");
    assert.deepEqual(buttons(first as Fake), []);
    assert.equal((first as Fake).dessous("p")[0]?.textContent, "Ship it?");
    assert.deepEqual((second as Fake).dessous("p"), []);
    // Son numéro, son titre s'il en a un, et ce qui la tient parked au survol.
    const numbers = setOne.dessous("li").flatMap((li) => li.dessous("button"));
    assert.deepEqual(numbers.map(({ textContent }) => textContent), ["#50 Ticket 50", "#53"]);
    assert.equal(numbers[1]?.title, "open #53's card — parked — waits for the chef, no date set");
  });
});
