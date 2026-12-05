// Home takes the approved look (#5307, spec 7.3): the head says what cooks and what needs a human, the rows keep the left bar's
// order and size by state, a project that could not be read is never counted and never quiet, and Home reads nothing itself.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { forTheBar } from "../src/bar.ts";
import { EXAMPLE } from "../src/config.ts";
import { PALETTE } from "../src/colors.ts";
import { HEADINGS } from "../src/tabs.ts";
import { EFFORTS, MODELS } from "../src/projects/projects.ts";
import { notRead, readingOf, setTheHead } from "../src/vue/home/home.js";
import { Fake, playTheVue, repos, type Played } from "./helpers/false-vue.ts";

const doc = { createElement: (balise: string) => new Fake(balise) };
const AT = Date.parse("2026-12-01T14:02:00.000Z");
const hour = new Date(AT).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
const todo = (question: string) => ({ question, resume: undefined, choix: [{ texte: "Yes" }, { texte: "No" }], recommandation: { rang: 2 } });
const asked = (projet: string, ticket: number) => ({ projet, ticket, todo: todo(`Question ${ticket}?`) }) as never;

describe("the readings Home counts", () => {
  const board = (extra: object = {}) => ({ projet: "a", demande: 1, a: "x", tableau: { haut: { ligne: { cooks: 2, readAt: AT } }, compteurs: [{ libelle: "served 24 h", nombre: 4 }] }, ...extra }) as never;
  test("a read project counts; a failed, paused or never read one does not and says so with its last reading", () => {
    assert.deepEqual(readingOf(board(), false), { kind: "fresh", at: AT, cooks: 2, served: 4 });
    assert.equal(readingOf(board(), true).kind, "stale");
    assert.equal(readingOf(board({ pause: { jusqua: "x" } }), false).kind, "stale");
    assert.equal(notRead(readingOf(board(), true)), `Not read since ${hour}: its state may have changed`);
    assert.equal(notRead(readingOf({ projet: "a", demande: 1, a: "x", titre: "t" } as never, false)), "This project could not be read.");
    assert.equal(notRead(readingOf(board(), false)), undefined);
    assert.equal(readingOf(undefined, false).kind, "waiting");
  });
});

describe("the head of Home", () => {
  const fresh = (nom: string, cooks: number, attend = 0) => ({ nom, lecture: { kind: "fresh" as const, at: AT, cooks, served: 0 }, attend });
  const head = (projets: ReturnType<typeof fresh>[], cartes: never[]) => setTheHead(doc, { projets, cartes, repondre: () => undefined, ouvrir: () => undefined, ouvrirTicket: () => undefined });

  test("N cooks at work on M projects, N tickets need a human; an unread project is not counted", () => {
    const projects = [fresh("a", 2, 1), fresh("b", 1, 2), { nom: "c", lecture: { kind: "stale" as const, at: AT, cooks: 9 }, attend: 7 }];
    const [phrase, human, unread] = head(projects as never, [asked("a", 1), asked("b", 2), asked("b", 3), asked("c", 4)] as never);
    assert.equal(phrase?.textContent, "3 cooks at work on 2 projects");
    assert.equal(human?.textContent, "3 tickets need a human");
    assert.match(unread?.textContent ?? "", /1 project could not be read and is not counted/);
    assert.equal(head([fresh("a", 1, 1)], [asked("a", 1)] as never)[1]?.textContent, "1 ticket needs a human");
  });

  test("the first ticket shows its answer buttons, the others are cream cards that name their project", () => {
    const answers: string[] = [];
    const [, , first, second] = setTheHead(doc, { projets: [fresh("a", 0, 1), fresh("b", 0, 1)] as never, cartes: [asked("a", 1), asked("b", 2)], repondre: (one, rank) => answers.push(`${one.projet}#${one.ticket}:${rank}`), ouvrir: () => undefined, ouvrirTicket: () => undefined });
    const buttons = first?.dessous("button") ?? [];
    assert.deepEqual(buttons.map(({ textContent }: Fake) => textContent), ["Yes", "No"]);
    assert.equal(buttons[1]?.className, "recommande");
    buttons[0]?.click();
    assert.deepEqual(answers, ["a#1:1"]);
    const cream = second?.dessous("li")[0];
    assert.equal(cream?.dataset.size, "large");
    assert.match(second?.textContent ?? "", /#2b.*Question 2\?/);
    assert.equal(second?.dessous("button").some(({ textContent }: Fake) => textContent === "Yes"), false, "the others do not repeat the answers");
  });
});

describe("Home, played", () => {
  const tableau = (cooks: number, served: number) => ({ ton: "vert", mot: "ok", etat: "ok", haut: { epics: { moving: [], waiting: [], parked: [], notSplit: [] }, ligne: { cooks, readAt: AT, lastMerge: null, stale: false, unread: false } }, compteurs: [{ libelle: "served 24 h", nombre: served }], rail: { colonnes: [], hors: [] } });
  const startup = () => ({
    configuration: forTheBar({ chemin: "/tmp/app.json", projets: [{ nom: "alpha", dossier: "/tmp/alpha" }, { nom: "beta", dossier: "/tmp/beta" }, { nom: "gamma", dossier: "/tmp/gamma" }] }, () => true),
    palette: PALETTE, exemple: EXAMPLE, rubriques: HEADINGS, gestes: {}, calibrage: { modeles: MODELS, efforts: EFFORTS },
  });
  const send = (vue: Played, projet: string, extra: object) => vue.dire("surFaits", { projet, demande: vue.dernier("faits")[0] as number, a: "2026-12-01T14:03:00.000Z", ...extra } as never);
  const rows = (vue: Played) => vue.element("accueil-projets").children.filter(({ className }) => className === "ligne");

  test("rows in the bar's order, 52px when active and 38px when quiet; the unread one is yellow, uncounted, never quiet, and Home reads nothing", async () => {
    const vue = await playTheVue({ demarrage: startup, espace: () => [] });
    send(vue, "alpha", { tableau: tableau(2, 5) });
    send(vue, "beta", { tableau: tableau(0, 0) });
    send(vue, "gamma", { tableau: tableau(3, 1) });
    // gamma's next read fails: it keeps its last reading, stale.
    send(vue, "gamma", { titre: "x", erreur: "boom", atteinte: false, cas: null });
    vue.dire("surAccueil", { projets: [{ nom: "alpha", ton: "vert", dit: "2 cooking", survol: "" }, { nom: "beta", ton: "gris", dit: "nothing cooking, nothing waits for you", survol: "" }, { nom: "gamma", ton: "vert", dit: "3 cooking", survol: "" }] });
    await repos();
    const reads = vue.appels.length;
    send(vue, "alpha", { tableau: tableau(2, 5) });
    await repos();
    assert.equal(vue.appels.length, reads, "receiving a reading asks for nothing more");
    const home = vue.element("tous");
    assert.equal(home.dessous("h1")[0]?.textContent, "2 cooks at work on 1 project");
    assert.deepEqual(rows(vue).map((row) => row.ariaLabel?.split(" — ")[0]), ["alpha", "beta", "gamma"]);
    assert.deepEqual(rows(vue).map((row) => row.dataset.actif), ["true", "false", "true"]);
    assert.match(rows(vue)[0]?.textContent ?? "", /5 served in 24 h/);
    assert.doesNotMatch(rows(vue)[2]?.textContent ?? "", /served in 24 h/, "an unread project shows no count");
    assert.match(rows(vue)[2]?.textContent ?? "", new RegExp(`▲ Not read since ${hour}: its state may have changed`));
    assert.doesNotMatch(home.textContent, /offline|no station/);
  });
});

describe("Home never fills with the accent", () => {
  test("no rule of home.css uses --accent, and the first card's recommended button is not filled with it", () => {
    const css = readFileSync(new URL("../src/vue/home/home.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.ok(!css.includes("--accent"));
    const rule = css.match(/\.carte-de-l-accueil \[data-bouton="recommande"\] \{([^}]*)\}/)?.[1] ?? "";
    assert.match(rule, /background: var\(--bouton\)/);
  });
});
