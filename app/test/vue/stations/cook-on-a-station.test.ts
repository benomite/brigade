import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import type { Home } from "../../../src/home.ts";
import { forTheBar } from "../../../src/bar.ts";
import { EXAMPLE, type Project } from "../../../src/config.ts";
import { PALETTE } from "../../../src/colors.ts";
import { HEADINGS } from "../../../src/tabs.ts";
import { calibrationRecommended, EFFORTS, machineProposed, MODELS, type ProjectSeen, type SeenOfProjects } from "../../../src/projects/projects.ts";
import type { StationVue, SeenOfStations } from "../../../src/stations/stations.ts";
import { ASKED } from "../../../src/vue/project/stations/AddStation.js";
import { ADD_A_SERVER, INSTALL_COMMAND } from "../../../src/vue/components/add-server/add-server.js";
import { ENGINE_NOT_ALLOWED } from "../../../src/vue/stations/choice.js";
import { DOES_NOT_COOK } from "../../../src/vue/stations/stations-of-project.js";
import { ADD, WHO_COOKED } from "../../../src/vue/stations/stations-tab.js";
import { CHOOSE } from "../../../src/vue/stations/state.js";
import { type Fake, type Played, playTheVue, openTab, repos } from "../../helpers/false-vue.ts";

const A = "2026-12-31T10:00:00.000Z";
const REPOSITORY = "benomite/parade";
const online = (id: string, name: string, fields: Partial<StationVue> = {}): StationVue => ({ id, nom: name, machine: "Linux 6.1.0", etat: "en-ligne", ligne: "online", dit: "online", version: "2.4.0", projets: [], max: "connectee", ...fields });
const MAC = online("gmac", "macbook", { machine: "macOS 25.0.0" });
const SERVER = online("gserver", "server", { projets: ["cantine", "atelier"], moteur: { id: "claude-subscription", fallback: false, until: null } });
const WINDOWS = online("gpc", "pc", { machine: "Windows_NT 10.0" });
const ON_CODEX = online("gpi", "pi", { moteur: { id: "codex", fallback: false, until: null } });
const CANNOT_READ = "it cannot read benomite/parade: repository not found";
const BLIND = online("gnas", "nas", { refusals: [{ repo: "Benomite/Parade", reason: CANNOT_READ }] });
const OLD = online("gold", "old-box", { etat: "hors-ligne", dit: "offline for 3 days" });
const PHONE = online("gphone", "phone", { cuisine: false });
const HOME: Home = { projets: [] };
const PARADE: Project = { nom: "parade", dossier: "/tmp/parade", depot: REPOSITORY, base: "main" };
const NOBODY_ON_GITHUB = { nom: "parade", depot: REPOSITORY, base: "main", suiviPar: undefined, stations: [], servi: null, cuitSur: null, demenagement: null } as unknown as ProjectSeen;
const SEEN: SeenOfProjects = { a: A, projets: [NOBODY_ON_GITHUB], locale: "gmac", recommandee: "gmac", avertissements: {}, machines: { gmac: machineProposed(MAC) }, calibrage: calibrationRecommended([]) };

async function thePage(stations: StationVue[] = [MAC, SERVER, WINDOWS, ON_CODEX, BLIND, OLD, PHONE]) {
  const vue = await playTheVue({
    demarrage: () => ({
      configuration: forTheBar({ chemin: "/tmp/app.json", projets: [PARADE] }),
      palette: PALETTE,
      exemple: EXAMPLE,
      rubriques: HEADINGS,
      gestes: {},
      calibrage: { modeles: MODELS, efforts: EFFORTS },
      stations: { a: A, stations } satisfies SeenOfStations,
      accueil: HOME,
      projetsDesStations: SEEN,
    }),
    espace: () => [],
    projetsServis: () => ({ depots: [] }),
    moteursDuProjet: () => ["claude-subscription"],
    cuireSurUneStation: (_: string, station: string) => ({ demandee: station === "gserver" ? "server" : "pc" }),
  } as never);
  (vue.element("projets").children.at(1) ?? assert.fail("pas de case « parade »")).click();
  await repos();
  await openTab(vue, "Stations");
  return vue;
}

const tab = (vue: Played) => vue.element("rail").children.find(({ dataset }) => dataset.bloc === "stations-tab") ?? assert.fail("pas d'onglet des stations");
const top = (vue: Played) => tab(vue).children.find(({ className }) => className === "haut-des-stations") ?? assert.fail("pas de ligne du haut");
const sentence = (vue: Played) => top(vue).dessous("p").find(({ className }) => className === "phrase")?.dessous("strong")[0]?.textContent ?? "";
const button = (or: Fake, text: string) => or.dessous("button").find((candidate) => candidate.textContent === text) ?? assert.fail(`pas de bouton « ${text} »`);
const theChoice = (vue: Played) => tab(vue).dessous("section").find(({ className }) => className === "choix-des-stations") ?? assert.fail("pas de choix");
const lines = (choice: Fake) => choice.dessous("li").map((line) => ({ name: line.dessous("button")[0]?.textContent, offered: line.dessous("button")[0]?.disabled !== true, note: line.dessous("span").find(({ className }) => className === "dit")?.textContent }));

async function openTheChoice() {
  const vue = await thePage();
  button(top(vue), CHOOSE).click();
  for (let turn = 0; turn < 3; turn++) await repos();
  return vue;
}

describe("« Who cooks <project>? » offers the stations of the account (#6707)", () => {
  test("every online station of the account, by its name, next to « this computer »; offline ones, phones and this computer's own station are not there", async () => {
    const vue = await openTheChoice();
    assert.equal(theChoice(vue).dessous("p").find(({ className }) => className === "attendu")?.textContent, WHO_COOKED("parade"));
    assert.deepEqual(lines(theChoice(vue)).filter(({ offered }) => offered).map(({ name }) => name), ["this computer", "server", "pc"]);
    assert.deepEqual(vue.dernier("moteursDuProjet"), ["parade"]);
  });

  test("a station that cannot take it is shown with its reason, not offered: its engine is not one the project allows, or it said it cannot read the repository", async () => {
    const vue = await openTheChoice();
    assert.deepEqual(
      lines(theChoice(vue)).filter(({ offered }) => !offered),
      [
        { name: "pi", offered: false, note: ENGINE_NOT_ALLOWED("codex", "parade", ["claude-subscription"]) },
        { name: "nas", offered: false, note: CANNOT_READ },
      ],
    );
    assert.equal(ENGINE_NOT_ALLOWED("codex", "parade", ["claude-subscription"]), "its engine, Codex, is not one parade allows (Claude subscription)");
    assert.ok(tab(vue).textContent.includes(DOES_NOT_COOK("nas", "parade", CANNOT_READ)), "the tab says it too, above the choice");
  });

  test("one click asks the station, with no terminal; once it publishes the project, the tab says « Cooked by <station> · online »", async () => {
    const vue = await openTheChoice();
    button(theChoice(vue), "server").click();
    for (let turn = 0; turn < 4; turn++) await repos();
    assert.deepEqual(vue.dernier("cuireSurUneStation"), ["parade", "gserver"]);
    assert.ok(tab(vue).textContent.includes(ASKED("server", "parade")), tab(vue).textContent);
    vue.dire("surStations", { a: A, stations: [MAC, { ...SERVER, projets: [...SERVER.projets, "parade"] }] });
    await repos();
    assert.equal(sentence(vue), "Cooked by server · online");
  });

  test("a project a station already cooks offers no other station: two stations are never asked one project", async () => {
    const vue = await thePage([MAC, { ...SERVER, projets: ["parade"] }, WINDOWS]);
    button(top(vue), ADD).click();
    for (let turn = 0; turn < 3; turn++) await repos();
    assert.deepEqual(lines(theChoice(vue)).map(({ name }) => name), ["this computer"]);
  });

  test("« Add a server » is under the top line and under the choice, and folds the line docs/installation-station.md publishes", async () => {
    const vue = await thePage();
    const underTop = tab(vue).children.find(({ className }) => className.includes("ajout-de-serveur")) ?? assert.fail("no « Add a server » under the top line");
    assert.ok(tab(vue).children.indexOf(underTop) > tab(vue).children.indexOf(top(vue)));
    assert.equal(underTop.dessous("strong")[0]?.textContent, ADD_A_SERVER);
    button(top(vue), CHOOSE).click();
    for (let turn = 0; turn < 3; turn++) await repos();
    assert.ok(theChoice(vue).children.some(({ className }) => className.includes("ajout-de-serveur")), "no « Add a server » under the choice");
    assert.equal(theChoice(vue).dessous("pre")[0]?.textContent, INSTALL_COMMAND);
    const guide = readFileSync(join(import.meta.dirname, "../../../../docs/installation-station.md"), "utf8");
    assert.ok(guide.includes(INSTALL_COMMAND), "the app gives the command the installation guide publishes");
  });
});
