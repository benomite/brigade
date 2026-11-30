// La page d'un projet qui cuit sur cet ordinateur (#1124) : quand la station de cet ordinateur ne
// tourne pas, rien n'en est lu, et la page le dit en une ligne au lieu de rester vide. Dès que la
// station tourne, le rail, la file et les cartes reprennent la place de cette ligne, sans
// redémarrer l'app. Un projet servi par une autre station ne la porte jamais.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { forTheBar } from "../src/bar.ts";
import { header } from "../src/card.ts";
import { EXAMPLE } from "../src/config.ts";
import { PALETTE } from "../src/colors.ts";

import { HEADINGS } from "../src/tabs.ts";
import { EFFORTS, MODELS } from "../src/projects/projects.ts";
import type { Terminal } from "../src/terminals.ts";
import { type Played, playTheVue, repos } from "./helpers/false-vue.ts";

const LINE = "this computer's station is not running";
const CONFIGURATION = { chemin: "/tmp/app.json", projets: [{ nom: "parade", dossier: "/tmp/parade" }, { nom: "cantine", dossier: "/tmp/cantine" }] };
const SECOND: Terminal = { id: 1, projet: "parade", genre: "second", titre: "second · claude", note: "session neuve", arrete: false };
const served = (project: { nom: string }) => project.nom === "cantine";
const here = (name: string) => name === "parade";

describe("la station de cet ordinateur ne tourne pas : la barre le marque sur les projets qui cuisent ici", () => {
  test("seul un projet qui cuit ici porte « sansStation » — pas celui d'une autre station, pas quand la station tourne", () => {
    const stopped = forTheBar(CONFIGURATION, served, here, () => false).projets;
    assert.equal(stopped[0]?.sansStation, true);
    assert.equal(stopped[1]?.sansStation, undefined);
    const runs = forTheBar(CONFIGURATION, served, here, () => true).projets;
    assert.equal(runs[0]?.sansStation, undefined);
    // Sans rien dire de la station (la barre d'avant), personne n'est marqué.
    assert.equal(forTheBar(CONFIGURATION, undefined, here).projets[0]?.sansStation, undefined);
  });
});

const startup = (runs: boolean) => () => ({
  configuration: forTheBar(CONFIGURATION, served, here, () => runs),
  palette: PALETTE,
  exemple: EXAMPLE,
  rubriques: HEADINGS,
  gestes: {},
  calibrage: { modeles: MODELS, efforts: EFFORTS },
  });

async function open(runs: boolean, rank: number): Promise<Played> {
  const vue = await playTheVue({ demarrage: startup(runs), espace: () => [SECOND] });
  (vue.element("projets").children.at(rank) ?? assert.fail("pas d'entrée")).click();
  await repos();
  return vue;
}

// Ce que la page de l'espace dit au centre : le rail, ou la ligne qui le remplace.
const center = (vue: Played) => vue.element("rail");

const CARD = { ticket: 12, etat: "servi", ton: "vert", titre: "Validation SIRET", fiche: header({ titre: "Validation SIRET" }), ouvrable: true, attendu: true, pr: true, attend: ["livraison verte, non mergée"], dit: [] };
// Un rail lu sur GitHub (#4969), tel que la lecture le rend.
const RAIL_READ = (request: number) =>
  ({
    projet: "parade",
    demande: request,
    a: new Date().toISOString(),
    tableau: {
      etat: "ouverte",
      ton: "vert",
      arretee: false,
      tick: "dernier tick il y a 12 s",
      compteurs: [{ libelle: "rail", nombre: 1 }],
      cooks: { enCours: [], vide: "aucun cook en cours" },
      evenement: "rien",
      rail: { colonnes: [{ nom: "Validation SIRET", ton: "rouge", compte: "1", cartes: [CARD], vide: "aucun ticket" }], hors: [], attendLu: new Date().toISOString() },
    },
  }) as never;

const drawn = (vue: Played) => center(vue).children.some(({ balise }) => balise === "div");

describe("la page d'un projet qui cuit ici, station arrêtée", () => {
  test("rien de lu : la seule ligne dit que la station de cet ordinateur ne tourne pas — ni page vide, ni carte", async () => {
    const vue = await open(false, 1);

    assert.equal(center(vue).hidden, false);
    assert.ok(center(vue).textContent.startsWith(LINE), center(vue).textContent);
    assert.ok(!vue.poses().some(({ id }) => id === "carte"));
    assert.ok(!drawn(vue));
  });

  test("#4969 : le rail lu sur GitHub reste montré, la ligne est au-dessus — elle ne le remplace jamais", async () => {
    const vue = await open(false, 1);
    vue.dire("surFaits", RAIL_READ(vue.dernier("faits")[0] as number));
    await repos();

    const [first] = center(vue).children;
    assert.equal(first?.textContent, LINE);
    assert.ok(drawn(vue), "le rail lu est posé sous la ligne");
  });

  test("la station démarre : la ligne s'en va, le rail reste — l'app n'est pas relancée", async () => {
    const vue = await open(false, 1);
    vue.dire("surFaits", RAIL_READ(vue.dernier("faits")[0] as number));
    vue.dire("surConfiguration", forTheBar(CONFIGURATION, served, here, () => true), []);
    await repos();

    assert.doesNotMatch(center(vue).textContent, /not running/);
    assert.ok(drawn(vue), "le rail reste posé");
  });

  test("la station s'arrête sous une page ouverte : la ligne revient au-dessus du rail", async () => {
    const vue = await open(true, 1);
    vue.dire("surFaits", RAIL_READ(vue.dernier("faits")[0] as number));
    await repos();
    assert.doesNotMatch(center(vue).textContent, /not running/);

    vue.dire("surConfiguration", forTheBar(CONFIGURATION, served, here, () => false), []);
    await repos();

    assert.equal(center(vue).children[0]?.textContent, LINE);
    assert.ok(drawn(vue), "le rail reste posé");
  });

  test("un projet servi par une autre station ne porte jamais la ligne, station arrêtée ou non", async () => {
    for (const runs of [false, true]) {
      const vue = await open(runs, 2);
      assert.doesNotMatch(center(vue).textContent, /not running/);
      assert.equal(center(vue).hidden, false);
    }
  });
});

describe("la cuisine de cet ordinateur tourne sur une version plus ancienne que l'app (#4885)", () => {
  const LINE_OLDER = { line: "This computer's kitchen still runs 1.2.4. The update to 1.4.0 failed.", detail: "the new host did not take over within 60 s" };
  test("seul un projet qui cuit ici porte la ligne `cuisineAncienne`, une seule, avec la version et la cause", () => {
    const shown = forTheBar(CONFIGURATION, served, here, () => true, () => null, () => LINE_OLDER).projets;
    assert.equal(shown[0]?.cuisineAncienne, LINE_OLDER);
    assert.equal(shown[1]?.cuisineAncienne, undefined);
    assert.equal(forTheBar(CONFIGURATION, served, here, () => true).projets[0]?.cuisineAncienne, undefined);
  });
});
