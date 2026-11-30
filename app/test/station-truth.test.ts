// Ce que l'app dit de qui cuit un projet (#4988, épique #4969) : la même phrase sur l'accueil, le rail et l'onglet Stations ;
// « No station cooks this project » seulement quand c'est su ; un serveur dont l'état n'est pas lu se dit « Set to cook on… » ;
// cet ordinateur n'est jamais recommandé pour un projet réglé pour cuire sur un serveur, et le choisir demande confirmation.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { forTheBar } from "../src/bar.ts";
import { EXAMPLE, type Project } from "../src/config.ts";
import { PALETTE } from "../src/colors.ts";
import { HEADINGS } from "../src/tabs.ts";
import { calibrationRecommended, EFFORTS, machineProposed, MODELS, type ProjectSeen, type SeenOfProjects } from "../src/projects/projects.ts";
import type { StationVue, SeenOfStations } from "../src/stations/stations.ts";
import { choiceOfStation } from "../src/vue/stations-tab/choice.js";
import { COOK_HERE, MAY_STILL_COOK, NOBODY, SET_TO_COOK_ON, TO_HERE } from "../src/vue/stations-tab/state.js";
import { type Fake, type Played, playTheVue, openTab, repos } from "./helpers/false-vue.ts";

const A = "2026-11-11T10:00:00.000Z";
const BOX: StationVue = { id: "gbox", nom: "hote", machine: "Linux 6.1.0", coeurs: 8, etat: "en-ligne", ligne: "online", dit: "online", version: "2.4.0", projets: ["parade"], max: "connectee" };
const MAC: StationVue = { id: "gmac", nom: "macbook", machine: "macOS 25.0.0", coeurs: 12, etat: "en-ligne", ligne: "online", dit: "online", version: "2.4.0", projets: [], max: "connectee" };
const PARADE: Project = { nom: "parade", dossier: "/tmp/parade", depot: "benomite/parade", base: "main" };
const station = (id: string, name: string) => ({ id, nom: name, etat: "servi" as const, dit: "", autoriser: [] });
// parade, réglé pour cuire sur le serveur « hote ».
const ON_THE_SERVER: ProjectSeen = { nom: "parade", depot: "benomite/parade", base: "main", suiviPar: { id: "gbox", nom: "hote" }, stations: [station("gbox", "hote")], servi: null, cuitSur: { id: "gbox", nom: "hote", ici: false }, demenagement: null };
const NOWHERE: ProjectSeen = { ...ON_THE_SERVER, suiviPar: undefined, cuitSur: null, stations: [] };
const seenOf = (project: ProjectSeen): SeenOfProjects => ({ a: A, projets: [project], locale: "gmac", recommandee: "gbox", avertissements: {}, machines: { gbox: machineProposed(BOX), gmac: machineProposed(MAC) }, calibrage: calibrationRecommended([]) });

async function page(options: { stations?: StationVue[]; seen?: SeenOfProjects; here?: boolean; answers?: Record<string, unknown> }): Promise<Played> {
  const { stations, seen, here = false, answers = {} } = options;
  const vue = await playTheVue({
    demarrage: () => ({
      configuration: forTheBar({ chemin: "/tmp/app.json", projets: [PARADE] }, undefined, () => here),
      palette: PALETTE,
      exemple: EXAMPLE,
      rubriques: HEADINGS,
      gestes: {},
      calibrage: { modeles: MODELS, efforts: EFFORTS },
      ...(stations === undefined ? {} : { stations: { a: A, stations } satisfies SeenOfStations }),
      ...(seen === undefined ? {} : { projetsDesStations: seen }),
      accueil: { projets: [] },
    }),
    espace: () => [],
    projetsServis: () => ({ depots: [] }),
    ...answers,
  });
  (vue.element("projets").children.at(1) ?? assert.fail("pas de case « parade »")).click();
  await repos();
  return vue;
}
const railSays = (vue: Played) => vue.element("rail").textContent;
async function tabSays(vue: Played): Promise<string> {
  await openTab(vue, "Stations");
  const tab = vue.element("rail").children.find(({ dataset }) => dataset.bloc === "stations-tab") ?? assert.fail("pas d'onglet des stations");
  return tab.dessous("p").find(({ className }) => className === "phrase")?.dessous("strong")[0]?.textContent ?? "";
}
const buttonOf = (or: Fake, text: string) => or.dessous("button").find((candidate) => candidate.textContent === text) ?? assert.fail(`pas de bouton « ${text} »`);

describe("qui cuit : la même phrase sur le rail et sur l'onglet Stations", () => {
  test("un serveur dont l'état n'est pas lu : « Set to cook on <serveur>. Its state has not been read. », jamais « No station cooks »", async () => {
    const vue = await page({ stations: [MAC], seen: seenOf(ON_THE_SERVER) });
    assert.equal(railSays(vue), SET_TO_COOK_ON("hote"));
    assert.equal(SET_TO_COOK_ON("hote"), "Set to cook on hote. Its state has not been read.");
    assert.equal(await tabSays(vue), SET_TO_COOK_ON("hote"));
    assert.ok(!railSays(vue).includes(NOBODY));
  });

  test("un serveur lu : ce qu'il dit, et rien d'autre", async () => {
    const vue = await page({ stations: [{ ...BOX, etat: "hors-ligne", dit: "offline for 3 h" }, MAC], seen: seenOf(ON_THE_SERVER) });
    assert.equal(railSays(vue), "hote cooks this project, but it is offline for 3 h: nothing cooks");
    assert.equal(await tabSays(vue), "hote cooks this project, but it is offline for 3 h: nothing cooks");
  });

  test("aucune station, et c'est su : « No station cooks this project »", async () => {
    const vue = await page({ stations: [{ ...BOX, projets: [] }, MAC], seen: seenOf(NOWHERE) });
    assert.equal(railSays(vue), NOBODY);
    assert.equal(await tabSays(vue), NOBODY);
  });

  test("les stations ne se lisent pas : « No station cooks this project » n'est pas dit", async () => {
    const vue = await page({});
    assert.ok(!railSays(vue).includes(NOBODY), railSays(vue));
    assert.match(railSays(vue), /has not been read yet/);
  });

  test("cuit ici : la page ne dit ni « No station » ni « Set to cook on »", async () => {
    const vue = await page({ stations: [MAC], seen: seenOf(NOWHERE), here: true });
    assert.ok(!railSays(vue).includes(NOBODY));
    assert.ok(!railSays(vue).includes("Set to cook on"));
  });
});

describe("cet ordinateur, pour un projet réglé pour cuire sur un serveur", () => {
  test("jamais recommandé ; recommandé quand aucun serveur ne cuit le projet", () => {
    assert.equal(choiceOfStation({ ici: true, serveur: "hote" })[0]?.recommande, false);
    assert.equal(choiceOfStation({ ici: true })[0]?.recommande, true);
  });

  test("les boutons « Cook it on this computer » / « To here » : recommandés sans serveur, pas avec un serveur", async () => {
    const tabOf = async (seen: SeenOfProjects) => {
      const vue = await page({ stations: [MAC], seen, here: true });
      await openTab(vue, "Stations");
      return vue.element("rail").children.find(({ dataset }) => dataset.bloc === "stations-tab") ?? assert.fail();
    };
    const without = await tabOf(seenOf({ ...NOWHERE, cuireIci: true } as ProjectSeen));
    assert.equal(buttonOf(without, COOK_HERE).dataset.bouton, "recommande");
    const withServer = await tabOf(seenOf(ON_THE_SERVER));
    assert.notEqual(buttonOf(withServer, TO_HERE).dataset.bouton, "recommande");
  });

  test("le choisir malgré tout : d'abord le serveur peut encore le cuire, il faut l'y retirer — puis une confirmation, qui seule écrit", async () => {
    const served: string[] = [];
    const vue = await page({ stations: [MAC], seen: seenOf(ON_THE_SERVER), answers: { demenagerLaCuisine: () => ({ demenage: { projet: "parade", de: "hote", vers: "macbook" } }), servirUnProjet: (repository: string) => (served.push(repository), { depot: repository }) } });
    await openTab(vue, "Stations");
    const tab = vue.element("rail").children.find(({ dataset }) => dataset.bloc === "stations-tab") ?? assert.fail();
    const toHere = buttonOf(tab, TO_HERE);
    assert.notEqual(toHere.dataset.bouton, "recommande", "pas recommandé");
    toHere.click();
    await repos();
    const warned = vue.element("rail").dessous("section").find(({ className }) => className === "confirmation") ?? assert.fail("pas de confirmation");
    assert.equal(warned.ariaLabel, MAY_STILL_COOK("hote", "parade"));
    assert.deepEqual(served, []);
    buttonOf(warned, "Cancel").click();
    await repos();
    assert.deepEqual(served, []);
    assert.ok(!vue.element("rail").dessous("section").some(({ className }) => className === "confirmation"));

    buttonOf(tab, TO_HERE).click();
    await repos();
    const again = vue.element("rail").dessous("section").find(({ className }) => className === "confirmation") ?? assert.fail("pas de confirmation");
    (again.dessous("button").find(({ textContent }) => /anyway/.test(textContent)) ?? assert.fail("pas de « oui »")).click();
    await repos();
    await repos();
    assert.deepEqual(vue.dernier("demenagerLaCuisine"), ["parade", "gmac"]);
  });
});
