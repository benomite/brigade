// #4974 : l'app ouverte relance la station de cet ordinateur quand rien ne tourne et que personne ne l'a arrêtée, trois
// essais au plus ; ensuite elle le dit en une ligne, et « Start it again » en tente un de plus. Une station qu'une personne
// a arrêtée (« Quit the station ») n'est jamais relancée. Le lanceur est faux : il prend la station, ou n'en fait rien.
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { jusqua, repertoireTemporaire } from "../../../runtime/test/outils.ts";
import { renderTheStation, takeTheStation, holdingOfTheStation } from "../../src/workstation/station.ts";
import { holdTheStationOfBackground } from "../../src/station-background/attached.ts";
import { quitTheStation } from "../../src/tray-background/system.ts";
import { writeStateOfBackground } from "../../src/station-background/background.ts";
import { forTheBar } from "../../src/bar.ts";

function app(t: TestContext, works: { value: boolean }, launchd?: { calls: number[]; refus?: string }) {
  const root = repertoireTemporaire(t);
  const launches: number[] = [];
  const lines: string[] = [];
  // Une station tenue par ce process, puis rendue : plus rien ne tourne.
  assert.equal(takeTheStation(root, process.pid), undefined);
  const station = holdTheStationOfBackground({
    racine: root,
    inscrire: async () => ({ par: launchd === undefined ? "aucune" : "launchd" }),
    ...(launchd === undefined
      ? {}
      : {
          relancerParLaunchd: async () => {
            launchd.calls.push(Date.now());
            if (launchd.refus !== undefined) return { refus: launchd.refus };
            if (works.value) takeTheStation(root, process.pid);
            return { par: "launchd" as const };
          },
        }),
    lancer: () => {
      launches.push(Date.now());
      if (works.value) takeTheStation(root, process.pid);
    },
    appairer: async () => ({ refus: "-" }),
    dire: (line) => lines.push(line),
    pasMs: 10,
    graceMs: 30,
    reessaiMs: 30,
    attenteMs: 60,
  });
  t.after(() => {
    station.fermer();
    renderTheStation(root, process.pid);
  });
  return { root, station, launches, lines, stop: () => renderTheStation(root, process.pid) };
}

test("une station qui a disparu sans qu'on l'arrête est relancée, sans message", async (t) => {
  const { station, launches, stop } = app(t, { value: true });
  await station.pret;
  await jusqua(() => station.tourne(), 2_000);
  stop();
  await jusqua(() => launches.length === 1 && station.tourne(), 3_000);
  assert.equal(station.arretee(), undefined);
  assert.equal(launches.length, 1);
});

test("trois essais ratés : l'app cesse d'essayer et dit en une ligne que la cuisine est arrêtée, et pourquoi", async (t) => {
  const { station, launches, lines, stop } = app(t, { value: false });
  await station.pret;
  await jusqua(() => station.tourne(), 2_000);
  stop();
  await jusqua(() => station.arretee() !== undefined, 3_000);
  assert.match(station.arretee() ?? "", /^this computer's kitchen is stopped — the background station did not start within \d+ s/);
  assert.equal(launches.length, 3);
  // Elle ne réessaie plus d'elle-même.
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(launches.length, 3);
  assert.match(lines.join("\n"), /stops trying|stopped —/);
});

test("« Start it again » tente une fois de plus : réussi, le message s'efface ; raté, il reste", async (t) => {
  const works = { value: false };
  const { station, launches, stop } = app(t, works);
  await station.pret;
  await jusqua(() => station.tourne(), 2_000);
  stop();
  await jusqua(() => station.arretee() !== undefined, 3_000);
  const before = launches.length;
  assert.match((await station.relancer()) ?? "", /did not start/);
  assert.equal(launches.length, before + 1, "un seul essai");
  assert.notEqual(station.arretee(), undefined);
  works.value = true;
  assert.equal(await station.relancer(), undefined);
  assert.equal(launches.length, before + 2);
  assert.equal(station.arretee(), undefined);
  assert.equal(station.tourne(), true);
});

test("une cuisine qu'une personne a arrêtée reste arrêtée : jamais relancée, aucun message", async (t) => {
  const { root, station, launches, stop } = app(t, { value: true });
  await station.pret;
  await jusqua(() => station.tourne(), 2_000);
  const run = async () => ({ code: 0, sortie: "" });
  assert.deepEqual(await quitTheStation({ plateforme: "darwin", maison: "/Users/x", localAppData: undefined, uid: 501, binaire: "/a", executer: run, racine: root }), []);
  stop();
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(launches.length, 0);
  assert.equal(station.arretee(), undefined);
  assert.equal(holdingOfTheStation(root), undefined);
});

test("la barre porte la ligne de la cuisine arrêtée sur les projets qui cuisent ici", () => {
  const configuration = { chemin: "/c/app.json", projets: [{ nom: "a", dossier: "/p/a" }, { nom: "b", dossier: "/p/b" }] };
  const [a, b] = forTheBar(configuration, () => true, (name) => name === "a", () => false, () => null, () => null, () => "this computer's kitchen is stopped — x").projets;
  assert.equal(a?.cuisineArretee, "this computer's kitchen is stopped — x");
  assert.equal(b?.cuisineArretee, undefined);
  assert.equal(forTheBar(configuration, () => true, () => true, () => false).projets[0]?.cuisineArretee, undefined);
});

test("sur un Mac, la relance passe par launchd et ne lance jamais l'hôte elle-même : automatique comme « Start it again »", async (t) => {
  const calls: number[] = [];
  const works = { value: true };
  const { root, station, launches, stop } = app(t, works, { calls });
  // launchd lance l'hôte à l'inscription : ici, l'hôte est tenu avant que l'app ne regarde.
  takeTheStation(root, process.pid);
  await station.pret;
  await jusqua(() => station.tourne(), 2_000);
  stop();
  await jusqua(() => calls.length === 1 && station.tourne(), 3_000);
  assert.equal(launches.length, 0, "l'hôte n'est pas lancé hors de launchd");
  stop();
  works.value = false;
  await jusqua(() => station.arretee() !== undefined, 3_000);
  assert.equal(launches.length, 0);
  works.value = true;
  assert.equal(await station.relancer(), undefined);
  assert.equal(launches.length, 0, "« Start it again » passe aussi par launchd");
  assert.ok(calls.length >= 4);
});

test("sur un Mac, l'app n'y touche pas pendant un redémarrage vers une release", async (t) => {
  const calls: number[] = [];
  const { root, station, launches, stop } = app(t, { value: true }, { calls });
  takeTheStation(root, process.pid);
  await station.pret;
  await jusqua(() => station.tourne(), 2_000);
  writeStateOfBackground(root, { pid: process.pid, etat: "demarree", redemarrage: "9.9.9", motif: null });
  stop();
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(calls.length, 0);
  assert.equal(launches.length, 0);
  assert.equal(station.arretee(), undefined);
});

test("« Quit the station » pose la marque de l'arrêt demandé sur Linux et sous Windows aussi : la cuisine n'y est pas relancée (#4975)", async (t) => {
  for (const plateforme of ["linux", "win32"] as const) {
    const { root, station, launches, stop } = app(t, { value: true });
    await station.pret;
    await jusqua(() => station.tourne(), 2_000);
    const run = async () => ({ code: 0, sortie: "" });
    await quitTheStation({ plateforme, maison: "/home/x", localAppData: undefined, uid: 1000, binaire: "/a", executer: run, racine: root });
    stop();
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(launches.length, 0, plateforme);
    assert.equal(station.arretee(), undefined, plateforme);
  }
});
