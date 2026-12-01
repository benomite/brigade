// Joue la suite de tests du runtime là où `npm test` ne passe pas : son script est écrit pour un
// shell POSIX (`VAR=… node …`), que Windows n'a pas. Tous les fichiers sont joués ; un test propre à
// un système se saute lui-même, avec sa raison (plateforme.ts). Entière, la suite dépasse sous Windows
// l'heure que le job lui donne : le job la joue en parts, une par runner, que `--part <i>/<n>` choisit.
//
// Usage : node test/support/windows.ts [--part <i>/<n>]   (depuis runtime/)
import { spawn, spawnSync } from "node:child_process";
import { globSync, mkdtempSync, readFileSync, rmSync, statfsSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { pathToFileURL } from "node:url";

const RACINE_TESTS = join(import.meta.dirname, "..");

// Le garde d'une part : il tombe avant le plafond du job (`timeout-minutes` de runtime-windows.yml),
// qui coupe sans laisser d'annotation (#2406).
export const GARDE_MS = 12 * 60_000;

// Tous les fichiers de test, chemins relatifs à runtime/ écrits avec `/`, triés : aucun n'est écarté.
export function fichiersDeTest(racine = join(RACINE_TESTS, "..")): string[] {
  return globSync("test/**/*.test.ts", { cwd: racine }).map((f) => f.replaceAll("\\", "/")).sort();
}

// Ce que dure un fichier sous Windows, en minutes, quand il dure bien plus que les autres : lu sur les runs
// de runtime-windows du 1er décembre 2026 (#5169). kitchen.test.ts y prenait 9 à 11 min, presque tout le
// garde de sa part ; circuit.test.ts 3 min, les autres d'ici 0,5 à 1,5 min. Tout autre fichier compte pour
// DUREE_ORDINAIRE.
// Un fichier qui s'allonge beaucoup vient ici, avec sa durée mesurée.
export const DUREES: Record<string, number> = {
  "test/kitchen/kitchen.test.ts": 11,
  "test/design/circuit.test.ts": 3,
  "test/design/captures.test.ts": 1.5,
  "test/epic-sync.test.ts": 0.5,
  "test/worktree-git.test.ts": 0.5,
  "test/kitchen/delivery-unreadable.test.ts": 0.5,
};
export const DUREE_ORDINAIRE = 0.05;
// Plus long que TRANCHE_MAX, un fichier se joue en tranches de ses tests, chacune dans une part à elle :
// seul dans sa part, kitchen.test.ts dépassait déjà le garde. Le garde des tests (test-hang-guard/garde.ts)
// ne déclare, dans chaque tranche, que ses tests.
export const TRANCHE_MAX = 3;
// Ce qu'une part dure au plus, d'après DUREES : loin sous le garde, pour qu'un fichier qui s'allonge laisse
// la part verte (#5169).
export const PART_MAX = 8;

// Ce qu'une part joue : un fichier entier, ou une tranche `<i>/<k>` de ses tests.
export type Morceau = { fichier: string; tranche?: string; minutes: number };

// Les n parts : le morceau le plus long d'abord, chacun dans la part la moins chargée qui n'a pas déjà une
// tranche de son fichier. Les fichiers longs se placent avant tous les autres : un fichier ajouté ne les
// met jamais ensemble, et les parts couvrent chaque test une fois.
export function plan(tous: string[], n: number): Morceau[][] {
  const morceaux = tous.flatMap((fichier): Morceau[] => {
    const minutes = DUREES[fichier] ?? DUREE_ORDINAIRE;
    const k = Math.min(n, Math.ceil(minutes / TRANCHE_MAX));
    return k <= 1 ? [{ fichier, minutes }] : Array.from({ length: k }, (_, j) => ({ fichier, tranche: `${j + 1}/${k}`, minutes: minutes / k }));
  });
  morceaux.sort((a, b) => b.minutes - a.minutes || (a.fichier < b.fichier ? -1 : a.fichier > b.fichier ? 1 : 0));
  const parts = Array.from({ length: n }, () => ({ minutes: 0, morceaux: [] as Morceau[] }));
  for (const morceau of morceaux) {
    const libres = parts.filter((p) => !p.morceaux.some((m) => m.fichier === morceau.fichier));
    const cible = libres.reduce((a, b) => (b.minutes < a.minutes ? b : a));
    cible.morceaux.push(morceau);
    cible.minutes += morceau.minutes;
  }
  return parts.map((p) => p.morceaux.sort((a, b) => (a.fichier < b.fichier ? -1 : a.fichier > b.fichier ? 1 : 0)));
}

// La part `<i>/<n>` du plan.
export function part(tous: string[], demande: string): Morceau[] {
  const lue = /^([1-9]\d*)\/([1-9]\d*)$/.exec(demande);
  const [i, n] = [Number(lue?.[1]), Number(lue?.[2])];
  if (lue === null || i > n) throw new Error(`--part ${demande}: expected <i>/<n>, with 1 <= i <= n`);
  return plan(tous, n)[i - 1]!;
}

// Les tranches d'une part, pour le garde des tests : `BRIGADE_TRANCHES`, absent si elle n'en joue aucune.
export function tranches(morceaux: Morceau[]): string | undefined {
  const coupes = morceaux.filter((m) => m.tranche !== undefined).map((m) => [m.fichier, m.tranche]);
  return coupes.length === 0 ? undefined : JSON.stringify(Object.fromEntries(coupes));
}

// Le préchargement de `npm test` : le garde de runtime/test-hang-guard/, que chaque fichier reçoit
// à la place de `node:test`. Sans lui, un test d'acceptation gelé qui lit GitHub par `gh` ne se
// saute pas là où `gh` n'est pas connecté — le runner Windows — et la part est rouge (#3847).
export const PRECHARGE = ["--import", "./test-hang-guard/charger.ts"];

// La limite d'un test sous Windows, en ms : la même que `--test-timeout` plus bas, que le garde reprend au lieu
// de ses 30 s, faites pour un poste Linux trois à quatre fois plus rapide.
export const PAR_TEST_MS = "300000";

// L'environnement de la suite, comme `npm test` le pose : les outils de git d'abord dans le PATH.
// Sous Windows la variable s'écrit `Path` : on garde sa casse, pour n'en poser qu'une.
export function environnement(env: NodeJS.ProcessEnv, gitCore: string | undefined): NodeJS.ProcessEnv {
  const cle = Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  const pose: NodeJS.ProcessEnv = {
    ...env,
    NODE_COMPILE_CACHE: env.NODE_COMPILE_CACHE ?? join(tmpdir(), "brigade-runtime-compile-cache"),
    BRIGADE_TEST_TIMEOUT_MS: env.BRIGADE_TEST_TIMEOUT_MS ?? PAR_TEST_MS,
  };
  if (gitCore) pose[cle] = `${gitCore}${delimiter}${env[cle] ?? ""}`;
  return pose;
}

// Les process du poste, comptés par image, d'après `tasklist /FO CSV /NH` : `"bash.exe","1234",…`.
export function compterLesImages(csv: string): Map<string, number> {
  const comptes = new Map<string, number>();
  for (const ligne of csv.split(/\r?\n/)) {
    const image = /^"([^"]+)"/.exec(ligne)?.[1]?.toLowerCase();
    if (image) comptes.set(image, (comptes.get(image) ?? 0) + 1);
  }
  return comptes;
}

// Ce qui vit en plus de l'état de départ : les images dont le compte a grandi, la plus nombreuse d'abord.
export function enPlus(avant: Map<string, number>, apres: Map<string, number>): string[] {
  return [...apres]
    .map(([image, n]) => [image, n - (avant.get(image) ?? 0)] as const)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([image, n]) => `${image} ×${n}`);
}

// Ce qui vit en plus, dit au journal : `tasklist` qui ne répond pas ne veut pas dire « rien ». Un runner
// qui ne lance plus de process (#2482 : les neuf derniers fichiers de la part 7/8 de ff0b79c morts sans
// rapport, puis le git de fin du checkout) n'a pas de tasklist non plus, et « none » le cachait.
export type Images = Map<string, number> | { illisible: string };
export function laissesEntre(avant: Images, apres: Images): string {
  if (!(avant instanceof Map)) return `unknown: tasklist failed at the start of the part (${avant.illisible})`;
  if (!(apres instanceof Map)) return `unknown: tasklist failed (${apres.illisible})`;
  return enPlus(avant, apres).join(", ") || "none";
}

// Le disque et le répertoire temporaire, dits à la fin de la part et au garde : un runner qui perd l'un ou
// l'autre fait mourir chaque fichier qui suit, sans qu'aucun test en dise rien.
export function etatDuPoste(disques: Record<string, string>, temporaire = tmpdir()): string {
  const espaces = Object.entries(disques).map(([nom, chemin]) => {
    try {
      const { bavail, bsize } = statfsSync(chemin);
      return `${nom} ${((bavail * bsize) / 1e9).toFixed(1)} GB free`;
    } catch (erreur) {
      return `${nom} unreadable (${(erreur as Error).message})`;
    }
  });
  try {
    rmSync(mkdtempSync(join(temporaire, "brigade-essai-")), { recursive: true, force: true });
    return [...espaces, "temp dir writable"].join(", ");
  } catch (erreur) {
    return [...espaces, `temp dir not writable (${(erreur as Error).message})`].join(", ");
  }
}

function images(): Images {
  if (process.platform !== "win32") return new Map();
  const lu = spawnSync("tasklist", ["/FO", "CSV", "/NH"], { encoding: "utf8", timeout: 60_000 });
  if (lu.error !== undefined) return { illisible: lu.error.message };
  if (lu.status !== 0) return { illisible: `${lu.signal === null ? `exit code ${lu.status}` : `killed by ${lu.signal}`}${lu.stderr?.trim() ? `: ${lu.stderr.trim()}` : ""}` };
  return compterLesImages(lu.stdout ?? "");
}

if (import.meta.main) {
  const tous = fichiersDeTest();
  const demande = process.argv.indexOf("--part");
  const morceaux: Morceau[] = demande === -1 ? tous.map((fichier) => ({ fichier, minutes: DUREES[fichier] ?? DUREE_ORDINAIRE })) : part(tous, process.argv[demande + 1] ?? "");
  const joues = morceaux.map((m) => m.fichier);
  const coupes = morceaux.filter((m) => m.tranche !== undefined).map((m) => `, tests ${m.tranche} of ${m.fichier}`).join("");
  console.log(demande === -1 ? `${tous.length} test files played` : `part ${process.argv[demande + 1]}: ${joues.length} of the ${tous.length} test files played${coupes}`);
  const gitCore = spawnSync("git", ["--exec-path"], { encoding: "utf8" }).stdout?.trim();
  // Un fichier à la fois, pas cinq comme `npm test` : sous Windows chaque doublure en bash passe par
  // le bash de Git, et chaque process coûte cher. À cinq, sur les quatre cœurs du runner, des tests qui
  // passent d'ordinaire (une pass en 18 s, une passe de fermeture en 40 s) y dépassaient leur garde.
  // À trois, le rouge restait : d'un run à l'autre, sur la base comme sur les PR (#1884), d'autres tests
  // de pass.test.ts, fusion.test.ts ou station.test.ts attendaient en vain (« condition jamais remplie »,
  // 120 s), jamais les mêmes, et le même commit repassait vert. La charge, pas un test, était la cause.
  // À deux, la part 1 restait rouge sur la base (#1886, run 40797528694 sur d7e0131 : six tests de
  // station.test.ts et d'enregistrement-station attendent 60 s en vain, le bash de Git écrit « could not
  // find /tmp » dans la sortie d'un setup) alors que le diff de ce commit ne touche aucun de ces fichiers,
  // et que le run de son parent, en trois minutes, était vert : un runner qui cale, pas un test cassé.
  // Un seul fichier à la fois ne laisse plus deux fichiers de process se disputer le runner.
  // Le rapport lisible par le journal, et ses échecs, ses sauts et ses comptes en annotations du check
  // (annotations.ts), écrites une fois la suite finie.
  const rapport = mkdtempSync(join(tmpdir(), "brigade-annotations-"));
  const annotations = join(rapport, "annotations.txt");
  const reporters = ["--test-reporter=spec", "--test-reporter-destination=stdout", `--test-reporter=${pathToFileURL(join(import.meta.dirname, "annotations.ts")).href}`, `--test-reporter-destination=${annotations}`];
  // Le garde : une part sur huit dure d'ordinaire 4 à 7 minutes. Si un runner cale (un test qui bloque la
  // boucle ou gonfle sans fin), le job meurt sans journal ni annotation (« lost communication », #2080) ;
  // coupé par son plafond de 15 min (runtime-windows.yml), il n'en laisse pas davantage : à 25 min, le
  // garde ne tombait jamais, et deux parts de b1d0e1d sont mortes muettes (#2406). À GARDE_MS, avant le
  // plafond, le garde nomme les tests en cours et les process laissés, tue l'arbre des process et sort en
  // échec : le check dit alors où ça cale.
  // Les process laissés : sous Windows, tuer un process ne tue pas ses enfants, et une doublure qui
  // survit à son test charge le runner jusqu'à la fin de la part. Comptés contre l'état de départ, à la
  // fin de la part comme au garde.
  const auDepart = images();
  const laisses = () => laissesEntre(auDepart, images());
  const poste = () => etatDuPoste({ workspace: RACINE_TESTS, temp: tmpdir() });
  const suivi = join(rapport, "en-cours.txt");
  const garde = Number(process.env.BRIGADE_PART_MAX_MS ?? GARDE_MS);
  const enfant = spawn(process.execPath, [...PRECHARGE, "--test", "--test-concurrency=1", "--test-force-exit", "--test-timeout=300000", ...reporters, `--test-reporter=${pathToFileURL(join(import.meta.dirname, "en-cours.ts")).href}`, `--test-reporter-destination=${join(rapport, "ignore.txt")}`, ...joues], {
    cwd: join(RACINE_TESTS, ".."),
    stdio: "inherit",
    env: { ...environnement(process.env, gitCore), BRIGADE_SUIVI_DES_TESTS: suivi, BRIGADE_TRANCHES: tranches(morceaux) },
  });
  let cale = false;
  const minuteur = setTimeout(() => {
    cale = true;
    let coinces = "(none recorded)";
    try {
      coinces = readFileSync(suivi, "utf8") || coinces;
    } catch {}
    console.log(`::error title=${"part stalled".replaceAll(" ", "%20")}::${`the part ran over ${garde / 60_000} min; tests running now:\n${coinces}\nprocesses left: ${laisses()}\nrunner: ${poste()}`.replaceAll("%", "%25").replaceAll("\n", "%0A")}`);
    if (process.platform === "win32" && enfant.pid !== undefined) spawnSync("taskkill", ["/pid", String(enfant.pid), "/T", "/F"]);
    else enfant.kill("SIGKILL");
  }, garde);
  const statut = await new Promise<number | null>((fini) => enfant.on("exit", (code) => fini(code)));
  clearTimeout(minuteur);
  if (process.platform === "win32" && !cale) console.log(`::notice title=${"processes left".replaceAll(" ", "%20")}::${laisses()}`);
  if (!cale) console.log(`::notice title=runner::${poste().replaceAll("%", "%25")}`);
  const r = { status: cale ? 1 : statut };
  try {
    process.stdout.write(readFileSync(annotations, "utf8"));
  } catch {
    console.log("no annotations: the test runner wrote no report");
  }
  rmSync(rapport, { recursive: true, force: true });
  process.exit(r.status ?? 1);
}
