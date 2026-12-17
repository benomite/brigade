// A declared tool, run by the kitchen. The agent never runs it and never sees its secret: the kitchen reads the secret from the
// station's secrets, runs the command OUTSIDE the agent's sandbox with the network of the tool's own hosts only, masks the secret
// in everything the tool gives back (its output and the files it wrote into the worktree), and returns that.
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, isAbsolute, sep } from "node:path";
import { spawn } from "../sans-invite.ts";
import { masque } from "../masque.ts";
import { ouvrirPorte } from "../porte.ts";
import { variablesDeRelais } from "../reseau.ts";
import { ruleOf } from "../shared/host-rules.ts";
import { TOOLS_DECLARATION, type Tool } from "../shared/tools-declaration.ts";

export type ToolResult = { ok: boolean; exit: number | null; output: string; error?: string; files: string[]; skipped?: string[] };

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
  // The pristine checkout of the base branch the command comes from, and the worktree of the cook the tool's files are copied back into.
  root: string;
  worktree: string;
  // Where the kitchen makes the staging directory the tool writes into (`BRIGADE_WORKTREE`): the kitchen's own state, never the cook's reach.
  stateDir: string;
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

  const masked = masque(secrets).masquer;
  // The tool's own gate: its hosts, and nothing of the project's.
  const rules = tool.hosts.map(ruleOf).filter((rule) => typeof rule !== "string");
  const gate = await ouvrirPorte({ port: 0, projet: tool.name, regles: () => rules, ...(options.onRefused === undefined ? {} : { surRefus: options.onRefused }), ...(options.joindre === undefined ? {} : { joindre: options.joindre }) });
  // The tool never sees the cook's worktree: it writes into a directory of the kitchen, copied back masked once it is over.
  mkdirSync(options.stateDir, { recursive: true, mode: 0o700 });
  const staging = mkdtempSync(join(options.stateDir, "brigade-tool-out-"));
  try {
    const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, LANG: "C.UTF-8", HOME: root, TMPDIR: root, ...variablesDeRelais(gate.port), BRIGADE_WORKTREE: staging, ...secrets };
    const child = spawn(argv[0] ?? "", [...argv.slice(1), ...(args as string[])], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"], shell: false, detached: true });
    let output = "", truncated = false;
    const take = (chunk: Buffer) => { if (output.length < MAX_OUTPUT) output += chunk.toString(); else truncated = true; };
    child.stdout?.on("data", take);
    child.stderr?.on("data", take);
    const done = await new Promise<{ code: number | null; error?: string }>((resolveDone) => {
      const timer = setTimeout(() => { try { process.kill(-(child.pid ?? 0), "SIGKILL"); } catch { child.kill("SIGKILL"); } resolveDone({ code: null, error: `tool “${tool.name}” took too long and was stopped` }); }, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
      child.on("error", (error) => { clearTimeout(timer); resolveDone({ code: null, error: `tool “${tool.name}” did not start: ${error.message}` }); });
      child.on("close", (code) => { clearTimeout(timer); resolveDone({ code }); });
    });
    const { files, skipped } = copyBack(staging, worktree, masked, Object.values(secrets));
    const text = masked(output) + (truncated ? "\n[output cut]" : "");
    return { ok: done.error === undefined && done.code === 0, exit: done.code, output: text, ...(done.error === undefined ? {} : { error: masked(done.error) }), files, ...(skipped.length === 0 ? {} : { skipped }) };
  } finally {
    rmSync(staging, { recursive: true, force: true });
    await gate.fermer();
  }
}

// What the tool wrote into the staging directory, copied into the worktree: regular files only, masked, each through a temp file renamed
// into place so a link the cook put there is replaced, never followed. A link, a special file, a path whose parent in the worktree is a
// link or a file, or a file too large to be read whole is skipped and reported.
function copyBack(staging: string, worktree: string, masked: (text: string) => string, values: string[]): { files: string[]; skipped: string[] } {
  const files: string[] = [], skipped: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name), rel = relative(staging, path);
      if (entry.isDirectory()) { if (rel !== ".git") walk(path); else skipped.push(rel); }
      else if (!entry.isFile() || rel === ".git" || !place(path, rel)) skipped.push(rel);
      else files.push(rel);
    }
  };
  const place = (path: string, rel: string): boolean => {
    const target = resolve(worktree, rel);
    if (relative(worktree, target).startsWith("..") || isAbsolute(relative(worktree, target))) return false;
    try {
      const content = readFileSync(path);
      if (content.length > MAX_FILE) return false;
      let dir = worktree;
      for (const part of dirname(rel).split(sep).filter((one) => one !== ".")) {
        dir = join(dir, part);
        const stat = lstatSync(dir, { throwIfNoEntry: false });
        if (stat === undefined) mkdirSync(dir);
        else if (!stat.isDirectory()) return false;
      }
      if (lstatSync(target, { throwIfNoEntry: false })?.isDirectory()) return false;
      const hit = values.some((value) => content.includes(Buffer.from(value)) || content.includes(Buffer.from(JSON.stringify(value).slice(1, -1))));
      const temp = join(dir, `.brigade-tool-${process.pid}-${files.length}.tmp`);
      writeFileSync(temp, hit ? masked(content.toString("utf8")) : content, { flag: "wx" });
      renameSync(temp, target);
      return true;
    } catch { return false; }
  };
  try { walk(staging); } catch { /* a staging directory that is not there has no files */ }
  return { files: files.sort(), skipped: skipped.sort() };
}
