import { closeSync, openSync, readSync, statSync } from "node:fs";
import { dirname, join, win32 } from "node:path";
import { promisify } from "node:util";
import { type ChildProcess, execFile as lancerEtAttendre, execFileSync as lancerEtAttendreSync, spawn as lancer, spawnSync as lancerSync } from "node:child_process";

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

const avecEnvSansInvite = (args: unknown[]): unknown[] => {
  const rang = args.findIndex((argument, i) => i > 0 && estOptions(argument));
  if (rang >= 0) return args.map((argument, i) => (i === rang ? { ...(argument as object), env: envSansInvite((argument as { env?: NodeJS.ProcessEnv }).env) } : argument));
  const options = { env: envSansInvite() };
  const rappel = args.findIndex((argument) => typeof argument === "function");
  if (rappel >= 0) return [...args.slice(0, rappel), options, ...args.slice(rappel)];
  return args.length === 1 ? [args[0], [], options] : [...args, options];
};

export type Shells = { bash: string; sh: string };

export type OutilsWindows = { node: string; cmd: string; shells: () => Shells; premiereLigne: (chemin: string) => string | null };

export type LancementWindows = { commande: string; args: string[]; tels: boolean };

const BASH = new Set(["bash", "/bin/bash", "/usr/bin/bash"]);
const SH = new Set(["sh", "/bin/sh", "/usr/bin/sh"]);

const echapperPourCmd = (texte: string) => texte.replace(/([()\][%!^"`<>&|;, *?])/g, "^$1");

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

export function ligneDeCmd(fichier: string, args: readonly string[]): string {
  if ([fichier, ...args].some((texte) => /[\r\n]/.test(texte))) {
    throw new Error(`cannot launch ${fichier} on Windows: a command file (.cmd, .bat) receives no argument that spans several lines — cmd.exe cuts its line at the first line break; name the executable itself (claude.exe, for \`claude\`) instead of a .cmd launcher`);
  }
  return [echapperPourCmd(fichier), ...args.map((argument) => echapperPourCmd(echapperPourCmd(citerArgument(argument))))].join(" ");
}

export function argumentPourLeBashDeGit(argument: string): string {
  if (argument === "" || /[ \t"']/.test(argument)) return argument;
  if (!/[\r\n*?[{}()]/.test(argument) && !/^[~@]/.test(argument)) return argument;
  return `'${argument.replaceAll("\\", "\\\\")}'`;
}

export function interpreteDuShebang(ligne: string): { nom: string; args: string[] } | null {
  if (!ligne.startsWith("#!")) return null;
  const [programme = "", ...suite] = ligne.slice(2).trim().split(/\s+/);
  let mots = [programme, ...suite];
  if (win32.basename(programme) === "env") {
    mots = suite;
    while (mots[0] !== undefined && (mots[0].startsWith("-") || mots[0].includes("="))) mots = mots.slice(1);
  }
  const [interprete = "", ...args] = mots;
  return interprete === "" ? null : { nom: win32.basename(interprete).replace(/\.exe$/i, ""), args };
}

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
  const script = commande.replaceAll("\\", "/");
  if (interprete.nom === "node") return { ...tel, commande: outils.node, args: [...interprete.args, commande, ...args] };
  if (interprete.nom === "bash" || interprete.nom === "sh") return { ...tel, commande: outils.shells()[interprete.nom], args: pourGit([...interprete.args, script, ...args]) };
  return { ...tel, commande: interprete.nom, args: [...interprete.args, commande, ...args] };
}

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
      const lu = lancerSync("git", ["--exec-path"], { encoding: "utf8", windowsHide: true, env: envSansInvite(), timeout: 120_000 });
      shells = shellsDeGit(lu.status === 0 ? lu.stdout.trim() : null);
    }
    return shells;
  },
  premiereLigne,
};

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
Object.defineProperty(execFile, promisify.custom, { value: preparee(promisify(lancerEtAttendre)) });
export const execFileSync = preparee(lancerEtAttendreSync);
export const spawn = preparee(lancer);
export const spawnSync = preparee(lancerSync);
export type { ChildProcess };
