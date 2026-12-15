// Le seul endroit où le runtime lance un process : git, gh, ssh et tout autre
// outil qu'une station démarre ne doivent jamais interroger le terminal qui a
// lancé l'app. Un accès refusé est un échec immédiat, avec la raison de l'outil
// sur sa sortie d'erreur — pas une invite « Username for … » qui bloque la
// station, et à laquelle taper un secret serait dangereux.
//
// Ces quatre fonctions ont la signature de celles de `node:child_process` et
// ajoutent l'environnement de `envSansInvite` à chaque lancement. Aucun autre
// module de `runtime/src` n'importe `node:child_process` (voir
// `test/sans-invite.test.ts`). C'est aussi là que se fait le lancement sous
// Windows (`lancementSousWindows`) : sans fenêtre, et ce que Windows ne sait pas
// lancer seul — script à shebang, `bash`, `.cmd` — part par ce qui le lance.
import { closeSync, openSync, readSync, statSync } from "node:fs";
import { dirname, join, win32 } from "node:path";
import { promisify } from "node:util";
import { type ChildProcess, execFile as lancerEtAttendre, execFileSync as lancerEtAttendreSync, spawn as lancer, spawnSync as lancerSync } from "node:child_process";

// Ce que l'outil ne doit pas demander. Une valeur déjà posée par l'appelant (un
// askpass qui donne un jeton, un ssh réglé) reste la sienne : seule l'absence de
// réglage devient un refus.
export const envSansInvite = (base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv => ({
  ...base,
  GIT_TERMINAL_PROMPT: "0",
  GIT_ASKPASS: base.GIT_ASKPASS ?? "false",
  SSH_ASKPASS: base.SSH_ASKPASS ?? "false",
  SSH_ASKPASS_REQUIRE: base.SSH_ASKPASS_REQUIRE ?? "never",
  GIT_SSH_COMMAND: base.GIT_SSH_COMMAND ?? "ssh -o BatchMode=yes",
  GCM_INTERACTIVE: "never",
  GH_PROMPT_DISABLED: "1",
});

const estOptions = (valeur: unknown): valeur is { env?: NodeJS.ProcessEnv } => typeof valeur === "object" && valeur !== null && !Array.isArray(valeur);

// Les arguments d'un lancement : (programme, [args], [options], [rappel]). On remplace l'environnement des options, ou on les ajoute.
const avecEnvSansInvite = (args: unknown[]): unknown[] => {
  const rang = args.findIndex((argument, i) => i > 0 && estOptions(argument));
  if (rang >= 0) return args.map((argument, i) => (i === rang ? { ...(argument as object), env: envSansInvite((argument as { env?: NodeJS.ProcessEnv }).env) } : argument));
  const options = { env: envSansInvite() };
  const rappel = args.findIndex((argument) => typeof argument === "function");
  if (rappel >= 0) return [...args.slice(0, rappel), options, ...args.slice(rappel)];
  return args.length === 1 ? [args[0], [], options] : [...args, options];
};

// --- Sous Windows -------------------------------------------------------------
//
// Windows ne lance que ses exécutables (`.exe`, `.com`). Le reste passe par ce
// qui sait le lancer :
//
// - un script à shebang (un `BRIGADE_CLAUDE_BIN`, la doublure d'un test) par son
//   interprète : `node` est le node du runtime, `bash` et `sh` ceux de Git pour
//   Windows, tout autre son nom, cherché dans le PATH ;
// - `bash` et `sh` eux-mêmes par ceux de Git, le seul shell POSIX qu'une machine
//   qui a `git` est sûre d'avoir — pas le `bash.exe` de WSL que `System32` met
//   souvent devant ;
// - un `.cmd` ou un `.bat` par `cmd.exe`, sa ligne écrite pour lui (`ligneDeCmd`).
//   Un argument sur plusieurs lignes n'y passe pas (`cmd.exe` coupe sa ligne au
//   premier saut) : le lancement est refusé en le disant, plutôt que de partir
//   amputé. La consigne d'un cook en est un : `claude` se nomme alors par son
//   exécutable (`claude.exe`), pas par un lanceur `.cmd`.
//
// Tout se décide ici, en TypeScript, et se prouve sous Linux comme sous Windows.

export type Shells = { bash: string; sh: string };

// `node` : celui du runtime, qui joue un script `#!/usr/bin/env node`. `cmd` : `ComSpec`, ou `cmd.exe`. `shells` : le bash et
// le sh de Git, cherchés au premier besoin. `premiereLigne` : celle du fichier à ce chemin, ou null s'il n'y en a pas.
export type OutilsWindows = { node: string; cmd: string; shells: () => Shells; premiereLigne: (chemin: string) => string | null };

// Ce que Windows lance : la commande, ses arguments, et s'ils partent tels quels
// (`windowsVerbatimArguments`, déjà écrits pour `cmd.exe`).
export type LancementWindows = { commande: string; args: string[]; tels: boolean };

const BASH = new Set(["bash", "/bin/bash", "/usr/bin/bash"]);
const SH = new Set(["sh", "/bin/sh", "/usr/bin/sh"]);

// Les caractères que `cmd.exe` lit comme les siens : chacun y est précédé de `^`.
const echapperPourCmd = (texte: string) => texte.replace(/([()\][%!^"`<>&|;, *?])/g, "^$1");

// Un argument tel que le programme le relira de sa ligne de commande (règles de
// la bibliothèque C de Windows) : entre guillemets, un guillemet précédé d'une
// contre-oblique, et les contre-obliques qui précèdent un guillemet — ou la fin —
// doublées. Les autres restent ce qu'elles sont : un chemin de Windows passe tel quel.
export function citerArgument(argument: string): string {
  let cite = "";
  let obliques = 0;
  for (const caractere of argument) {
    if (caractere === "\\") { obliques += 1; continue; }
    cite += caractere === '"' ? `${"\\".repeat(2 * obliques + 1)}"` : `${"\\".repeat(obliques)}${caractere}`;
    obliques = 0;
  }
  return `"${cite}${"\\".repeat(2 * obliques)}"`;
}

// La ligne que `cmd.exe /d /s /c` lit pour lancer un fichier de commandes. Tout
// y est échappé, guillemets compris : `cmd.exe` n'y voit aucune zone entre
// guillemets, donc rien qu'il interprète (`&`, `|`, `%PATH%`). Les arguments le
// sont deux fois : le fichier de commandes les relit en les passant (`%*`).
export function ligneDeCmd(fichier: string, args: readonly string[]): string {
  if ([fichier, ...args].some((texte) => /[\r\n]/.test(texte))) {
    throw new Error(`cannot launch ${fichier} on Windows: a command file (.cmd, .bat) receives no argument that spans several lines — cmd.exe cuts its line at the first line break; name the executable itself (claude.exe, for \`claude\`) instead of a .cmd launcher`);
  }
  return [echapperPourCmd(fichier), ...args.map((argument) => echapperPourCmd(echapperPourCmd(citerArgument(argument))))].join(" ");
}

// Un argument tel que le bash et le sh de Git le relisent de leur ligne de
// commande. Ils ne la lisent pas comme la bibliothèque C : msys2-runtime y coupe
// aussi aux sauts de ligne, y lit `'` comme une citation et `@fichier` comme le
// contenu du fichier, et développe en motif un argument qui porte `*`, `?`, `[`,
// `{` ou `(`, ou commence par `~`. Un `[]` sans `]` plus loin (`labels[]=fire`)
// y fait lire le motif au-delà de sa fin : le bash meurt avant le script, sans
// un mot. Node ne cite qu'un argument qui porte une espace, une tabulation ou un
// guillemet, et rien n'est développé entre guillemets. Un autre argument qui ne
// se relirait pas tel quel part entre apostrophes, ses contre-obliques doublées.
// Un argument qui porte une apostrophe part tel quel (Node l'échapperait).
export function argumentPourLeBashDeGit(argument: string): string {
  if (argument === "" || /[ \t"']/.test(argument)) return argument;
  if (!/[\r\n*?[{}()]/.test(argument) && !/^[~@]/.test(argument)) return argument;
  return `'${argument.replaceAll("\\", "\\\\")}'`;
}

// L'interprète que nomme une ligne de shebang, et ce qu'il reçoit avant le script :
// `#!/usr/bin/env -S node --no-warnings` est `node`, avec `--no-warnings`. Null : pas un shebang.
export function interpreteDuShebang(ligne: string): { nom: string; args: string[] } | null {
  if (!ligne.startsWith("#!")) return null;
  const [programme = "", ...suite] = ligne.slice(2).trim().split(/\s+/);
  let mots = [programme, ...suite];
  // `env` cherche le programme qu'il nomme, passé ses options (`-S`) et les variables qu'il pose.
  if (win32.basename(programme) === "env") {
    mots = suite;
    while (mots[0] !== undefined && (mots[0].startsWith("-") || mots[0].includes("="))) mots = mots.slice(1);
  }
  const [interprete = "", ...args] = mots;
  return interprete === "" ? null : { nom: win32.basename(interprete).replace(/\.exe$/i, ""), args };
}

// Ce que Windows lance pour `commande args` (un exécutable, ou un nom nu que le PATH résoudra, reste tel quel).
export function lancementSousWindows(commande: string, args: readonly string[], outils: OutilsWindows): LancementWindows {
  const tel = { commande, args: [...args], tels: false };
  const pourGit = (liste: readonly string[]) => liste.map(argumentPourLeBashDeGit);
  if (BASH.has(commande) || SH.has(commande)) return { ...tel, commande: BASH.has(commande) ? outils.shells().bash : outils.shells().sh, args: pourGit(args) };
  const extension = win32.extname(commande).toLowerCase();
  if (extension === ".cmd" || extension === ".bat") return { commande: outils.cmd, args: ["/d", "/s", "/c", `"${ligneDeCmd(commande, args)}"`], tels: true };
  if (extension === ".exe" || extension === ".com" || !/[\\/]/.test(commande)) return tel;
  const ligne = outils.premiereLigne(commande);
  const interprete = ligne === null ? null : interpreteDuShebang(ligne);
  if (interprete === null) return tel;
  // Le bash de Git lit un chemin de Windows écrit avec des barres obliques.
  const script = commande.replaceAll("\\", "/");
  if (interprete.nom === "node") return { ...tel, commande: outils.node, args: [...interprete.args, commande, ...args] };
  if (interprete.nom === "bash" || interprete.nom === "sh") return { ...tel, commande: outils.shells()[interprete.nom], args: pourGit([...interprete.args, script, ...args]) };
  return { ...tel, commande: interprete.nom, args: [...interprete.args, commande, ...args] };
}

// Le bash et le sh de Git pour Windows, à côté du `git` de la machine (`git
// --exec-path` est `<Git>/mingw64/libexec/git-core`). Sans Git, les noms nus.
export function shellsDeGit(execPath: string | null, existe: (chemin: string) => boolean = estUnFichier): Shells {
  if (execPath === null || execPath === "") return { bash: "bash", sh: "sh" };
  const racine = dirname(dirname(dirname(execPath)));
  const trouver = (nom: string) => [join(racine, "bin", nom), join(racine, "usr", "bin", nom)].find(existe);
  const bash = trouver("bash.exe") ?? "bash";
  return { bash, sh: trouver("sh.exe") ?? bash };
}

const estUnFichier = (chemin: string) => {
  try {
    return statSync(chemin).isFile();
  } catch {
    return false;
  }
};

// La première ligne d'un fichier ordinaire, lue sur ses premiers octets.
export function premiereLigne(chemin: string): string | null {
  if (!estUnFichier(chemin)) return null;
  let descripteur: number | undefined;
  try {
    descripteur = openSync(chemin, "r");
    const tampon = Buffer.alloc(256);
    return tampon.subarray(0, readSync(descripteur, tampon, 0, tampon.length, 0)).toString("utf8").split(/\r?\n/)[0] ?? "";
  } catch {
    return null;
  } finally {
    if (descripteur !== undefined) closeSync(descripteur);
  }
}

let shells: Shells | null = null;
const OUTILS: OutilsWindows = {
  node: process.execPath,
  cmd: process.env.ComSpec || "cmd.exe",
  shells: () => {
    if (shells === null) {
      // Borné comme tout git du runtime : deux minutes.
      const lu = lancerSync("git", ["--exec-path"], { encoding: "utf8", windowsHide: true, env: envSansInvite(), timeout: 120_000 });
      shells = shellsDeGit(lu.status === 0 ? lu.stdout.trim() : null);
    }
    return shells;
  },
  premiereLigne,
};

// Les arguments d'un lancement, prêts pour la plateforme : sous Windows, ce que
// Windows sait lancer, sans fenêtre (les options sont là : `avecEnvSansInvite`).
const pourLaPlateforme = (args: unknown[]): unknown[] => {
  if (process.platform !== "win32") return args;
  const [commande, ...suite] = args;
  const lance = lancementSousWindows(String(commande), Array.isArray(suite[0]) ? (suite.shift() as unknown[]).map(String) : [], OUTILS);
  const rang = suite.findIndex(estOptions);
  if (rang >= 0) suite[rang] = { windowsHide: true, ...(suite[rang] as object), ...(lance.tels ? { windowsVerbatimArguments: true } : {}) };
  return [lance.commande, lance.args, ...suite];
};

const preparer = (args: unknown[]): unknown[] => pourLaPlateforme(avecEnvSansInvite(args));

const preparee = <T>(fonction: T): T => ((...args: unknown[]) => (fonction as (...a: unknown[]) => unknown)(...preparer(args))) as T;

export const execFile = preparee(lancerEtAttendre);
// `promisify(execFile)` rend `{ stdout, stderr }` grâce à ce symbole : sans lui, il rendrait la seule sortie.
Object.defineProperty(execFile, promisify.custom, { value: preparee(promisify(lancerEtAttendre)) });
export const execFileSync = preparee(lancerEtAttendreSync);
export const spawn = preparee(lancer);
export const spawnSync = preparee(lancerSync);
export type { ChildProcess };
