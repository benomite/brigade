// L'hôte de la station de fond (#3630) : le process qui tient la station de cet ordinateur sans l'app. Joué par `node`
// — lancé à l'ouverture de session (registration.ts), ou par l'app qui n'en trouve aucun (background.ts) — :
//
//   node host.ts <répertoire de la station> <point d'entrée de la station livrée avec l'app>
//
// Il tient la station comme l'app la tenait (station-process/supervisor.ts, workstation/station.ts) : relancée cinq secondes
// après sa mort, remplacée seule par une release que sa mise à jour a téléchargée, et les projets qu'une version d'avant avait
// mis de côté remis (station-projects-put-back.ts). L'app qui quitte, redémarre ou se met à jour ne le touche pas : seul un arrêt
// demandé à lui (SIGTERM, SIGINT — « Quit the station » de l'icône de fond, tray-background/system.ts) arrête la station.
//
// - **Un seul par ordinateur.** Il prend la marque `app.pid` de la station ; tenue par un autre process vivant, il le
//   dit et s'en va (code 0 : launchd ne le relance pas). Il la tient toute sa vie — réécrite si elle manque, sa date
//   rafraîchie deux fois par seconde (workstation/station.ts ne croit pas une marque d'avant le démarrage du système) — et la rend à
//   sa sortie, quelle qu'elle soit : un pid mort que le système redonnerait n'empêche pas la station suivante.
// - **Une station qui refuse de démarrer** (code 2) ne le fait pas partir (#3701) : l'hôte l'écrit dans `fond.json` et la
//   retente d'elle-même (workstation/station.ts), cinq secondes d'abord — une mise à jour à chaud qui trouve encore l'ancienne
//   station sur le répertoire démarre dès qu'elle est partie, sans geste du chef.
import { utimesSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { takeTheStation, renderTheStation, HELD_BY } from "../workstation/station.ts";
import { putBackTheProjects } from "../station-projects-put-back.ts";
import { environmentOfTheStation, holdProcessOfStation, versionOfRuntime, type ProcessOfStation } from "../station-process/supervisor.ts";
import { askPairing, writeStateOfBackground, type StateOfBackground } from "./background.ts";
import { plist, writeThePidForTheIcon } from "./registration.ts";
import { handOverToLaunchd, launchdOf, runLaunchctl } from "./launchd.ts";
import { identityOf, runningBinary } from "../../../runtime/src/restart-check.ts";

const [, , root, embedded] = process.argv;
if (root === undefined || root === "" || embedded === undefined || embedded === "") {
  console.error("brigade: the background station is not started — it expects its directory and the station's entry point");
  process.exit(2);
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const tell = (line: string) => console.log(`${new Date().toISOString()} ${line}`);

let other: number | undefined;
try {
  other = takeTheStation(root, process.pid);
} catch (error) {
  tell(`brigade: the background station is not started — its directory ${root} cannot be written: ${message(error)}`);
  process.exit(2);
}
if (other !== undefined) {
  tell(`brigade: this computer's station already runs (pid ${other}) — no second one is started`);
  process.exit(0);
}
// Toute sortie la rend : « Quit the station », l'arrêt de launchd ou de la session, une station refusée.
process.on("exit", () => renderTheStation(root, process.pid));
// La station relancée sur une autre version la rend en passant : l'hôte, qui vit, la reprend.
let handingOver = false;
const keepTheBrand = () => {
  if (handingOver) return;
  try {
    if (takeTheStation(root, process.pid) === undefined) {
      const now = new Date();
      utimesSync(join(root, HELD_BY), now, now);
    }
  } catch {
    // Reprise à la seconde suivante.
  }
};
setInterval(keepTheBrand, 500);
writeThePidForTheIcon({ plateforme: process.platform, localAppData: process.env.LOCALAPPDATA, pid: process.pid, dire: tell });

const runtime = dirname(dirname(dirname(embedded)));
const versions = join(root, "station-update", "releases");
let last = "";
let written = "";
let station: ProcessOfStation | undefined;
let finished = false;

const note = () => {
  if (station === undefined || handingOver) return;
  const state: StateOfBackground = { pid: process.pid, etat: station.etat(), redemarrage: station.redemarrage(), motif: station.etat() === "refusee" ? last : null, version: versionOfRuntime(embedded) };
  const text = JSON.stringify(state);
  if (text !== written) {
    try {
      writeStateOfBackground(root, state);
      written = text;
    } catch (error) {
      tell(`brigade: the background station could not write its state (${root}) — ${message(error)}`);
    }
  }
};

// Le `node` de l'app qu'une mise à jour a retiré ou renommé (#4400), ou son runtime (#4882) : chaque lancement échouerait en ENOENT,
// sans dossier où travailler. Tenu par launchd, l'hôte s'en va avec un code d'échec : launchd le relance depuis le plist que
// l'app a réécrit. Que launchd ne tient pas (#4972), personne ne le relancerait : il passe la station à un hôte que launchd
// tient, et ne part qu'une fois celui-ci en train de tourner ; sinon il reste, et dit pourquoi.
// Les deux sont jugés sur le fichier et le dossier eux-mêmes, pas sur leur chemin : la mise à jour renomme l'app puis remet une
// autre à la même place, et le chemin existe de nouveau.
const binaryNow = runningBinary();
const runtimeAtStart = (() => { try { return identityOf(runtime); } catch { return null; } })();
const isThere = (check: () => boolean) => {
  try {
    return check();
  } catch {
    return false;
  }
};
let handover: Promise<void> | undefined;
let notBefore = 0;
const leaveWhenGone = async () => {
  const gone = !isThere(() => identityOf(process.execPath) === binaryNow())
    ? process.execPath
    : !isThere(() => runtimeAtStart !== null && identityOf(runtime) === runtimeAtStart) ? runtime : undefined;
  if (gone === undefined) return;
  const what = `its ${gone === process.execPath ? "node binary" : "runtime"} ${gone} no longer exists (the app was updated)`;
  const uid = process.getuid?.() ?? 0;
  const managed = await launchdOf(runLaunchctl, uid, process.pid);
  if (managed === "no-launchd") {
    // Linux, Windows : aucun gestionnaire ne relance l'hôte, et il n'a rien à qui passer la main (#4975). Il s'en va sans l'attendre :
    // l'app ouverte relance la station depuis ses fichiers d'aujourd'hui dans la minute (attached.ts), sinon l'ouverture de session ou de l'app.
    tell(`brigade: the background station stops — ${what}; no service manager restarts it, the app starts it again from its current files`);
    process.exit(0);
  }
  if (managed !== "unmanaged") {
    tell(`brigade: the background station stops — ${what}; launchd restarts it from its current definition`);
    process.exit(1);
  }
  if (Date.now() < notBefore) return;
  handover ??= (async () => {
    tell(`brigade: the background station hands over to launchd — ${what}, and launchd does not manage this host`);
    handingOver = true;
    const why = await handOverToLaunchd({
      run: runLaunchctl, uid, plist: plist({ maison: process.env.HOME ?? homedir() }), pid: process.pid, root,
      stop: async () => { await station?.arreter(); },
      waitMs: Number(process.env.BRIGADE_HOTE_PASSAGE_MS) > 0 ? Number(process.env.BRIGADE_HOTE_PASSAGE_MS) : 30_000,
    });
    if (why === undefined) {
      tell("brigade: the background station now runs under launchd — this host leaves");
      process.exit(0);
    }
    tell(`brigade: the background station could not be handed to launchd (${why}) — this host keeps running`);
    notBefore = Date.now() + 60_000;
    handingOver = false;
    keepTheBrand();
    station = hold();
    note();
  })().finally(() => { handover = undefined; });
  await handover;
};

const hold = () => holdProcessOfStation({
  node: process.execPath,
  embarque: embedded,
  versions,
  dossierDuRuntime: (version) => join(versions, version, "runtime"),
  racine: root,
  env: environmentOfTheStation(process.env),
  pid: process.pid,
  dire: (line) => {
    tell(line);
    if (line.trim() !== "") last = line.trim();
  },
  // L'app ouverte tape le code ; la station relit sa réponse à l'essai suivant.
  appairer: async (code) => askPairing(root, code),
  reessaiMs: 10_000,
  // Le délai entre deux essais d'une station morte ou refusée : cinq secondes, sauf pour les tests qui ne l'attendent pas.
  ...(Number(process.env.BRIGADE_HOTE_RELANCE_MS) > 0 ? { relanceMs: Number(process.env.BRIGADE_HOTE_RELANCE_MS) } : {}),
  avantLancement: async () => {
    await leaveWhenGone();
    await putBackTheProjects({ racine: root, dire: tell });
  },
  // La cuisine demande à repartir de l'app installée (#4882) : l'hôte relit où elle est — retirée, il s'en va.
  installee: () => (void leaveWhenGone(), undefined),
  surChangement: note,
  surIssue: note,
});
station = hold();
note();
// Ce que `fond.json` dit d'un redémarrage en cours change sans que la station s'arrête : relu chaque seconde.
setInterval(note, 1_000);

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    tell(`brigade: the background station stops (${signal}) — its station stops with it`);
    void station?.arreter().finally(() => {
      finished = true;
      try {
        writeStateOfBackground(root, { pid: process.pid, etat: "arretee", redemarrage: null, motif: null });
      } catch {
        // L'état ne s'écrit plus : le pid mort le dit déjà.
      }
      process.exit(0);
    });
  });
}
