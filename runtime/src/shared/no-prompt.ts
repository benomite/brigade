import { closeSync, openSync, readSync, statSync } from "node:fs";
import { dirname, join, win32 } from "node:path";
import { promisify } from "node:util";
import { type ChildProcess, execFile as launchAndWait, execFileSync as launchAndWaitSync, spawn as launch, spawnSync as launchSync } from "node:child_process";

export const noPromptEnv = (base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv => ({
  ...base,
  GIT_TERMINAL_PROMPT: "0",
  GIT_ASKPASS: base.GIT_ASKPASS ?? "false",
  SSH_ASKPASS: base.SSH_ASKPASS ?? "false",
  SSH_ASKPASS_REQUIRE: base.SSH_ASKPASS_REQUIRE ?? "never",
  GIT_SSH_COMMAND: base.GIT_SSH_COMMAND ?? "ssh -o BatchMode=yes",
  GCM_INTERACTIVE: "never",
  GH_PROMPT_DISABLED: "1",
});

const isOptions = (value: unknown): value is { env?: NodeJS.ProcessEnv } => typeof value === "object" && value !== null && !Array.isArray(value);

const withNoPromptEnv = (args: unknown[]): unknown[] => {
  const rank = args.findIndex((argument, i) => i > 0 && isOptions(argument));
  if (rank >= 0) return args.map((argument, i) => (i === rank ? { ...(argument as object), env: noPromptEnv((argument as { env?: NodeJS.ProcessEnv }).env) } : argument));
  const options = { env: noPromptEnv() };
  const reminder = args.findIndex((argument) => typeof argument === "function");
  if (reminder >= 0) return [...args.slice(0, reminder), options, ...args.slice(reminder)];
  return args.length === 1 ? [args[0], [], options] : [...args, options];
};

export type Shells = { bash: string; sh: string };

export type WindowsTools = { node: string; cmd: string; shells: () => Shells; premiereLigne: (path: string) => string | null };

export type WindowsLaunch = { commande: string; args: string[]; tels: boolean };

const BASH = new Set(["bash", "/bin/bash", "/usr/bin/bash"]);
const SH = new Set(["sh", "/bin/sh", "/usr/bin/sh"]);

const escapeForCmd = (text: string) => text.replace(/([()\][%!^"`<>&|;, *?])/g, "^$1");

export function quoteArgument(argument: string): string {
  let cite = "";
  let backslashes = 0;
  for (const character of argument) {
    if (character === "\\") { backslashes += 1; continue; }
    cite += character === '"' ? `${"\\".repeat(2 * backslashes + 1)}"` : `${"\\".repeat(backslashes)}${character}`;
    backslashes = 0;
  }
  return `"${cite}${"\\".repeat(2 * backslashes)}"`;
}

export function cmdLine(file: string, args: readonly string[]): string {
  if ([file, ...args].some((text) => /[\r\n]/.test(text))) {
    throw new Error(`cannot launch ${file} on Windows: a command file (.cmd, .bat) receives no argument that spans several lines — cmd.exe cuts its line at the first line break; name the executable itself (claude.exe, for \`claude\`) instead of a .cmd launcher`);
  }
  return [escapeForCmd(file), ...args.map((argument) => escapeForCmd(escapeForCmd(quoteArgument(argument))))].join(" ");
}

export function gitBashArgument(argument: string): string {
  if (argument === "" || /[ \t"']/.test(argument)) return argument;
  if (!/[\r\n*?[{}()]/.test(argument) && !/^[~@]/.test(argument)) return argument;
  return `'${argument.replaceAll("\\", "\\\\")}'`;
}

export function shebangInterpreter(line: string): { nom: string; args: string[] } | null {
  if (!line.startsWith("#!")) return null;
  const [programme = "", ...suite] = line.slice(2).trim().split(/\s+/);
  let words = [programme, ...suite];
  if (win32.basename(programme) === "env") {
    words = suite;
    while (words[0] !== undefined && (words[0].startsWith("-") || words[0].includes("="))) words = words.slice(1);
  }
  const [interpreter = "", ...args] = words;
  return interpreter === "" ? null : { nom: win32.basename(interpreter).replace(/\.exe$/i, ""), args };
}

export function windowsLaunch(command: string, args: readonly string[], tools: WindowsTools): WindowsLaunch {
  const such = { commande: command, args: [...args], tels: false };
  const forGit = (list: readonly string[]) => list.map(gitBashArgument);
  if (BASH.has(command) || SH.has(command)) return { ...such, commande: BASH.has(command) ? tools.shells().bash : tools.shells().sh, args: forGit(args) };
  const extension = win32.extname(command).toLowerCase();
  if (extension === ".cmd" || extension === ".bat") return { commande: tools.cmd, args: ["/d", "/s", "/c", `"${cmdLine(command, args)}"`], tels: true };
  if (extension === ".exe" || extension === ".com" || !/[\\/]/.test(command)) return such;
  const line = tools.premiereLigne(command);
  const interpreter = line === null ? null : shebangInterpreter(line);
  if (interpreter === null) return such;
  const script = command.replaceAll("\\", "/");
  if (interpreter.nom === "node") return { ...such, commande: tools.node, args: [...interpreter.args, command, ...args] };
  if (interpreter.nom === "bash" || interpreter.nom === "sh") return { ...such, commande: tools.shells()[interpreter.nom], args: forGit([...interpreter.args, script, ...args]) };
  return { ...such, commande: interpreter.nom, args: [...interpreter.args, command, ...args] };
}

export function gitShells(execPath: string | null, exists: (path: string) => boolean = isAFile): Shells {
  if (execPath === null || execPath === "") return { bash: "bash", sh: "sh" };
  const root = dirname(dirname(dirname(execPath)));
  const find = (name: string) => [join(root, "bin", name), join(root, "usr", "bin", name)].find(exists);
  const bash = find("bash.exe") ?? "bash";
  return { bash, sh: find("sh.exe") ?? bash };
}

const isAFile = (path: string) => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

export function firstLine(path: string): string | null {
  if (!isAFile(path)) return null;
  let descriptor: number | undefined;
  try {
    descriptor = openSync(path, "r");
    const buffer = Buffer.alloc(256);
    return buffer.subarray(0, readSync(descriptor, buffer, 0, buffer.length, 0)).toString("utf8").split(/\r?\n/)[0] ?? "";
  } catch {
    return null;
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

let shells: Shells | null = null;
const TOOLS: WindowsTools = {
  node: process.execPath,
  cmd: process.env.ComSpec || "cmd.exe",
  shells: () => {
    if (shells === null) {
      const readOne = launchSync("git", ["--exec-path"], { encoding: "utf8", windowsHide: true, env: noPromptEnv(), timeout: 120_000 });
      shells = gitShells(readOne.status === 0 ? readOne.stdout.trim() : null);
    }
    return shells;
  },
  premiereLigne: firstLine,
};

const forPlatform = (args: unknown[]): unknown[] => {
  if (process.platform !== "win32") return args;
  const [command, ...suite] = args;
  const launches = windowsLaunch(String(command), Array.isArray(suite[0]) ? (suite.shift() as unknown[]).map(String) : [], TOOLS);
  const rank = suite.findIndex(isOptions);
  if (rank >= 0) suite[rank] = { windowsHide: true, ...(suite[rank] as object), ...(launches.tels ? { windowsVerbatimArguments: true } : {}) };
  return [launches.commande, launches.args, ...suite];
};

const prepare = (args: unknown[]): unknown[] => forPlatform(withNoPromptEnv(args));

const prepared = <T>(fonction: T): T => ((...args: unknown[]) => (fonction as (...a: unknown[]) => unknown)(...prepare(args))) as T;

export const execFile = prepared(launchAndWait);
Object.defineProperty(execFile, promisify.custom, { value: prepared(promisify(launchAndWait)) });
export const execFileSync = prepared(launchAndWaitSync);
export const spawn = prepared(launch);
export const spawnSync = prepared(launchSync);
export type { ChildProcess };
