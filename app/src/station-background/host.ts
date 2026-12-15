// L'hôte de la station de fond : le process qui tient la station de cet ordinateur sans l'app, joué par `node` à l'ouverture
// de session (registration.ts) ou par l'app qui n'en trouve aucun (background.ts) :
//   node host.ts <répertoire de la station> <point d'entrée de la station livrée avec l'app>
// Il relance la station cinq secondes après sa mort et la remplace par une release téléchargée ; seul un arrêt demandé à lui
// (SIGTERM, SIGINT, « Quit the station ») l'arrête, pas l'app qui quitte ou se met à jour.
// - Un seul par ordinateur : il prend la marque `app.pid`, la rafraîchit deux fois par seconde et la rend à sa sortie ;
//   tenue par un autre process vivant, il le dit et s'en va (code 0).
// - Une station refusée au démarrage (code 2) est écrite dans `fond.json` et retentée d'elle-même (workstation/station.ts).
import { utimesSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { takeTheStation, renderTheStation, HELD_BY } from "../workstation/station.ts";
import { environmentOfTheStation, holdProcessOfStation, versionOfRuntime, type ProcessOfStation } from "../station-process/supervisor.ts";
import { askPairing, writeStateOfBackground, type StateOfBackground } from "./background.ts";
import { plist, writeThePidForTheIcon } from "./registration.ts";
import { readTheTokenForTheHost } from "./gitlab-token.ts";
import { handOverToLaunchd, launchdOf, runLaunchctl } from "./launchd.ts";
import { identityOf, runningBinary } from "../../../runtime/src/shared/restart-check.ts";
const [, , root, embedded] = process.argv;
if (root === undefined || root === "" || embedded === undefined || embedded === "") {
  console.error("brigade: the background station is not started — it expects its directory and the station's entry point");
  process.exit(2);
}

// The GitLab token the app kept for this host after a GitLab sign-in (gitlab-token.ts): launchd's plist holds no secret, so it comes from here.
const gitlabToken = process.env.GITLAB_TOKEN ? null : readTheTokenForTheHost(root);
if (gitlabToken !== null) process.env.GITLAB_TOKEN = gitlabToken;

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
  }
};
setInterval(keepTheBrand, 500);
writeThePidForTheIcon({ plateforme: process.platform, localAppData: process.env.LOCALAPPDATA, pid: process.pid, dire: tell });

const runtime = dirname(dirname(dirname(embedded)));
const versions = join(root, "station-update", "releases");
let last = "";
let written = "";
let station: ProcessOfStation | undefined;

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

// Le `node` ou le runtime de l'app retiré ou renommé par une mise à jour : chaque lancement échouerait en ENOENT. Tenu par launchd, l'hôte part en échec et launchd le relance depuis le plist réécrit ;
// sinon il passe la station à un hôte que launchd tient, et ne part qu'une fois celui-ci lancé, ou reste et dit pourquoi. Jugés sur le fichier et le dossier, pas leur chemin : la mise à jour remet une autre app à la même place.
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
    // Linux, Windows : aucun gestionnaire ne relance l'hôte, et il n'a rien à qui passer la main. Il s'en va sans l'attendre :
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
  appairer: async (code) => askPairing(root, code),
  reessaiMs: 10_000,
  // Le délai entre deux essais d'une station morte ou refusée : cinq secondes, sauf pour les tests qui ne l'attendent pas.
  ...(Number(process.env.BRIGADE_HOTE_RELANCE_MS) > 0 ? { relanceMs: Number(process.env.BRIGADE_HOTE_RELANCE_MS) } : {}),
  avantLancement: async () => {
    await leaveWhenGone();
  },
  // La cuisine demande à repartir de l'app installée : l'hôte relit où elle est — retirée, il s'en va.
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
      try {
        writeStateOfBackground(root, { pid: process.pid, etat: "arretee", redemarrage: null, motif: null });
      } catch {
      }
      process.exit(0);
    });
  });
}
