// A declared tool, run by the kitchen. The agent never runs it and never sees its secret: the kitchen reads the secret from the
// station's secrets, runs the command OUTSIDE the agent's sandbox with the network of the tool's own hosts only, masks the secret
// in everything the tool gives back (its output and the files it wrote into the worktree), and returns that.
import { lstatSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, resolve, isAbsolute } from "node:path";
import { spawn } from "../sans-invite.ts";
import { masque } from "../masque.ts";
import { ouvrirPorte } from "../porte.ts";
import { variablesDeRelais } from "../reseau.ts";
import { ruleOf } from "../shared/host-rules.ts";
import { TOOLS_DECLARATION, type Tool } from "../shared/tools-declaration.ts";

export type ToolResult = { ok: boolean; exit: number | null; output: string; error?: string; files: string[] };

const MAX_ARGS = 64, MAX_ARG = 4096, MAX_OUTPUT = 1 << 20, MAX_FILE = 5 << 20, DEFAULT_TIMEOUT_MS = 10 * 60_000;
const refuse = (error: string): ToolResult => ({ ok: false, exit: null, output: "", error, files: [] });

// The secrets of a project (`BRIGADE_SECRETS_FILE`): `NAME=value` lines, `#` for a comment, an `export ` in front and quotes around the value allowed.
export function readSecrets(text: string): Record<string, string> {
  const secrets: Record<string, string> = {};
  for (const raw of text.split("\n")) {
    const [, name, value] = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(raw) ?? [];
    if (name === undefined || value === undefined) continue;
    const bare = value.trim();
    secrets[name] = /^(["']).*\1$/.test(bare) && bare.length >= 2 ? bare.slice(1, -1) : bare;
  }
  return secrets;
}

// What the tool wrote: the files that are new or changed under the worktree (`.git` and `node_modules` too, links included), found by size and mtime.
type Seen = Map<string, string>;
function snapshot(root: string): Seen {
  const seen: Seen = new Map();
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() || entry.isSymbolicLink()) { const stat = lstatSync(path); seen.set(path, `${stat.size}:${stat.mtimeMs}`); }
    }
  };
  try { walk(root); } catch { /* a worktree that is not there has no files */ }
  return seen;
}

// The command is split on blanks and never goes through a shell; its first word is a file of the repository.
function argvOf(tool: Tool, root: string): string[] | string {
  const [program = "", ...fixed] = tool.command.split(/\s+/);
  let real: string;
  try { real = realpathSync(resolve(root, program)); } catch { return `the command of tool “${tool.name}” (${program}) is not a file of the repository`; }
  const inside = relative(realpathSync(root), real);
  if (inside.startsWith("..") || isAbsolute(inside)) return `the command of tool “${tool.name}” leaves the repository`;
  return [real, ...fixed];
}

export type CallOptions = {
  tools: Tool[];
  name: unknown;
  args: unknown;
  // The pristine checkout of the base branch the command comes from, and the worktree of the cook the tool writes into (`BRIGADE_WORKTREE`).
  root: string;
  worktree: string;
  secrets: Record<string, string>;
  timeoutMs?: number;
  // Where the tool's connections go instead of the network (tests).
  joindre?: Parameters<typeof ouvrirPorte>[0]["joindre"];
  onRefused?: (host: string, port: number) => void;
};

export async function callTool(options: CallOptions): Promise<ToolResult> {
  const { tools, name, args, root, worktree } = options;
  const tool = tools.find((one) => one.name === name);
  if (tool === undefined) return refuse(`tool “${String(name).slice(0, 80)}” is not declared in \`${TOOLS_DECLARATION}\` on the base branch${tools.length > 0 ? ` (declared: ${tools.map((one) => one.name).join(", ")})` : " (no tool is declared)"}`);
  if (!Array.isArray(args) || args.length > MAX_ARGS || args.some((arg) => typeof arg !== "string" || arg.length > MAX_ARG || arg.includes("\0"))) return refuse(`the arguments of tool “${tool.name}” must be a list of at most ${MAX_ARGS} texts`);
  const secrets: Record<string, string> = tool.secret === undefined ? {} : { [tool.secret]: options.secrets[tool.secret] ?? "" };
  if (tool.secret !== undefined && secrets[tool.secret] === "") return refuse(`tool “${tool.name}” needs the secret ${tool.secret}, and this project's secrets do not have it: the chef sets it on the station`);
  const argv = argvOf(tool, root);
  if (typeof argv === "string") return refuse(argv);

  const masked = masque(secrets).masquer, before = snapshot(worktree);
  // The tool's own gate: its hosts, and nothing of the project's.
  const rules = tool.hosts.map(ruleOf).filter((rule) => typeof rule !== "string");
  const gate = await ouvrirPorte({ port: 0, projet: tool.name, regles: () => rules, ...(options.onRefused === undefined ? {} : { surRefus: options.onRefused }), ...(options.joindre === undefined ? {} : { joindre: options.joindre }) });
  try {
    const [program = "", ...fixed] = argv;
    const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, LANG: "C.UTF-8", HOME: root, TMPDIR: root, ...variablesDeRelais(gate.port), BRIGADE_WORKTREE: worktree, ...secrets };
    const child = spawn(program, [...fixed, ...(args as string[])], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"], shell: false, detached: true });
    let output = "", truncated = false;
    const take = (chunk: Buffer) => { if (output.length < MAX_OUTPUT) output += chunk.toString(); else truncated = true; };
    child.stdout?.on("data", take);
    child.stderr?.on("data", take);
    const done = await new Promise<{ code: number | null; error?: string }>((resolveDone) => {
      const timer = setTimeout(() => { try { process.kill(-(child.pid ?? 0), "SIGKILL"); } catch { child.kill("SIGKILL"); } resolveDone({ code: null, error: `tool “${tool.name}” took too long and was stopped` }); }, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
      child.on("error", (error) => { clearTimeout(timer); resolveDone({ code: null, error: `tool “${tool.name}” did not start: ${error.message}` }); });
      child.on("close", (code) => { clearTimeout(timer); resolveDone({ code }); });
    });
    const files = maskFiles(worktree, before, masked, Object.values(secrets));
    const text = masked(output) + (truncated ? "\n[output cut]" : "");
    return { ok: done.error === undefined && done.code === 0, exit: done.code, output: text, ...(done.error === undefined ? {} : { error: masked(done.error) }), files };
  } finally {
    await gate.fermer();
  }
}

// The files the tool wrote, masked: a secret it wrote into one never stays in the worktree. A file too large to be read is removed.
function maskFiles(worktree: string, before: Seen, masked: (text: string) => string, values: string[]): string[] {
  const written: string[] = [];
  for (const [path, mark] of snapshot(worktree)) {
    if (before.get(path) === mark) continue;
    written.push(relative(worktree, path)); if (values.length === 0) continue;
    try {
      // A link is not masked through: one that leaves the worktree is removed (what it reaches is not the kitchen's to mask), one inside reaches a file masked on its own.
      if (lstatSync(path).isSymbolicLink()) { if (relative(realpathSync(worktree), realpathSync(path)).startsWith("..")) rmSync(path, { force: true }); continue; }
      const content = readFileSync(path);
      // Too large to be read whole: removed, since nothing says it holds no secret.
      if (content.length > MAX_FILE) rmSync(path, { force: true });
      else if (values.some((value) => content.includes(Buffer.from(value)) || content.includes(Buffer.from(JSON.stringify(value).slice(1, -1))))) writeFileSync(path, masked(content.toString("utf8")));
    } catch { /* a file that vanished has nothing left to hide */ }
  }
  return written.sort();
}
