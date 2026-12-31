import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { StationVue } from "../../../src/stations/stations.ts";
import { choiceOfStation, choiceOfDisplacement, HERE, setTheChoice, type Choice } from "../../../src/vue/stations/choice.js";
import { isOneComputer } from "../../../src/vue/stations/state.js";
import { Fake } from "../../helpers/false-vue.ts";

const doc = { createElement: (balise: string) => new Fake(balise) };
type Tree = { balise: string; classe: string; donnees: Record<string, string>; texte: string; enfants: Tree[] };
const tree = (pose: Fake): Tree => ({ balise: pose.balise, classe: pose.className, donnees: { ...pose.dataset }, texte: pose.children.length === 0 ? pose.textContent : "", enfants: pose.children.map(tree) });

const recordedOne = (id: string, name: string, available: boolean, platform = "linux") => ({
  id,
  name,
  platform,
  machine: "",
  version: "2.4.0",
  registeredAt: "2026-10-01T08:00:00.000Z",
  lastSeen: "2026-11-11T11:38:00.000Z",
  refreshMs: 120_000,
  stoppedAt: null,
  available,
  selection: [],
});
const vue = (id: string, name: string, state: StationVue["etat"], machine: string): StationVue => ({ id, nom: name, machine, etat: state, ligne: "", dit: state === "en-ligne" ? "online" : "offline for 22 min", version: "2.4.0", projets: [], max: null });

describe("le choix de station, une seule pièce (#3195)", () => {

  test("un choix qui s'écrit grise les boutons et le dit sur sa ligne ; un refus se dit en une ligne", () => {
    const choice = choiceOfStation({ ici: true });
    const [list, refusal] = setTheChoice(doc as never, { choix: choice, enCours: HERE, refus: { ligne: "nothing was written: GitHub refused", detail: "403" } }, () => {}) as unknown as Fake[];
    assert.equal(list?.dessous("button")[0]?.disabled, true);
    assert.match(list?.textContent ?? "", /Saving…/);
    assert.match(refusal?.textContent ?? "", /nothing was written: GitHub refused/);
  });

  test("le choix d'un déménagement : cet ordinateur d'abord, recommandé en ligne ; une box hors ligne dit comment la ramener", () => {
    const choice = choiceOfDisplacement([vue("gbox", "nas", "hors-ligne", "Linux 6.1.0"), vue("gpc", "pc", "en-ligne", "Windows 11"), vue("gmac", "macbook", "en-ligne", "macOS 25.0.0")], { locale: "gmac", ordinateur: isOneComputer });
    assert.deepEqual(choice.map(({ cle: key, nom: name, recommande: recommended, hote: host }) => [key, name, recommended, host]), [["gmac", "this computer", true, "macbook"], ["gpc", "pc", false, undefined], ["gbox", "nas", false, undefined]]);
    assert.equal(choice[2]?.absente, "Offline for 22 min: switch nas on, or start its brigade-station service there: it starts with the machine");
  });
});

describe("the stations of the account in « Who cooks <project>? » (#6707)", () => {
  const server = { ...vue("gserver", "server", "en-ligne", "Linux 6.1.0"), projets: ["cantine"] };
  const cooking = { ...vue("gbox", "box", "en-ligne", "Linux 6.1.0"), projets: ["parade"] };
  test("a station that already cooks the project is not offered again; with no « this computer », the first station offered is recommended, else the server the project is set to cook on", () => {
    const stations = [cooking, server, vue("gpc", "pc", "en-ligne", "Windows 11")];
    assert.deepEqual(choiceOfStation({ ici: false, projet: "parade", depot: "o/parade", stations }).map(({ nom: name, recommande: recommended }) => [name, recommended]), [["server", true], ["pc", false]]);
    assert.deepEqual(choiceOfStation({ ici: true, projet: "parade", depot: "o/parade", stations }).map(({ nom: name, recommande: recommended }) => [name, recommended]), [["this computer", true], ["server", false], ["pc", false]]);
    assert.deepEqual(choiceOfStation({ ici: true, serveur: "pc", projet: "parade", depot: "o/parade", stations }).map(({ nom: name, recommande: recommended }) => [name, recommended]), [["this computer", false], ["server", false], ["pc", true]]);
  });

  test("a station that cannot take it keeps its line, its button disabled and its reason beside it", () => {
    const choice = choiceOfStation({ ici: false, projet: "parade", depot: "o/parade", stations: [{ ...server, refusals: [{ repo: "o/parade", reason: "it cannot read o/parade" }] }] });
    assert.deepEqual(choice, [{ cle: "gserver", nom: "server", horsLigne: false, recommande: false, refus: "it cannot read o/parade" }]);
    const [list] = setTheChoice(doc as never, { choix: choice }, () => {}) as unknown as Fake[];
    assert.equal(list?.dessous("button")[0]?.disabled, true);
    assert.equal(list?.dessous("span").find(({ className }) => className === "dit")?.textContent, "it cannot read o/parade");
  });
});
