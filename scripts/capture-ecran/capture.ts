// Capture un écran de l'app dans un PNG : la vue telle qu'elle est (app/src/vue/), rendue par un
// navigateur sans tête, devant un faux pont et des données figées — ni `claude`, ni box, ni réseau.
//   node scripts/capture-ecran/capture.ts <écran> <fichier.png>
//   node scripts/capture-ecran/capture.ts --liste
//   node scripts/capture-ecran/capture.ts --gallery <dossier>
// Les écrans sont dans ecrans/ (`--liste` les donne). Le même écran, sur un code inchangé, donne le même PNG
// à l'octet près : l'heure, le fuseau, la langue, la taille et les polices sont arrêtés.
import { closeSync, constants, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import { JETONS_FIGES, type Donnees, type Ecran, type Etape } from "./ecrans/commun.ts";
import { sortieDans } from "./sortie.ts";
import { type Evenement, lancer, navigateur, type Pilote } from "./navigateur.ts";

// Les heures que la vue reçoit sont calculées ici aussi, par les modules de l'app : même fuseau.
process.env.TZ = "UTC";

const ICI = import.meta.dirname;
// Toujours l'app de cette copie (la base) : le JavaScript du worktree du cook ne tourne jamais hors cloison.
const APP = resolve(ICI, "../../app");
export const NOTICE = "renders the app/ of the worktree it runs in";
// L'adresse sous laquelle la page voit l'app : un nom qui ne se résout jamais (.invalid). Chaque
// requête qui la vise est servie depuis app/, sur le disque ; toute autre est refusée.
const ORIGINE = "http://app.brigade.invalid";
const PAGE = `${ORIGINE}/src/vue/index.html`;
// Une page de ce dossier (`Ecran.page`) se lit sous cette racine, elle seule : rien d'autre d'ici n'est servi.
const RACINE_DES_PAGES = "/page/";
const DELAI_MS = 120_000;

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

// Les écrans : chaque fichier de ecrans/ qui exporte `ecran`, par son nom de fichier.
export async function ecrans(): Promise<Map<string, Ecran>> {
  const trouves = new Map<string, Ecran>();
  for (const fichier of readdirSync(join(ICI, "ecrans")).filter((nom) => nom.endsWith(".ts")).sort()) {
    const module = (await import(join(ICI, "ecrans", fichier))) as { ecran?: Ecran };
    if (module.ecran !== undefined) trouves.set(fichier.slice(0, -3), module.ecran);
  }
  return trouves;
}

// Ce que la page a demandé et n'a pas eu, et ce qu'elle a levé : une capture qui en a n'est pas écrite.
type Accrocs = { refusees: string[]; absentes: string[]; exceptions: string[] };

// Rend l'écran et rend son PNG — ou lève, en disant ce qui a accroché.
export async function capturer(ecran: Ecran, taille: Taille = {}): Promise<Buffer> {
  return avecNavigateur(ecran, taille, (pilote, mesure) => rendre(ecran, mesure, pilote, taille.densite ?? 1));
}

// Ouvre l'écran dans un navigateur (ses étapes jouées) et laisse `faire` le piloter : la session ne vit que le temps de `faire`.
export async function piloter<T>(ecran: Ecran, taille: Taille, faire: (session: Session) => Promise<T>): Promise<T> {
  return avecNavigateur(ecran, taille, async (pilote, mesure) => {
    const session = await ouvrir(ecran, mesure, pilote, taille.densite ?? 1);
    for (const etape of ecran.etapes) await jouer(session, etape);
    return faire(session);
  });
}

type Taille = { largeur?: number; hauteur?: number; densite?: number };

async function avecNavigateur<T>(ecran: Ecran, { largeur, hauteur }: Taille, travail: (pilote: Pilote, taille: { largeur: number; hauteur: number }) => Promise<T>): Promise<T> {
  const taille = { largeur: largeur ?? ecran.largeur, hauteur: hauteur ?? ecran.hauteur };
  const pilote = lancer(navigateur(), taille);
  let garde: NodeJS.Timeout | undefined;
  // Rien ne reste pendu : un navigateur qui s'arrête, ou une capture trop longue, la fait échouer.
  const delai = new Promise<never>((_, lacher) => (garde = setTimeout(() => lacher(new Error(`la capture a dépassé ${DELAI_MS / 1000} s`)), DELAI_MS)));
  try {
    return await Promise.race([travail(pilote, taille), pilote.arrete, delai]);
  } finally {
    clearTimeout(garde);
    await pilote.fermer();
  }
}

// Une page ouverte sur un écran, au démarrage de la vue : ce qu'il faut pour la jouer, la lire, la photographier.
export type Session = {
  dire(methode: string, params?: Record<string, unknown>): Promise<unknown>;
  evaluer(expression: string): Promise<unknown>;
  // Attend la page posée, puis refuse ce qui a accroché depuis (`apres` dit où).
  poser(apres: string): Promise<void>;
  photographier(): Promise<Buffer>;
};

async function ouvrir(ecran: Ecran, taille: { largeur: number; hauteur: number }, pilote: Pilote, densite: number): Promise<Session> {
  const figees: Donnees = ecran.donnees();
  const donnees: Donnees = { ...figees, reponses: { tokensOfProject: JETONS_FIGES, ...figees.reponses } };
  const pont = readFileSync(join(ICI, "pont.js"), "utf8");
  const accrocs: Accrocs = { refusees: [], absentes: [], exceptions: [] };
  const { targetId } = await pilote.envoyer("Target.createTarget", { url: "about:blank" });
  const { sessionId } = (await pilote.envoyer("Target.attachToTarget", { targetId, flatten: true })) as { sessionId: string };
  const dire = (methode: string, params: Record<string, unknown> = {}) => pilote.envoyer(methode, params, sessionId);
  let charge: () => void = () => undefined;
  const chargee = new Promise<void>((resoudre) => (charge = resoudre));
  pilote.surEvenement((evenement) => {
    if (evenement.session !== sessionId) return;
    if (evenement.methode === "Fetch.requestPaused") void servir(dire, evenement, accrocs, ecran.page);
    else if (evenement.methode === "Page.loadEventFired") charge();
    else if (evenement.methode === "Runtime.exceptionThrown") accrocs.exceptions.push(exception(evenement.params));
  });
  await dire("Runtime.enable");
  await dire("Page.enable");
  await dire("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  await dire("Emulation.setDeviceMetricsOverride", { width: taille.largeur, height: taille.hauteur, deviceScaleFactor: densite, mobile: false });
  await dire("Emulation.setTimezoneOverride", { timezoneId: "UTC" });
  await dire("Emulation.setLocaleOverride", { locale: "en-US" });
  await dire("Emulation.setFocusEmulationEnabled", { enabled: true });
  await dire("Page.addScriptToEvaluateOnNewDocument", { source: `window.__donnees = ${enJs(donnees)};\n${pont}` });
  await dire("Page.navigate", { url: ecran.page === undefined ? PAGE : `${ORIGINE}${RACINE_DES_PAGES}${ecran.page}` });
  await chargee;
  const evaluer = async (expression: string): Promise<unknown> => {
    const { result, exceptionDetails } = (await dire("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })) as { result: { value?: unknown }; exceptionDetails?: Record<string, unknown> };
    if (exceptionDetails !== undefined) throw new Error(`dans la page : ${exception({ exceptionDetails })}`);
    return result.value;
  };
  const poser = async (apres: string) => {
    await evaluer("window.__capture.calme()");
    verifier(accrocs, apres);
  };
  await poser("au démarrage de la vue");
  if (ecran.page === undefined && !((await evaluer("window.__capture.demandes.includes('demarrage')")) as boolean)) throw new Error("la vue n'a pas démarré : elle n'a jamais demandé `demarrage` au pont");
  return {
    dire,
    evaluer,
    poser,
    async photographier() {
      const { data } = (await dire("Page.captureScreenshot", { format: "png" })) as { data: string };
      verifier(accrocs, "à la capture");
      return Buffer.from(data, "base64");
    },
  };
}

// Une étape de l'écran, jouée dans la page ; elle se pose après.
async function jouer({ evaluer, poser }: Session, etape: Etape): Promise<void> {
  if ("glisser" in etape) {
    // Un glisser, comme le navigateur le rejoue : `dragstart` sur ce qui part, `dragover` sur ce qu'il survole — et, lâché,
    // `drop` là, puis `dragend` sur ce qui est parti. Le même transfert les porte tous.
    const geste = `glisser ${etape.glisser} sur ${etape.sur}`;
    const lacher = etape.lacher === true ? `cible.dispatchEvent(evenement("drop")); source.dispatchEvent(evenement("dragend"));` : "";
    const trouves = (await evaluer(
      `(() => { const sources = document.querySelectorAll(${JSON.stringify(etape.glisser)}); const cibles = document.querySelectorAll(${JSON.stringify(etape.sur)});` +
        ` if (sources.length !== 1 || cibles.length !== 1) return [sources.length, cibles.length]; const [source] = sources; const [cible] = cibles;` +
        ` const dataTransfer = new DataTransfer(); const evenement = (type) => new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer });` +
        ` source.dispatchEvent(evenement("dragstart")); cible.dispatchEvent(evenement("dragover")); ${lacher} return [1, 1]; })()`,
    )) as [number, number];
    if (trouves[0] !== 1 || trouves[1] !== 1) throw new Error(`étape « ${geste} » : ${trouves[0]} et ${trouves[1]} élément(s) trouvé(s), il en faut un de chaque`);
    await poser(`après « ${geste} »`);
    return;
  }
  if ("soulever" in etape) {
    // Un appui long au doigt (ticket 1348) : `touchstart` sur ce qui est soulevé, la vue attend la fin de l'appui, puis le doigt
    // mène la carte au centre de `vers` (`touchmove`) — et, `lacher`, le lève là (`touchend`). Les mêmes événements que le navigateur.
    const geste = `soulever ${etape.soulever} vers ${etape.vers}`;
    const lever = etape.lacher === true ? `source.dispatchEvent(contact("touchend", [])); ` : "";
    const trouves = (await evaluer(
      `(async () => { const sources = document.querySelectorAll(${JSON.stringify(etape.soulever)}); const cibles = document.querySelectorAll(${JSON.stringify(etape.vers)});` +
        ` if (sources.length !== 1 || cibles.length !== 1) return [sources.length, cibles.length]; const [source] = sources; const [cible] = cibles;` +
        ` const centre = (element) => { const r = element.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };` +
        ` const toucher = (element) => { const [clientX, clientY] = centre(element); return new Touch({ identifier: 1, target: source, clientX, clientY }); };` +
        ` const contact = (type, doigts) => new TouchEvent(type, { bubbles: true, cancelable: true, touches: doigts, targetTouches: doigts, changedTouches: [toucher(type === "touchstart" ? source : cible)] });` +
        ` source.dispatchEvent(contact("touchstart", [toucher(source)])); await new Promise((fini) => setTimeout(fini, 700));` +
        ` source.dispatchEvent(contact("touchmove", [toucher(cible)])); ${lever}return [1, 1]; })()`,
    )) as [number, number];
    if (trouves[0] !== 1 || trouves[1] !== 1) throw new Error(`étape « ${geste} » : ${trouves[0]} et ${trouves[1]} élément(s) trouvé(s), il en faut un de chaque`);
    await poser(`après « ${geste} »`);
    return;
  }
  if ("defiler" in etape) {
    // Un défilement : l'élément `defiler` est amené à l'écran, comme le doigt qui fait glisser la rangée des colonnes d'un téléphone.
    const trouves = (await evaluer(`(() => { const trouves = document.querySelectorAll(${JSON.stringify(etape.defiler)}); if (trouves.length === 1) trouves[0].scrollIntoView({ block: "start", inline: "center" }); return trouves.length; })()`)) as number;
    if (trouves !== 1) throw new Error(`étape « defiler ${etape.defiler} » : ${trouves} élément(s) trouvé(s), il en faut un`);
    await poser(`après « defiler ${etape.defiler} »`);
    return;
  }
  if ("survoler" in etape) {
    // Un survol de la souris : `mouseenter` sur l'élément, comme le pointeur qui s'y pose — une bulle d'aide s'ouvre.
    const trouves = (await evaluer(`(() => { const trouves = document.querySelectorAll(${JSON.stringify(etape.survoler)}); if (trouves.length === 1) trouves[0].dispatchEvent(new MouseEvent("mouseenter")); return trouves.length; })()`)) as number;
    if (trouves !== 1) throw new Error(`étape « survoler ${etape.survoler} » : ${trouves} élément(s) trouvé(s), il en faut un`);
    await poser(`après « survoler ${etape.survoler} »`);
    return;
  }
  // Un clic, ou un texte tapé dans un champ — sa valeur posée, et l'`input` que la frappe déclencherait ; dans une
  // liste (`select`), une valeur choisie, et le `change` que le choix déclencherait aussi (#1739) ; `valider` : le champ
  // quitté ou validé par Entrée, son `change` aussi — un réglage s'applique là (#2920).
  const [geste, selecteur, faire] =
    "cliquer" in etape
      ? ["cliquer", etape.cliquer, "trouves[0].click();"]
      : [
          "saisir",
          etape.saisir,
          `trouves[0].value = ${JSON.stringify(etape.texte)}; trouves[0].dispatchEvent(new Event("input")); if (${etape.valider === true} || trouves[0] instanceof HTMLSelectElement) trouves[0].dispatchEvent(new Event("change"));`,
        ];
  const trouves = (await evaluer(`(() => { const trouves = document.querySelectorAll(${JSON.stringify(selecteur)}); if (trouves.length === 1) { ${faire} } return trouves.length; })()`)) as number;
  if (trouves !== 1) throw new Error(`étape « ${geste} ${selecteur} » : ${trouves} élément(s) trouvé(s), il en faut un`);
  await poser(`après « ${geste} ${selecteur} »`);
}

async function rendre(ecran: Ecran, taille: { largeur: number; hauteur: number }, pilote: Pilote, densite: number): Promise<Buffer> {
  const session = await ouvrir(ecran, taille, pilote, densite);
  for (const etape of ecran.etapes) await jouer(session, etape);
  return session.photographier();
}

// La galerie : chaque écran (ou ceux de `names`) dans un PNG de `dir`, un à la fois, et un `index.html` qui les montre avec leur
// nom et leur `dit`. Un écran qui accroche ne retient pas les autres : il est dans `failed`, avec sa raison.
export async function gallery(dir: string, names?: readonly string[]): Promise<{ written: string[]; failed: { name: string; reason: string }[] }> {
  const connus = await ecrans();
  const written: string[] = [];
  const failed: { name: string; reason: string }[] = [];
  mkdirSync(dir, { recursive: true });
  for (const name of names ?? [...connus.keys()]) {
    const ecran = connus.get(name);
    try {
      if (ecran === undefined) throw new Error(`écran inconnu : ${name}`);
      writeFileSync(join(dir, `${name}.png`), await capturer(ecran));
      written.push(name);
    } catch (erreur) {
      failed.push({ name, reason: erreur instanceof Error ? erreur.message : String(erreur) });
    }
  }
  const echapper = (texte: string) => texte.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const figures = written.map((name) => `<figure id="${echapper(name)}"><figcaption><h2>${echapper(name)}</h2><p>${echapper(connus.get(name)?.dit ?? "")}</p></figcaption><img src="${encodeURIComponent(name)}.png" alt="${echapper(name)}" loading="lazy"></figure>`);
  const ratees = failed.map(({ name, reason }) => `<li><strong>${echapper(name)}</strong> <pre>${echapper(reason)}</pre></li>`);
  const page = `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>Brigade gallery</title><style>body{color-scheme:dark;font:15px sans-serif;margin:24px}figure{margin:0 0 32px}img{max-width:100%;border:1px solid gray}pre{white-space:pre-wrap}</style></head><body>\n<h1>Brigade gallery</h1>\n<p>This gallery ${NOTICE}.</p>\n${failed.length === 0 ? "" : `<h2>Failed</h2><ul>${ratees.join("")}</ul>\n`}${figures.join("\n")}\n</body></html>\n`;
  writeFileSync(join(dir, "index.html"), page);
  return { written, failed };
}

// Ce qu'une requête de la page reçoit : un fichier de app/, sous l'adresse de l'app — rien
// d'autre. `refusee` : elle visait ailleurs, le réseau ; `absente` : un chemin hors de app/, ou
// un fichier qui n'y est pas.
export function fichierDe(adresse: string, page?: string, app = APP): { fichier: string; fd?: number } | { refusee: string } | { absente: string } {
  const url = new URL(adresse);
  if (url.origin !== ORIGINE) return { refusee: url.href };
  if (page !== undefined && url.pathname === `${RACINE_DES_PAGES}${page}`) return { fichier: join(ICI, page) };
  const chemin = resolve(app, `.${decodeURIComponent(url.pathname)}`);
  if (!chemin.startsWith(app + sep) || statSync(chemin, { throwIfNoEntry: false })?.isFile() !== true) return { absente: chemin };
  // Un lien symbolique du worktree du cook (app/ lui-même compris) ne sert pas un fichier d'ailleurs : le chemin réel reste sous app/,
  // ancré sur le chemin réel du worktree. Il est lu sur le descripteur ouvert, celui dont on a vérifié le chemin : pas de course.
  const racine = join(realpathSync(dirname(app)), basename(app)) + sep;
  let fd: number;
  try {
    fd = openSync(chemin, constants.O_RDONLY);
  } catch {
    return { absente: chemin };
  }
  const reel = realpathSync(existsSync(`/proc/self/fd/${fd}`) ? `/proc/self/fd/${fd}` : chemin);
  if (!reel.startsWith(racine) || !fstatSync(fd).isFile()) {
    closeSync(fd);
    return { absente: chemin };
  }
  return { fichier: reel, fd };
}

async function servir(dire: (methode: string, params?: Record<string, unknown>) => Promise<unknown>, { params }: Evenement, accrocs: Accrocs, page?: string): Promise<void> {
  const requete = params.requestId as string;
  const servi = fichierDe((params.request as { url: string }).url, page);
  if ("refusee" in servi) {
    accrocs.refusees.push(servi.refusee);
    await dire("Fetch.failRequest", { requestId: requete, errorReason: "BlockedByClient" }).catch(() => undefined);
  } else if ("absente" in servi) {
    accrocs.absentes.push(servi.absente);
    await dire("Fetch.fulfillRequest", { requestId: requete, responseCode: 404, body: "" }).catch(() => undefined);
  } else {
    const type = TYPES[extname(servi.fichier)] ?? "application/octet-stream";
    const corps = readFileSync(servi.fd ?? servi.fichier).toString("base64");
    if (servi.fd !== undefined) closeSync(servi.fd);
    await dire("Fetch.fulfillRequest", { requestId: requete, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: type }], body: corps }).catch(() => undefined);
  }
}

// Les données, telles que la page les lit. L'IPC d'Electron garde `undefined` — un argument absent,
// un champ posé sans valeur — là où JSON écrirait `null` ou rien : il passe marqué, et revient tel quel.
const INDEFINI = "__indefini";
function enJs(donnees: Donnees): string {
  const json = JSON.stringify(donnees, (_, valeur: unknown) => (valeur === undefined ? { [INDEFINI]: true } : valeur));
  return `JSON.parse(${JSON.stringify(json)}, (_, valeur) => (valeur !== null && typeof valeur === "object" && valeur.${INDEFINI} === true ? undefined : valeur))`;
}

function exception(params: Record<string, unknown>): string {
  const details = params.exceptionDetails as { text?: string; exception?: { description?: string } } | undefined;
  return details?.exception?.description ?? details?.text ?? "exception sans description";
}

function verifier({ refusees, absentes, exceptions }: Accrocs, quand: string): void {
  const dits = [
    ...refusees.map((url) => `la page a demandé le réseau — refusé : ${url}`),
    ...absentes.map((chemin) => `la page a demandé un fichier absent : ${chemin}${chemin.includes(`${sep}node_modules${sep}`) ? " (npm ci --ignore-scripts --prefix app)" : ""}`),
    ...exceptions.map((texte) => `la vue a levé : ${texte}`),
  ];
  if (dits.length > 0) throw new Error(`${quand} :\n  ${dits.join("\n  ")}`);
}

// La ligne de commande.
const USAGE = "usage : node scripts/capture-ecran/capture.ts <écran> <fichier.png> [--largeur <px>] [--hauteur <px>] [--densite <1|2>]\n        node scripts/capture-ecran/capture.ts --liste\n        node scripts/capture-ecran/capture.ts --gallery <dossier> [écran…]";

async function principal(args: string[]): Promise<number> {
  console.log(`capture-ecran ${NOTICE}`);
  if (args[0] === "--liste") {
    for (const [nom, { dit, largeur, hauteur }] of await ecrans()) console.log(`${nom.padEnd(20)} ${largeur}×${hauteur}  ${dit}`);
    return 0;
  }
  if (args[0] === "--gallery") {
    const dossier = args[1];
    if (dossier === undefined || dossier === "" || dossier.startsWith("--") || args.slice(2).some((nom) => nom.startsWith("--"))) return refuser(USAGE);
    let sous: string;
    try { sous = sortieDans(dossier); } catch (erreur) { return refuser((erreur as Error).message); }
    const { written, failed } = await gallery(sous, args.length > 2 ? args.slice(2) : undefined);
    console.log(`${join(dossier, "index.html")} — ${written.length} écran(s) écrit(s)`);
    for (const { name, reason } of failed) console.error(`${name} : ${reason}`);
    return failed.length === 0 ? 0 : 1;
  }
  const libres: string[] = [];
  const tailles: { largeur?: number; hauteur?: number; densite?: number } = {};
  for (let rang = 0; rang < args.length; rang++) {
    const arg = args[rang] ?? "";
    if (arg === "--largeur" || arg === "--hauteur") {
      const valeur = Number(args[++rang]);
      if (!Number.isSafeInteger(valeur) || valeur < 200 || valeur > 4000) return refuser(`${arg} attend un nombre de pixels entre 200 et 4000`);
      tailles[arg === "--largeur" ? "largeur" : "hauteur"] = valeur;
    } else if (arg === "--densite") {
      const valeur = Number(args[++rang]);
      if (valeur !== 1 && valeur !== 2) return refuser("--densite attend 1 ou 2 (pixels par pixel CSS)");
      tailles.densite = valeur;
    } else libres.push(arg);
  }
  const [nom, sortie] = libres;
  if (libres.length !== 2 || nom === undefined || sortie === undefined) return refuser(USAGE);
  if (!sortie.endsWith(".png")) return refuser(`le fichier de sortie doit finir par .png : ${sortie}`);
  const connus = await ecrans();
  const ecran = connus.get(nom);
  if (ecran === undefined) return refuser(`écran inconnu : ${nom} — les écrans : ${[...connus.keys()].join(", ")}`);
  let fichier: string;
  try { fichier = sortieDans(sortie); } catch (erreur) { return refuser((erreur as Error).message); }
  const png = await capturer(ecran, tailles);
  mkdirSync(dirname(fichier), { recursive: true });
  writeFileSync(fichier, png);
  console.log(`${sortie} — ${nom}, ${png.length} octets`);
  return 0;
}

function refuser(texte: string): number {
  console.error(texte);
  return 2;
}

if (import.meta.main) {
  principal(process.argv.slice(2)).then(
    (code) => (process.exitCode = code),
    (erreur: unknown) => {
      console.error(`capture-ecran : ${erreur instanceof Error ? erreur.message : String(erreur)}`);
      process.exitCode = 1;
    },
  );
}
