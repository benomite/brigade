// Les portes de la station : une par projet de sa configuration, chacune avec
// la liste blanche de son projet, et celle de la station. Tout se joue sur la
// boucle locale — l'« extérieur » est un serveur du test.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { connect, createServer, type AddressInfo, type Server } from "node:net";
import { join } from "node:path";
import { describe, test, type TestContext } from "node:test";
import { sleep } from "../../src/shared/sleep.ts";
import { KITCHEN_ALLOWLIST } from "../../src/station/porte-journal.ts";
import { ouvrirPorte } from "../../src/station/porte.ts";
import { ecrirePortes, lirePortes, tenirPortes } from "../../src/station/portes.ts";
import { jusqua, lancer, repertoireTemporaire } from "../outils.ts";
import { posixOnly } from "../support/plateforme.ts";

// La porte de la station, attendue : elle ne joint rien sans elle. Rend son port dès que le fichier le porte.
async function attendrePorteDeLaStation(fichier: string, options: { dire: (ligne: string) => void; pasMs?: number; patienceMs?: number }): Promise<number> {
  const pas = options.pasMs ?? 200;
  const debut = Date.now();
  let dit = false;
  for (;;) {
    const { station } = lirePortes(fichier);
    if (station !== null) return station;
    if (!dit && Date.now() - debut >= (options.patienceMs ?? 3000)) {
      options.dire(`brigade : la station attend sa porte — brigade-station-porte.service n'a pas encore écrit son port dans ${fichier} (journalctl -u brigade-station-porte.service)`);
      dit = true;
    }
    await sleep(pas);
  }
}

const TENIR = join(import.meta.dirname, "../../src/station/tenir-portes.ts");

const ecouter = (serveur: Server) => new Promise<number>((resoudre) => serveur.listen(0, "127.0.0.1", () => resoudre((serveur.address() as AddressInfo).port)));

// Un « extérieur » qui accepte tout et ne dit rien.
async function exterieur(t: TestContext) {
  const serveur = createServer((prise) => prise.on("error", () => {}));
  const port = await ecouter(serveur);
  t.after(() => void serveur.close());
  return port;
}

// Demande un tunnel à la porte, et rend la première ligne de sa réponse.
function demander(port: number, cible: string): Promise<string> {
  return new Promise((resoudre, rejeter) => {
    const prise = connect({ host: "127.0.0.1", port });
    let recu = "";
    prise.on("error", rejeter);
    prise.on("connect", () => prise.write(`CONNECT ${cible} HTTP/1.1\r\nHost: ${cible}\r\n\r\n`));
    prise.on("data", (morceau) => {
      recu += morceau.toString();
      if (!recu.includes("\r\n")) return;
      prise.destroy();
      resoudre(recu.split("\r\n")[0] ?? "");
    });
  });
}

// Une station d'essai : sa configuration, et pour chaque projet le fichier où la
// cuisine a publié ce que son dépôt déclare.
function uneStation(t: TestContext, projets: Record<string, string[]>) {
  const racine = repertoireTemporaire(t);
  const fichier = join(racine, "portes.json");
  const configurer = (noms: string[]) => writeFileSync(join(racine, "projets"), noms.map((nom) => `${nom} acme/${nom} main\n`).join(""));
  configurer(Object.keys(projets));
  for (const [nom, hosts] of Object.entries(projets)) {
    mkdirSync(join(racine, "kitchen", nom), { recursive: true });
    writeFileSync(join(racine, "kitchen", nom, KITCHEN_ALLOWLIST), JSON.stringify({ base: "main", hosts, problems: [] }));
  }
  return { racine, fichier, configurer };
}

// Les refus qu'une porte a dits sur sa sortie, pour un projet.
const refus = (lignes: string[], nom: string) => lignes.filter((ligne) => ligne.startsWith(`brigade [${nom}] : outgoing connection refused`)).map((ligne) => ligne.replace(/^.*refused — /, ""));

async function tenir(t: TestContext, racine: string, fichier: string, vers: number) {
  const lignes: string[] = [];
  const tenues = await tenirPortes({
    racine,
    fichier,
    dire: (ligne) => void lignes.push(ligne),
    // Aucune relecture ne vient d'une minuterie : le test relit quand il veut.
    relectureMs: 3_600_000,
    // Quel que soit le nom, l'extérieur est le serveur du test.
    ouvrir: (options) => ouvrirPorte({ ...options, joindre: () => connect({ host: "127.0.0.1", port: vers }) }),
  });
  t.after(() => tenues.arreter());
  return { tenues, lignes };
}

describe("les portes de la station", { concurrency: 4 }, () => {
  test("deux projets, deux listes : chacun ne joint que ce que son dépôt déclare — ce qu'un projet ouvre ne l'est pas pour l'autre —, et chaque refus est dit au nom de son projet", async (t) => {
    const { racine, fichier } = uneStation(t, { calcul: ["registry.npmjs.org"], espace: ["pypi.org"] });
    const { tenues, lignes } = await tenir(t, racine, fichier, await exterieur(t));

    const ports = lirePortes(fichier);
    assert.deepEqual(ports, tenues.ports());
    assert.deepEqual(Object.keys(ports.projets), ["calcul", "espace"]);
    const { calcul = 0, espace = 0 } = ports.projets;
    assert.equal(new Set([ports.station, calcul, espace]).size, 3);

    assert.equal(await demander(calcul, "registry.npmjs.org:443"), "HTTP/1.1 200 Connection Established");
    assert.match(await demander(calcul, "pypi.org:443"), /^HTTP\/1\.1 403/);
    assert.equal(await demander(espace, "pypi.org:443"), "HTTP/1.1 200 Connection Established");
    assert.match(await demander(espace, "registry.npmjs.org:443"), /^HTTP\/1\.1 403/);
    // Le socle, à chacun : Anthropic et GitHub.
    for (const port of [calcul, espace]) assert.equal(await demander(port, "api.github.com:443"), "HTTP/1.1 200 Connection Established");

    await jusqua(() => refus(lignes, "calcul").length === 1 && refus(lignes, "espace").length === 1);
    assert.deepEqual(refus(lignes, "calcul"), ["pypi.org:443"]);
    assert.deepEqual(refus(lignes, "espace"), ["registry.npmjs.org:443"]);
  });

  test("la porte de la station ne laisse passer qu'Anthropic et GitHub — rien de ce qu'un projet déclare", async (t) => {
    const { racine, fichier } = uneStation(t, { calcul: ["registry.npmjs.org"] });
    const { tenues, lignes } = await tenir(t, racine, fichier, await exterieur(t));
    const station = tenues.ports().station ?? 0;
    assert.equal(await demander(station, "api.github.com:443"), "HTTP/1.1 200 Connection Established");
    assert.equal(await demander(station, "api.anthropic.com:443"), "HTTP/1.1 200 Connection Established");
    assert.match(await demander(station, "registry.npmjs.org:443"), /^HTTP\/1\.1 403/);
    await jusqua(() => lignes.some((ligne) => ligne.includes("sortie de la station refusée — registry.npmjs.org:443")));
  });

  test("un projet ajouté à la configuration a sa porte ; retiré, il la perd — et le fichier des ports suit", async (t) => {
    const { racine, fichier, configurer } = uneStation(t, { calcul: [], espace: [] });
    configurer(["calcul"]);
    const { tenues, lignes } = await tenir(t, racine, fichier, await exterieur(t));
    assert.deepEqual(Object.keys(lirePortes(fichier).projets), ["calcul"]);

    configurer(["calcul", "espace"]);
    await tenues.relire();
    const { espace = 0 } = lirePortes(fichier).projets;
    assert.ok(espace > 0);
    assert.equal(await demander(espace, "api.github.com:443"), "HTTP/1.1 200 Connection Established");
    assert.ok(lignes.includes(`brigade [espace] : porte ouverte — 127.0.0.1:${espace}, liste blanche lue dans ${join(racine, "kitchen/espace", KITCHEN_ALLOWLIST)}`), lignes.join("\n"));

    configurer(["espace"]);
    await tenues.relire();
    assert.deepEqual(Object.keys(lirePortes(fichier).projets), ["espace"]);
    assert.ok(lignes.includes("brigade [calcul] : retiré de la configuration : sa porte est fermée"), lignes.join("\n"));
  });

  test("relancées, les portes reprennent leurs ports — ceux que la bascule a repris compris ; un port pris, la porte en prend un autre et le dit", async (t) => {
    const { racine, fichier } = uneStation(t, { calcul: [], espace: [] });
    const vers = await exterieur(t);
    const premieres = await tenir(t, racine, fichier, vers);
    const avant = lirePortes(fichier);
    await premieres.tenues.arreter();
    const secondes = await tenir(t, racine, fichier, vers);
    assert.deepEqual(lirePortes(fichier), avant);
    await secondes.tenues.arreter();

    // Le port d'espace est pris par un autre.
    const autre = createServer();
    const pris = await ecouter(autre);
    t.after(() => void autre.close());
    ecrirePortes(fichier, { ...avant, projets: { ...avant.projets, espace: pris } });
    const troisiemes = await tenir(t, racine, fichier, vers);
    const apres = lirePortes(fichier);
    assert.deepEqual([apres.station, apres.projets.calcul], [avant.station, avant.projets.calcul]);
    assert.notEqual(apres.projets.espace, pris);
    assert.ok(troisiemes.lignes.includes(`brigade [espace] : le port ${pris} de sa porte est pris (EADDRINUSE) : elle en prend un autre`), troisiemes.lignes.join("\n"));
  });

  test("le process des portes, tel que son unité le lance : il écrit ses ports, relit sa configuration, et se ferme sur SIGTERM ; sans fichier des ports, il refuse de démarrer", { skip: posixOnly("runs the doors process as its unit does and expects it to write its ports, reread its configuration on SIGHUP, close on SIGTERM and refuse to start without a ports file; Windows cannot send SIGHUP, and kill('SIGTERM') ends the process before its handler runs") }, async (t) => {
    const { racine, fichier, configurer } = uneStation(t, { calcul: [], espace: [] });
    configurer(["calcul"]);
    const tenues = lancer(t, TENIR, [], { BRIGADE_STATION_DIR: racine, BRIGADE_STATION_PORTES: fichier });
    await tenues.attendre("portes de la station ouvertes");
    assert.match(tenues.sortie(), new RegExp(`portes de la station ouvertes — pid ${tenues.process.pid}, ports écrits dans ${fichier} ; 1 projet : calcul`));
    assert.deepEqual(Object.keys(lirePortes(fichier).projets), ["calcul"]);
    configurer(["calcul", "espace"]);
    tenues.process.kill("SIGHUP");
    await jusqua(() => "espace" in lirePortes(fichier).projets);
    tenues.process.kill("SIGTERM");
    assert.equal(await tenues.fin, 0);
    assert.match(tenues.sortie(), /portes de la station fermées \(SIGTERM\)/);
    // Les ports restent écrits : relancées, les portes les reprennent.
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(fichier, "utf8")).projets), ["calcul", "espace"]);

    const sans = lancer(t, TENIR, [], { BRIGADE_STATION_DIR: racine });
    assert.equal(await sans.fin, 2);
    assert.match(sans.sortie(), /les portes de la station refusent de démarrer — BRIGADE_STATION_PORTES n'est pas défini/);
  });
});

// Sur une horloge simulée : la patience de 3 s et le pas de 200 ms ne sont pas attendus (#2464). Le process de la
// station, lui, est joué sous ses portes par station/main.test.ts.
test("sans sa porte, la station le dit une fois, passé trois secondes, et rend son port dès que le fichier le porte", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const fichier = join(repertoireTemporaire(t), "portes.json");
  const dits: string[] = [];
  let port: number | undefined;
  void attendrePorteDeLaStation(fichier, { dire: (ligne) => void dits.push(ligne) }).then((lu) => (port = lu));
  const avancer = async (ms: number) => {
    for (let fait = 0; fait < ms; fait += 200) {
      t.mock.timers.tick(200);
      await new Promise((suite) => setImmediate(suite));
    }
  };
  await avancer(2800);
  assert.deepEqual(dits, []);
  await avancer(200);
  assert.deepEqual(dits, [`brigade : la station attend sa porte — brigade-station-porte.service n'a pas encore écrit son port dans ${fichier} (journalctl -u brigade-station-porte.service)`]);
  await avancer(2000);
  assert.equal(dits.length, 1);
  assert.equal(port, undefined);

  ecrirePortes(fichier, { station: 4242, projets: {} });
  await avancer(200);
  assert.equal(port, 4242);
});
