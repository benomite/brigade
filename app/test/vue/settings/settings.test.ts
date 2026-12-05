// Settings in two parts (#5309, spec 7.5): "In this app" (applied at once), "In the repository" (the project sheet and its Save), then
// "Remove from the app…", last, with its confirmation. The view is played as it is, before a fake document and a fake bridge.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { forTheBar } from "../../../src/bar.ts";
import { EXAMPLE } from "../../../src/config.ts";
import { PALETTE } from "../../../src/colors.ts";
import { HEADINGS } from "../../../src/tabs.ts";
import { EFFORTS, MODELS } from "../../../src/projects/projects.ts";
import { type Fake, openRead, playTheVue, repos } from "../../helpers/false-vue.ts";

const PARADE = "parade";
const RETIRER = { projet: PARADE, titre: "Remove from the app", retirer: { libelle: "Remove from the app", lignes: ["Takes it off the bar."] } };
const startup = () => ({
  configuration: forTheBar({ chemin: "/tmp/app.json", projets: [{ nom: PARADE, dossier: "/tmp/parade" }] }, () => true),
  palette: PALETTE,
  exemple: EXAMPLE,
  rubriques: HEADINGS,
  gestes: {},
  calibrage: { modeles: MODELS, efforts: EFFORTS },
});
const SHEET = { work: "an episode", stages: ["script"], tools: [], rules: [], risks: [], served: "the published episode", recurring: [], humans: ["the chef"] };
const play = async (bridge: { lireUnFichierDuProjet?: () => string; ecrireUnFichierDuProjet?: () => Promise<undefined>; colorer?: () => Promise<string | undefined> } = {}) => {
  const vue = await playTheVue({ demarrage: startup, espace: () => [], retrait: () => RETIRER, retirerDeLApp: async () => ({ refus: "the file is read-only" }), ...bridge });
  (vue.element("projets").children.at(1) ?? assert.fail("no tile for parade")).click();
  await repos();
  await openRead(vue, "Settings");
  await repos();
  await repos();
  return vue;
};
const shows = (pose: Fake): boolean => !pose.hidden && (pose.parentElement === null || shows(pose.parentElement));

describe("Settings in two parts", () => {
  test("the page holds In this app, then In the repository, then the removal, in that order", () => {
    const html = readFileSync(join(import.meta.dirname, "../../../src/vue/index.html"), "utf8");
    const page = html.slice(html.indexOf('<section id="etat"'), html.indexOf('<p id="lu-onglet"'));
    const at = (needle: string) => page.indexOf(needle);
    assert.ok(at(">In this app<") < at(">In the repository<") && at(">In the repository<") < at('id="retrait"'));
    assert.ok(at('id="sigle"') < at(">In the repository<") && at('id="fiche-du-projet"') > at(">In the repository<"));
    assert.ok(at('id="retrait"') > at('id="fiche-du-projet"'));
  });

  test("In this app: the label, the colors and the menu bar apply at once, with no Save", async () => {
    const vue = await play();
    for (const id of ["sigle", "couleurs", "barre-de-menus"]) assert.ok(shows(vue.element(id)), id);
    assert.equal(vue.element("reglages-app").hidden, false);
    for (const id of ["sigle", "couleurs", "barre-de-menus"]) assert.ok(!vue.element(id).descendants().some((pose) => pose.textContent === "Save"), id);
    const pill = vue.element("couleurs").descendants().find((pose) => pose.className === "teinte") ?? assert.fail("no color dot");
    pill.click();
    await repos();
    assert.equal(vue.appels.filter(({ geste }) => geste === "colorer").length, 1);
  });

  test("In the repository shows the project sheet with its Save, and says so when the project has none", async () => {
    const withSheet = await play({ lireUnFichierDuProjet: () => JSON.stringify(SHEET), ecrireUnFichierDuProjet: async () => undefined });
    assert.ok(shows(withSheet.element("reglages-projet")));
    assert.ok(withSheet.element("fiche-du-projet").descendants().some((pose) => pose.dataset.geste === "enregistrer"));
    const without = await play({ lireUnFichierDuProjet: () => null as never });
    assert.ok(shows(without.element("reglages-projet")));
    assert.match(without.element("fiche-du-projet").textContent, /No project sheet yet/);
  });

  test("Remove from the app… asks a yes first, and a refusal is read under its row", async () => {
    const vue = await play();
    const row = () => vue.element("retrait").children[0] ?? assert.fail("no removal row");
    const ask = row().dessous("button").find(({ textContent }) => textContent === "Remove from the app…") ?? assert.fail("no button");
    ask.click();
    await repos();
    assert.deepEqual(row().dessous("button").map(({ textContent }) => textContent), [`Yes, remove “${PARADE}” from the app`, "Cancel"]);
    (row().dessous("button")[0] ?? assert.fail("no yes")).click();
    await repos();
    assert.match(row().textContent, /the file is read-only/);
  });

  test("a color redraws with the fresh project when the configuration arrives before the bridge answers", async () => {
    let answer: (said: undefined) => void = () => {};
    const vue = await play({ colorer: () => new Promise((done) => (answer = done)) });
    const dots = () => vue.element("couleurs").descendants().filter((pose) => pose.className === "teinte");
    (dots()[0] ?? assert.fail("no color dot")).click();
    await repos();
    const near = { nom: PARADE, dossier: "/tmp/parade", couleurs: { onglet: "#70c08c", accent: PALETTE[1]?.valeur ?? "" } };
    vue.dire("surConfiguration", forTheBar({ chemin: "/tmp/app.json", projets: [near] }, () => true), []);
    await repos();
    answer(undefined);
    await repos();
    const pressed = dots().filter(({ ariaPressed }) => ariaPressed === "true");
    assert.ok(pressed.some(({ style }) => style.getPropertyValue("--teinte") === "#70c08c"));
    assert.match(vue.element("couleurs").textContent, /close to green/);
  });
});
