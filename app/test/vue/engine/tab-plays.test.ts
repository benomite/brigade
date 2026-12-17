// Le moteur sur la carte, l'app jouée (#3746, #5760) : l'onglet Stations d'un projet que ce Mac sert. Sa carte dit le seul moteur
// qui tourne, l'abonnement Claude, que les réglages de sa station aient gardé un ancien choix (Codex, une clé d'API, un secours)
// ou rien ; elle ne dit jamais un moteur que les cooks ignorent.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import type { Home } from "../../../src/home.ts";
import { putAside } from "../../../src/awaiting.ts";
import { forTheBar } from "../../../src/bar.ts";
import { EXAMPLE, type Project } from "../../../src/config.ts";
import { PALETTE } from "../../../src/colors.ts";
import { holdFacts } from "../../../src/facts.ts";
import { HEADINGS } from "../../../src/tabs.ts";
import { calibrationRecommended, EFFORTS, machineProposed, MODELS, type ProjectSeen, type SeenOfProjects } from "../../../src/projects/projects.ts";
import { readSettingsOfTheStation, shownSettings } from "../../../src/settings-of-the-station.ts";
import type { StationVue, SeenOfStations } from "../../../src/stations/stations.ts";
import { type Played, playTheVue, openTab, repos } from "../../helpers/false-vue.ts";

process.env.TZ = "UTC";
const A = "2026-11-12T10:00:00.000Z";
const REPOSITORY = "benomite/parade";
const MAC: StationVue = { id: "gmac", nom: "macbook", machine: "macOS 25.0.0", coeurs: 12, etat: "en-ligne", ligne: "online", dit: "online", version: "2.4.0", projets: ["parade"], max: "connectee" };
const HOME: Home = { projets: [] };
const PARADE: Project = { nom: "parade", dossier: "/tmp/parade", depot: REPOSITORY, base: "main" };
const ON_THIS_MAC: ProjectSeen = { nom: "parade", depot: REPOSITORY, base: "main", suiviPar: undefined, stations: [], cuitSur: null, demenagement: null } as never;
const SEEN: SeenOfProjects = { a: A, projets: [ON_THIS_MAC], locale: "gmac", recommandee: "gmac", avertissements: {}, machines: { gmac: machineProposed(MAC) }, calibrage: calibrationRecommended([]) };
const lineOfMac = { station: "macbook/claude", distante: false, plafond: 2, ordinaires: false, bacASable: null, prendOrdinaires: true, cuisson: "idle", arreteeDepuis: null, refus: null, presente: true, cooks: [] };
const facts = (line: object) => ({ etat: "ouverte", lu: A, compteurs: { rail: 0, auTravail: 0, aLaPass: 0, attend: 0, livres24h: 0 }, attend: [], livres: [], stations: [line] });

const roots: string[] = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

// Ce Mac sert parade ; ses réglages gardent `engine` ; `facts` publie sa ligne.
async function thePage(engine: string | undefined, line: object, fallback = "claude-api-key", lacks?: (id: string) => string | null) {
  const root = mkdtempSync(join(tmpdir(), "moteur-onglet-"));
  roots.push(root);
  const file = join(root, "station-reglages.json");
  if (engine !== undefined) writeFileSync(file, JSON.stringify({ engine, fallbackEngine: fallback }));
  const vue = await playTheVue({
    demarrage: () => ({
      configuration: forTheBar({ chemin: "/tmp/app.json", projets: [PARADE] }, () => true, (name) => name === "parade"),
      palette: PALETTE,
      exemple: EXAMPLE,
      rubriques: HEADINGS,
      gestes: {},
      calibrage: { modeles: MODELS, efforts: EFFORTS },
      stations: { a: A, stations: [MAC] } satisfies SeenOfStations,
      accueil: HOME,
      projetsDesStations: SEEN,
    }),
    espace: () => [],
    projetsServis: () => ({ depots: [REPOSITORY] }),
    lireReglagesDeLaStation: () => shownSettings(readSettingsOfTheStation(file, { clone: "/st/clones", worktrees: "/st/worktrees" }), root, lacks),
  } as never);
  (vue.element("projets").children.at(1) ?? assert.fail("pas de case « parade »")).click();
  await repos();
  const heldOnes = holdFacts();
  const receivedOne = heldOnes.recevoir({ projet: "parade", demande: 0, a: A, sorties: [{ commande: "facts", texte: JSON.stringify(facts(line)) }] });
  const drawable = heldOnes.attendre(putAside({ projet: "parade", demande: 0, a: A, sorties: [{ commande: "status", texte: "" }] })) ?? receivedOne;
  vue.dire("surFaits", { ...drawable, demande: vue.dernier("faits")[0] as number });
  await repos();
  await openTab(vue, "Stations");
  for (let tour = 0; tour < 4; tour++) await repos();
  return vue;
}

const card = (vue: Played) => vue.element("rail").dessous("section").find(({ className }) => className === "carte-de-station") ?? assert.fail("pas de carte");
const line = (vue: Played, classe: string) => card(vue).dessous("p").find(({ className }) => className === classe);

describe("le moteur sur la carte de cet ordinateur, l'app jouée (#3746, #5760)", () => {
  for (const [name, engine] of [
    ["sans choix gardé, la carte dit l'abonnement Claude", undefined],
    ["un choix de la clé d'API est dit tel quel (#5859)", "claude-api-key"],
  ] as const) {
    test(name, async () => {
      const vue = await thePage(engine, lineOfMac);
      assert.equal(line(vue, "moteur-de-la-carte")?.textContent, engine === undefined ? "engine: Claude (subscription)" : "engine: Claude (API key)");
      assert.equal(line(vue, "moteur-en-secours"), undefined);
    });
  }

  test("a fallback this computer lacks the safeguards of: the main engine still cooks, the card does not say nothing cooks", async () => {
    const vue = await thePage("claude-subscription", lineOfMac, "codex", (id) => (id === "codex" ? "engine Codex cannot supply the safeguard \"isolation\"" : null));
    assert.equal(line(vue, "moteur-de-la-carte moteur-en-secours-inutilisable")?.textContent, "engine: Claude (subscription) (fallback unusable here: engine Codex cannot supply the safeguard \"isolation\")");
    assert.equal(line(vue, "moteur-en-refus"), undefined);
  });
});
