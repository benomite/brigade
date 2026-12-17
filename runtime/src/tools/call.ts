// A declared tool, run by the kitchen. The agent never runs it and never sees its secret: the kitchen reads the secret from the
// station's secrets, runs the command OUTSIDE the agent's sandbox with the network of the tool's own hosts only, masks the secret
// in everything the tool gives back (its output and the files it wrote), and returns that. It never writes into the cook's worktree.
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { join, relative, resolve, isAbsolute } from "node:path";
import { spawn } from "../sans-invite.ts";
import { masque } from "../masque.ts";
import { ouvrirPorte } from "../porte.ts";
import { variablesDeRelais } from "../reseau.ts";
import { ruleOf } from "../shared/host-rules.ts";
import { TOOLS_DECLARATION, type Tool } from "../shared/tools-declaration.ts";

// `written`: the files the tool wrote, masked, as relative paths and base64 contents. The cook's own command creates them in its worktree.
export type Written = { path: string; data: string };
export type ToolResult = { ok: boolean; exit: number | null; output: string; error?: string; files: string[]; written?: Written[]; skipped?: string[] };

const MAX_ARGS = 64, MAX_ARG = 4096, MAX_OUTPUT = 1 << 20, MAX_FILE = 5 << 20, MAX_TOTAL = 20 << 20, MAX_FILES = 200, DEFAULT_TIMEOUT_MS = 10 * 60_000;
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
  // The pristine checkout of the base branch the command comes from.
  root: string;
  // Where the kitchen makes the staging directory the tool writes into (`BRIGADE_WORKTREE`): the kitchen's own state, never the cook's reach.
  stateDir: string;
  secrets: Record<string, string>;
  timeoutMs?: number;
  // Where the tool's connections go instead of the network (tests).
  joindre?: Parameters<typeof ouvrirPorte>[0]["joindre"];
  // Variables the kitchen adds to the tool's environment (never the cook's), e.g. `BRIGADE_SOURCE`: the cook's worktree, read as data, never written.
  env?: Record<string, string>;
  onRefused?: (host: string, port: number) => void;
};

export async function callTool(options: CallOptions): Promise<ToolResult> {
  const { tools, name, args, root } = options;
  const tool = tools.find((one) => one.name === name);
  if (tool === undefined) return refuse(`tool “${String(name).slice(0, 80)}” is not declared in \`${TOOLS_DECLARATION}\` on the base branch${tools.length > 0 ? ` (declared: ${tools.map((one) => one.name).join(", ")})` : " (no tool is declared)"}`);
  if (!Array.isArray(args) || args.length > MAX_ARGS || args.some((arg) => typeof arg !== "string" || arg.length > MAX_ARG || arg.includes("\0"))) return refuse(`the arguments of tool “${tool.name}” must be a list of at most ${MAX_ARGS} texts`);
  // A tool with neither a secret nor a station capability gains nothing from the kitchen: it runs in the cook's own sandbox. The kitchen
  // runs it outside any sandbox, on arguments (a worktree path) the cook chose, where it could run the cook's code (an `npm ci` and its scripts).
  if (tool.secret === undefined && tool.capability === undefined) return refuse(`tool “${tool.name}” holds no secret and needs no capability of the station: the kitchen does not run it. Run \`${tool.command}\` yourself, in your sandbox`);
  const secrets: Record<string, string> = tool.secret === undefined ? {} : { [tool.secret]: options.secrets[tool.secret] ?? "" };
  if (tool.secret !== undefined && secrets[tool.secret] === "") return refuse(`tool “${tool.name}” needs the secret ${tool.secret}, and this project's secrets do not have it: the chef sets it on the station`);
  const argv = argvOf(tool, root);
  if (typeof argv === "string") return refuse(argv);

  const masked = masque(secrets).masquer;
  // The tool's own gate: its hosts, and nothing of the project's.
  const rules = tool.hosts.map(ruleOf).filter((rule) => typeof rule !== "string");
  const gate = await ouvrirPorte({ port: 0, projet: tool.name, regles: () => rules, ...(options.onRefused === undefined ? {} : { surRefus: options.onRefused }), ...(options.joindre === undefined ? {} : { joindre: options.joindre }) });
  // The tool never sees the cook's worktree: it writes into a directory of the kitchen, read back masked once it is over.
  mkdirSync(options.stateDir, { recursive: true, mode: 0o700 });
  const staging = mkdtempSync(join(options.stateDir, "brigade-tool-out-"));
  try {
    const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, LANG: "C.UTF-8", HOME: root, TMPDIR: root, ...variablesDeRelais(gate.port), BRIGADE_WORKTREE: staging, ...options.env, ...secrets };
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
    const { written, skipped } = collect(staging, masked, Object.values(secrets));
    const text = masked(output) + (truncated ? "\n[output cut]" : "");
    return { ok: done.error === undefined && done.code === 0, exit: done.code, output: text, ...(done.error === undefined ? {} : { error: masked(done.error) }), files: written.map((one) => one.path), written, ...(skipped.length === 0 ? {} : { skipped }) };
  } finally {
    rmSync(staging, { recursive: true, force: true });
    await gate.fermer();
  }
}

// What the tool wrote into the staging directory, masked, for the cook to create in its own worktree: the kitchen never writes there.
// Only regular files are taken; a link, a special file, `.git` or a file too large to be read whole is skipped and reported.
function collect(staging: string, masked: (text: string) => string, values: string[]): { written: Written[]; skipped: string[] } {
  const written: Written[] = [], skipped: string[] = [];
  let total = 0;
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name), rel = relative(staging, path);
      if (rel === ".git") skipped.push(rel);
      else if (entry.isDirectory()) walk(path);
      else if (!entry.isFile()) skipped.push(rel);
      else {
        const size = lstatSync(path).size;
        if (size > MAX_FILE || total + size > MAX_TOTAL || written.length >= MAX_FILES) { skipped.push(rel); continue; }
        total += size;
        const content = readFileSync(path);
        const hit = values.some((value) => content.includes(Buffer.from(value)) || content.includes(Buffer.from(JSON.stringify(value).slice(1, -1))));
        written.push({ path: rel, data: (hit ? Buffer.from(masked(content.toString("utf8"))) : content).toString("base64") });
      }
    }
  };
  try { walk(staging); } catch { /* a staging directory that is not there has no files */ }
  return { written: written.sort((a, b) => (a.path < b.path ? -1 : 1)), skipped: skipped.sort() };
}
