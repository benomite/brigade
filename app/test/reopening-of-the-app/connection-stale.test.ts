// #3864 — Une réouverture après une veille du Mac : la connexion précédente de l'app à la station est périmée (ses
// fichiers datent d'avant la veille, une réponse d'appairage traîne). L'app se rattache à la station qui tourne et
// montre sa fenêtre, sans qu'on arrête la station.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { jusqua, repertoireTemporaire } from "../../../runtime/test/outils.ts";
import { PRINCIPAL } from "../../src/workstation/role.ts";
import { holdingOfTheStation } from "../../src/workstation/station.ts";
import { launchTheBackground, readStateOfBackground } from "../../src/station-background/background.ts";
import { CACHE_OF_COMPILATION } from "../helpers/cache-of-compilation.ts";

const APP = join(import.meta.dirname, "..", "..");
const UNDER_POSIX: string | false = process.platform === "win32" ? "the fake host is stopped by a signal, which Windows does not send like a POSIX system" : false;

// La station d'essai : un cook qui écrit dans son worktree tant qu'il vit ; un SIGTERM — l'arrêt de la station — laisse sa marque.
const STATION = `import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const dossier = process.env.BRIGADE_STATION_DIR;
const worktree = join(dossier, "worktree");
mkdirSync(worktree, { recursive: true });
const cook = spawn(process.execPath, ["-e", "require('node:fs').writeFileSync(process.argv[1], 'travail non commité'); setInterval(() => {}, 60000)", join(worktree, "travail.txt")], { stdio: "ignore" });
writeFileSync(join(dossier, "cook.pid"), String(cook.pid));
const veille = setInterval(() => {}, 60_000);
process.on("SIGTERM", () => { writeFileSync(join(dossier, "station-arretee"), "x"); clearInterval(veille); cook.kill(); process.exit(0); });
`;

// Electron, doublé : le test ne lance aucun Electron. Chaque chose que l'app fait de lui est dite sur la sortie standard. Le
// verrou d'instance unique est tenu tant que le process dont il porte le pid vit — l'icône de fond, du même paquet. Une
// fenêtre dont le chargement échoue, quand FAKE_CHARGEMENT_ECHOUE est posé.
const FAKE_ELECTRON = `import { EventEmitter } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const dit = (e) => process.stdout.write("@@" + JSON.stringify({ ...e, t: Date.now() }) + "\\n");
const souple = (nom) => new Proxy(function () {}, { get: (_, p) => (p === "then" ? undefined : p === Symbol.toPrimitive ? () => nom : souple(nom + "." + String(p))), apply: () => souple(nom + "()"), construct: () => souple("new " + nom) });
class App extends EventEmitter {
  isPackaged = true;
  getPath() { return process.env.FAKE_USER_DATA; }
  setPath() {}
  getVersion() { return process.env.FAKE_APP_VERSION ?? "1.0.286"; }
  getName() { return "Brigade"; }
  requestSingleInstanceLock() {
    // Le verrou de l'icône de fond : tenu tant que son process vit. Perdu, Electron passe la main à celui qui le tient.
    const verrou = join(process.env.FAKE_LOCK_DIR, "SingletonLock");
    let tenu = false;
    try { process.kill(Number(readFileSync(verrou, "utf8")), 0); tenu = true; } catch {}
    dit({ evenement: "verrou", obtenu: !tenu });
    if (tenu) writeFileSync(join(process.env.FAKE_LOCK_DIR, "second-instance"), "x");
    else writeFileSync(verrou, String(process.pid));
    return !tenu;
  }
  whenReady() { return Promise.resolve(); }
  quit() { dit({ evenement: "quit" }); setTimeout(() => process.exit(0), 10); }
  exit(c) { dit({ evenement: "exit", code: c }); process.exit(c); }
  relaunch() {}
  setAppUserModelId() {}
  focus() {}
  dock = souple("dock");
  commandLine = souple("commandLine");
}
export const app = new App();
const fenetres = [];
export class BrowserWindow extends EventEmitter {
  constructor(options = {}) {
    super();
    this.visible = options.show !== false;
    fenetres.push(this);
    dit({ evenement: "fenetre-creee", visible: this.visible });
    this.webContents = souple("webContents");
  }
  static getAllWindows() { return fenetres.slice(); }
  loadFile() { if (process.env.FAKE_CHARGEMENT_ECHOUE) return Promise.reject(new Error("ERR_FILE_NOT_FOUND (-6) loading vue/index.html")); dit({ evenement: "fenetre-chargee" }); return Promise.resolve(); }
  loadURL() { return Promise.resolve(); }
  show() { this.visible = true; dit({ evenement: "fenetre-montree" }); }
  hide() { this.visible = false; }
  isVisible() { return this.visible; }
  isMinimized() { return false; }
  isDestroyed() { return false; }
  restore() {}
  focus() {}
  setMenu() {}
  setBounds() {}
}
export const clipboard = souple("clipboard");
export const dialog = { showErrorBox: (titre, contenu) => dit({ evenement: "dialogue", titre, contenu }), showMessageBox: (...a) => { const o = a.at(-1) ?? {}; dit({ evenement: "dialogue", titre: o.message, contenu: o.detail }); return Promise.resolve({ response: 0 }); } };
export const ipcMain = souple("ipcMain");
export const Menu = souple("Menu");
export const nativeImage = souple("nativeImage");
export const Notification = souple("Notification");
export const powerMonitor = souple("powerMonitor");
export const protocol = souple("protocol");
export const shell = souple("shell");
export const Tray = souple("Tray");
export default { app };
`;
const HOOK = `import { register } from "node:module";
import { pathToFileURL } from "node:url";
register("data:text/javascript," + encodeURIComponent('export async function resolve(s, c, n) { if (s === "electron") return { url: ' + JSON.stringify(pathToFileURL(process.env.FAKE_ELECTRON).href) + ', shortCircuit: true }; return n(s, c); }'));
Object.defineProperty(process, "resourcesPath", { value: process.env.FAKE_RESOURCES });
`;

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

type Event = { evenement: string; t: number; [key: string]: unknown };

// Un Mac où l'icône de fond (`--tray-fond`, du même paquet que l'app) tourne et tient le verrou d'instance unique, et — sauf
// `station: false` — la station de fond, son hôte réel, son cook, son worktree. L'app installée y est ouverte par `ouvrirLApp`.
async function oneMac(t: TestContext, options: { versionDeLHote?: string; station?: boolean } = {}) {
  const machine = repertoireTemporaire(t);
  const resources = join(machine, "Brigade.app", "Contents", "Resources");
  mkdirSync(join(resources, "runtime", "src", "kitchen"), { recursive: true });
  writeFileSync(join(resources, "runtime", "package.json"), `${JSON.stringify({ name: "brigade-runtime", version: "1.0.0" })}\n`);
  writeFileSync(join(resources, "runtime", PRINCIPAL), STATION);
  symlinkSync(APP, join(resources, "app"));
  mkdirSync(join(machine, "modules", "node-pty"), { recursive: true });
  writeFileSync(join(machine, "modules", "node-pty", "package.json"), `${JSON.stringify({ name: "node-pty", version: "0.0.0" })}\n`);
  for (const folder of ["maison", "donnees", "verrou"]) mkdirSync(join(machine, folder));
  writeFileSync(join(machine, "crochet.mjs"), HOOK);
  writeFileSync(join(machine, "faux-electron.mjs"), FAKE_ELECTRON);
  const root = join(machine, "station");
  const embedded = join(resources, "runtime", PRINCIPAL);

  // L'icône de fond : un process `--tray-fond` qui vit, et tient le verrou.
  const icon = spawn(process.execPath, ["-e", "setInterval(() => {}, 60_000)", "--", "--tray-fond"], { stdio: "ignore" });
  writeFileSync(join(machine, "verrou", "SingletonLock"), String(icon.pid));
  const openOnes: ChildProcess[] = [];
  const station = { hote: 0, cook: 0 };
  t.after(async () => {
    for (const app of openOnes) app.kill("SIGKILL");
    icon.kill("SIGKILL");
    if (station.hote > 0 && alive(station.hote)) process.kill(station.hote, "SIGTERM");
    await jusqua(() => station.hote === 0 || !alive(station.hote), 2_000);
    if (station.cook > 0 && alive(station.cook)) process.kill(station.cook, "SIGKILL");
  });
  if (options.station ?? true) {
    // La station de fond, lancée comme l'app la lance, puis laissée seule : elle survit à toute app.
    launchTheBackground({ node: process.execPath, embarque: embedded, racine: root, env: { ...process.env, ...(options.versionDeLHote === undefined ? {} : { BRIGADE_APP_VERSION: options.versionDeLHote }) } });
    await jusqua(() => holdingOfTheStation(root) !== undefined && existsSync(join(root, "worktree", "travail.txt")) && readStateOfBackground(root) !== null, 5_000);
    station.hote = holdingOfTheStation(root) ?? assert.fail("the station host did not start");
    station.cook = Number(readFileSync(join(root, "cook.pid"), "utf8"));
    assert.ok(alive(icon.pid ?? 0) && alive(station.hote) && alive(station.cook), "the icon process, the host and its cook run before the app opens");
  }

  // L'app, ouverte : son point d'entrée, sous un Electron doublé. Rend ce qu'elle a fait dans les cinq secondes qui comptent.
  // `pidLaisse` : le pid que le fichier `app.pid` de l'app quittée porte encore — celui d'un process vivant, qui n'est plus
  // l'app (le pid a été rendu à un autre).
  async function openTheApp(env: Record<string, string> = {}, pidLeaves?: number) {
    if (pidLeaves !== undefined) writeFileSync(join(machine, "donnees", "app.pid"), String(pidLeaves));
    const events: Event[] = [];
    let output = "";
    let errors = "";
    const app = spawn(process.execPath, ["--import", join(machine, "crochet.mjs"), join(APP, "src", "tray-background", "entry.ts")], {
      cwd: APP,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        ...CACHE_OF_COMPILATION,
        NODE_PATH: join(machine, "modules"),
        HOME: join(machine, "maison"),
        FAKE_ELECTRON: join(machine, "faux-electron.mjs"),
        FAKE_RESOURCES: resources,
        FAKE_USER_DATA: join(machine, "donnees"),
        FAKE_LOCK_DIR: join(machine, "verrou"),
        BRIGADE_STATION_DIR: root,
        BRIGADE_APP_CONFIG: join(machine, "app.json"),
        BRIGADE_NODE_BIN: process.execPath,
        ...env,
      },
    });
    openOnes.push(app);
    let finished = false;
    app.once("close", () => (finished = true));
    app.stdout.on("data", (piece: Buffer) => {
      output += piece.toString();
      const lines = output.split("\n");
      output = lines.pop() ?? "";
      for (const line of lines) if (line.startsWith("@@")) events.push(JSON.parse(line.slice(2)) as Event);
    });
    app.stderr.on("data", (piece: Buffer) => (errors += piece.toString()));
    const shownOne = () => {
      const created = events.find((e) => e.evenement === "fenetre-creee");
      return created !== undefined && (created.visible === true || events.some((e) => e.evenement === "fenetre-montree"));
    };
    // Un fait attendu : la fenêtre montrée, ou l'app partie sans elle.
    await jusqua(() => shownOne() || finished, 10_000);
    const start = events[0]?.t ?? 0;
    const window = events.find((e) => e.evenement === "fenetre-creee" || e.evenement === "fenetre-montree");
    return {
      evenements: events,
      montree: shownOne(),
      // De la première chose que l'app fait d'Electron à sa fenêtre montrée.
      delaiMs: window === undefined ? Infinity : window.t - start,
      parti: finished,
      erreurs: () => errors,
      // L'app quittée ; tuée (`SIGKILL`), elle part sans rien nettoyer de plus que ce qu'elle nettoie d'elle-même.
      quitter: async (signal: NodeJS.Signals = "SIGTERM") => {
        app.kill(signal);
        await jusqua(() => finished, 5_000);
      },
    };
  }

  return { racine: root, hote: station.hote, cook: station.cook, icone: icon.pid ?? 0, ouvrirLApp: openTheApp, verrou: join(machine, "verrou"), machine };
}

// La station et ses cooks, comme avant l'ouverture de l'app : même hôte, même cook, même travail, jamais arrêtés.
function stationIntact(ordi: Awaited<ReturnType<typeof oneMac>>) {
  assert.equal(holdingOfTheStation(ordi.racine), ordi.hote, "the station host is the same process");
  assert.ok(alive(ordi.hote), "the station host still runs");
  assert.equal(existsSync(join(ordi.racine, "station-arretee")), false, "the station was never stopped");
  assert.equal(Number(readFileSync(join(ordi.racine, "cook.pid"), "utf8")), ordi.cook, "no cook was re-created");
  assert.ok(alive(ordi.cook), "the cook still runs");
  assert.equal(readFileSync(join(ordi.racine, "worktree", "travail.txt"), "utf8"), "travail non commité");
  assert.notEqual(readStateOfBackground(ordi.racine)?.etat, "arretee");
}

test("après une veille, l'app rouverte se rattache à la station qui tourne et montre sa fenêtre, sans arrêt de la station", { skip: UNDER_POSIX }, async (t) => {
  const ordi = await oneMac(t);
  // Ce que la veille laisse : l'état de la station et la dernière réponse d'appairage, vieux de trois jours.
  writeFileSync(join(ordi.racine, "fond-appairage.json"), `${JSON.stringify({ code: "AAAA-BBBB", rendu: { refus: "the previous connection expired" } })}\n`);
  const old = new Date(Date.now() - 3 * 24 * 3_600_000);
  for (const file of ["fond.json", "fond-appairage.json"]) utimesSync(join(ordi.racine, file), old, old);
  const app = await ordi.ouvrirLApp();
  assert.equal(app.montree, true, `no visible main window — ${app.erreurs()}`);
  assert.ok(app.delaiMs < 5_000);
  await jusqua(() => app.erreurs().includes("the app attaches to it"), 5_000);
  assert.match(app.erreurs(), new RegExp(`station already runs in the background \\(pid ${ordi.hote}\\) — the app attaches to it`));
  stationIntact(ordi);
});

// #3864 — Rouvrir l'app après l'avoir quittée : la station de fond et l'icône `--tray-fond` tournent déjà, et la fenêtre
// de l'app se montre, sans que le chef arrête la station. Contre le vrai point d'entrée de l'app (tray-background/entry.ts),
// sous un Electron doublé : ni Mac, ni écran.
// brigade:guard — moved unchanged from its own file by the closing pass #3993: it keeps guarding what main already does.
test("l'app ouverte alors que la station de fond et l'icône tournent crée sa fenêtre principale et la montre, en moins de cinq secondes", { skip: UNDER_POSIX }, async (t) => {
  const ordi = await oneMac(t);
  const app = await ordi.ouvrirLApp();
  assert.equal(app.montree, true, `no visible main window — events: ${JSON.stringify(app.evenements.map((e) => e.evenement))} ${app.erreurs()}`);
  assert.ok(app.delaiMs < 5_000, `the window took ${app.delaiMs} ms`);
});

// #3864 — Une réouverture après une mise à jour de l'app : l'hôte de la station qui tourne a été lancé par une version plus
// ancienne. La nouvelle app s'y rattache et montre sa fenêtre ; la station n'est pas arrêtée.
// brigade:guard — moved unchanged from its own file by the closing pass #3993: it keeps guarding what main already does.
test("l'hôte lancé par une version plus ancienne de l'app : l'app mise à jour s'y rattache, montre sa fenêtre, et la station reste", { skip: UNDER_POSIX }, async (t) => {
  const ordi = await oneMac(t, { versionDeLHote: "1.0.240" });
  const app = await ordi.ouvrirLApp({ FAKE_APP_VERSION: "1.0.286" });
  assert.equal(app.montree, true, `no visible main window — ${app.erreurs()}`);
  assert.ok(app.delaiMs < 5_000);
  await jusqua(() => app.erreurs().includes("the app attaches to it"), 5_000);
  assert.match(app.erreurs(), new RegExp(`station already runs in the background \\(pid ${ordi.hote}\\) — the app attaches to it`));
  stationIntact(ordi);
});

// #3864 — Le verrou d'instance unique d'Electron : l'icône de fond `--tray-fond` le tient déjà. L'app qui s'ouvre montre
// sa fenêtre, au lieu de passer la main en silence à l'icône, qui n'en a pas.
// brigade:guard — moved unchanged from its own file by the closing pass #5806: it keeps guarding what main already does.
test("quand l'icône de fond tient le verrou d'instance unique, l'app ouverte montre quand même sa fenêtre principale", { skip: UNDER_POSIX }, async (t) => {
  const ordi = await oneMac(t);
  assert.equal(Number(readFileSync(join(ordi.verrou, "SingletonLock"), "utf8")), ordi.icone, "the icon process holds the lock");
  const app = await ordi.ouvrirLApp();
  assert.equal(app.montree, true, `handed off to the icon process with no window — events: ${JSON.stringify(app.evenements.map((e) => e.evenement))}`);
  assert.ok(app.delaiMs < 5_000);
  // Pas une app qui s'efface : elle reste, avec sa fenêtre.
  assert.equal(app.evenements.some((e) => e.evenement === "exit"), false, "the app left without a window");
  assert.ok(alive(ordi.icone), "the icon process still runs");
});

// #3864 — L'app qui s'ouvre sur une station de fond qui tourne ne l'arrête, ne la redémarre ni ne la remplace, et ses cooks
// gardent leur état : aucun n'est arrêté, relancé ni recréé. (La fenêtre doit s'être montrée : une app partie sans
// fenêtre n'a rien rejoint.)
// brigade:guard — moved unchanged from its own file by the closing pass #5806: it keeps guarding what main already does.
test("l'app qui s'ouvre montre sa fenêtre sans toucher à l'hôte de la station ni à ses cooks", { skip: UNDER_POSIX }, async (t) => {
  const ordi = await oneMac(t);
  const app = await ordi.ouvrirLApp();
  assert.equal(app.montree, true, `no visible main window — ${app.erreurs()}`);
  assert.ok(app.delaiMs < 5_000);
  stationIntact(ordi);
  assert.equal(readStateOfBackground(ordi.racine)?.pid, ordi.hote, "the host did not restart");
  assert.ok(alive(ordi.icone), "the icon process was not replaced either");
});

// #3864 — Rien n'exige du chef qu'il arrête la station pour retrouver la fenêtre : quitter l'app puis la rouvrir — à
// répétition, la station et l'icône tournant tout du long — donne la fenêtre à chaque fois, et la station n'est jamais
// arrêtée, par l'app ni par un geste.
// brigade:guard — moved unchanged from its own file by the closing pass #5806: it keeps guarding what main already does.
test("quitter l'app puis la rouvrir, deux fois de suite : la fenêtre revient à chaque ouverture, la station n'est jamais arrêtée", { skip: UNDER_POSIX }, async (t) => {
  const ordi = await oneMac(t);
  for (const opening of [1, 2, 3]) {
    const app = await ordi.ouvrirLApp();
    assert.equal(app.montree, true, `opening ${opening}: no visible main window — ${app.erreurs()}`);
    assert.ok(app.delaiMs < 5_000);
    stationIntact(ordi);
    await app.quitter();
    // Quitter l'app laisse la station : rien n'a été fait pour elle, et elle tourne.
    stationIntact(ordi);
    assert.ok(alive(ordi.icone));
  }
});

// #4071 — retrouver la fenêtre n'arrête jamais la station, et les cooks continuent.
// brigade:guard — moved from its own file by the closing pass #6131, onto this file's Mac: its icon holds the instance lock.
test("getting the window back leaves the station host and its cook running, untouched", { skip: UNDER_POSIX }, async (t) => {
  const ordi = await oneMac(t);
  // Le pid de l'app quittée est rendu à un process vivant — ici, l'hôte de la station : l'app n'a pas à l'arrêter pour passer.
  const app = await ordi.ouvrirLApp({}, ordi.hote);
  assert.equal(app.montree, true, `no window, with the station running — events: ${JSON.stringify(app.evenements.map((e) => e.evenement))} ${app.erreurs()}`);
  stationIntact(ordi);
  await app.quitter("SIGKILL");
  const still = await ordi.ouvrirLApp({}, ordi.icone);
  assert.equal(still.montree, true, "no window on the second reopen either");
  stationIntact(ordi);
});

// #4071 — l'app quittée puis rouverte montre sa fenêtre, à chaque fois, l'icône de fond du même paquet tournant.
test("the app quit and opened again shows its window every time, while the icon process of the same bundle keeps running", { skip: UNDER_POSIX }, async (t) => {
  const ordi = await oneMac(t, { station: false });
  for (let times = 1; times <= 3; times++) {
    // Le verrou d'instance est tenu (l'icône, du même paquet, tourne) et `app.pid` porte un pid vivant : ce n'est plus l'app.
    const app = await ordi.ouvrirLApp({}, ordi.icone);
    assert.equal(app.montree, true, `reopen n°${times}: no window — events: ${JSON.stringify(app.evenements.map((e) => e.evenement))} ${app.erreurs()}`);
    assert.equal(app.evenements.some((e) => e.evenement === "exit"), false, `reopen n°${times}: the app left without a window`);
    assert.ok(alive(ordi.icone), "the icon process still runs");
    await app.quitter("SIGKILL");
  }
});

// #4071 — une fenêtre qui ne peut pas se montrer est dite en une phrase, avec quoi faire.
test("a window that cannot be shown is said in one sentence with what to do, not as a stack or nothing", { skip: UNDER_POSIX }, async (t) => {
  const ordi = await oneMac(t, { station: false });
  // Le verrou libre : l'app le prend, et va jusqu'à sa fenêtre.
  rmSync(join(ordi.verrou, "SingletonLock"));
  const app = await ordi.ouvrirLApp({ FAKE_CHARGEMENT_ECHOUE: "1" });
  await jusqua(() => app.evenements.some((e) => e.evenement === "dialogue"), 5_000);
  const dialog = app.evenements.find((e) => e.evenement === "dialogue") ?? assert.fail(`nothing said to the chef — ${app.erreurs()}`);
  const text = `${String(dialog.titre ?? "")} ${String(dialog.contenu ?? "")}`.trim();
  const content = String(dialog.contenu ?? "").trim();
  assert.ok(content.length > 0 && !content.includes("\n"), `one line, got: ${JSON.stringify(content)}`);
  assert.doesNotMatch(text, /\bat .*\(|\.ts:\d|\.js:\d|node:|Error:/, "no stack trace or raw error shown to the chef");
  assert.equal(content.split(/[.!?](?:\s|$)/).filter(Boolean).length, 1, `one sentence, got: ${JSON.stringify(content)}`);
  assert.match(content, /\b(try|restart|reopen|open it again|reinstall|download|contact)\b/i, "it says what to do");
});
