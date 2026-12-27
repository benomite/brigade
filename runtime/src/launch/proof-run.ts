import * as fs from "node:fs";
import { dirname, join } from "node:path";
import { openDoor } from "../station/index.ts";
import { proxyVariables } from "../sandbox/index.ts";
import { ruleOf, type Tool, LIMITS, execFileSync, spawn, strict, SEATBELT, withScreen } from "../shared/index.ts";
import { PROOF_DIR, type ProofRun } from "../design/index.ts";
import type { ToolResult } from "../tools/call.ts";
import { bwrapArgs, hiddenOf, seatbeltArgs } from "./ticket-git.ts";

type Env = NodeJS.ProcessEnv;
type SpawnOptions = NonNullable<Parameters<typeof spawn>[2]>;
const cleanEnv = (env: Env, dir: string, more: Env = {}) => strict({ PATH: env.PATH, LANG: "C.UTF-8", HOME: dir, TMPDIR: dir, ...more });

function exec(bin: string, args: string[], o: SpawnOptions, what: string, limit: number = LIMITS.proofSeconds, steps = false) {
  return new Promise<string | null>((done) => {
    let said = "";
    const start = Date.now(), lines: { at: number; text: string }[] = [];
    const child = spawn(bin, args, { stdio: ["ignore", steps ? "pipe" : "ignore", "pipe"], timeout: limit * 1000, killSignal: "SIGKILL", ...o });
    const note = (chunk: Buffer) => { for (const text of chunk.toString().split("\n")) if (text.trim() !== "") lines.push({ at: Date.now(), text: text.trim().slice(0, 80) }); };
    child.stdout?.on("data", note);
    child.stderr?.on("data", (chunk: Buffer) => { said = (said + chunk.toString()).slice(-500); if (steps) note(chunk); });
    child.on("error", (error) => done(error.message));
    child.on("close", (code) => {
      const end = Date.now(), slow = steps ? lines.map((line, i) => ({ text: line.text, ms: (lines[i + 1]?.at ?? end) - line.at })).sort((a, b) => b.ms - a.ms)[0] : undefined;
      const took = steps ? ` [it ran ${Math.round((end - start) / 1000)} s${slow === undefined ? "" : `; slowest step: “${slow.text}”, ${Math.round(slow.ms / 1000)} s`}]` : "";
      done(code === 0 ? null : `${what} ${code === null ? `was stopped after ${limit} s` : `exited with ${code}`}${took}: ${said.trim()}`);
    });
  });
}

async function prepare(folder: string, setup: { from: string; issue: number } | undefined, env: Env, enclose: (dir: string, net: boolean) => string[], port: number): Promise<string | null> {
  const dir = fs.realpathSync.native(folder), kit = join(".claude", "brigade");
  if (setup === undefined || !fs.existsSync(join(setup.from, kit, "worktree-setup.sh"))) return null;
  const from = fs.realpathSync.native(setup.from);
  if (from !== dir) { fs.rmSync(join(dir, kit), { recursive: true, force: true }); fs.cpSync(join(from, kit), join(dir, kit), { recursive: true }); }
  const cached = cacheOf(from), restored = cached !== undefined && fs.existsSync(cached);
  if (restored) fs.cpSync(cached, dir, { recursive: true, force: false, errorOnExist: false, verbatimSymlinks: true });
  const [bin = "", ...fixed] = enclose(dir, true);
  const failed = await exec(bin, [...fixed, join(dir, kit, "worktree-setup.sh"), String(setup.issue), dir], { cwd: dir, env: cleanEnv(env, dir, proxyVariables(port)) }, "the project's worktree setup", LIMITS.setupSeconds, true);
  if (failed !== null) return `preparing the folder failed: ${failed}`;
  if (cached !== undefined && !restored && from === dir) keep(dir, cached);
  return null;
}

function keep(dir: string, cached: string): void {
  const temp = `${cached}.${process.pid}`;
  try {
    const list = (...flags: string[]) => execFileSync("git", ["-C", dir, "ls-files", "-z", "--others", "--exclude-standard", ...flags], { maxBuffer: 1 << 28 }).toString().split("\0").filter((file) => file !== "");
    const files = [...list(), ...list("--ignored")].filter((file) => file !== ".git" && file !== PROOF_DIR && !file.startsWith(`${PROOF_DIR}/`));
    fs.rmSync(dirname(cached), { recursive: true, force: true });
    fs.mkdirSync(temp, { recursive: true });
    for (const file of files) { fs.mkdirSync(dirname(join(temp, file)), { recursive: true }); fs.cpSync(join(dir, file), join(temp, file), { recursive: true, verbatimSymlinks: true }); }
    fs.renameSync(temp, cached);
  } catch { fs.rmSync(temp, { recursive: true, force: true }); }
}

function cacheOf(from: string): string | undefined {
  try {
    const link = fs.readFileSync(join(from, ".git"), "utf8").match(/^gitdir: (.+)$/m)?.[1], commit = link === undefined ? "" : fs.readFileSync(join(link.trim(), "HEAD"), "utf8").trim();
    return /^[0-9a-f]{40,64}$/.test(commit) ? join(dirname(from), ".proof-setup", commit) : undefined;
  } catch { return undefined; }
}

function enclosureOf(clone: string, env: Env, platform: NodeJS.Platform) {
  const mac = platform === "darwin", bin = mac ? SEATBELT : env.BRIGADE_SANDBOX_BIN ?? "/usr/bin/bwrap";
  const enclose = (dir: string, net: boolean, tmp?: string, display = false) => (mac ? [bin, ...seatbeltArgs(clone, dir, true, hiddenOf(env), display, net)] : [bin, ...bwrapArgs(clone, dir, true, hiddenOf(env), net, tmp)]);
  return { mac, bin, enclose };
}

function runEnclosed(place: ReturnType<typeof enclosureOf>, env: Env, folder: string, tool: Tool, args: string[]): Promise<string | null> {
  const { mac, bin, enclose } = place, dir = fs.realpathSync.native(folder), [program = "", ...fixed] = tool.command.split(/\s+/);
  const tmp = mac ? undefined : fs.mkdtempSync(join(dirname(dir), "brigade-proof-"));
  const command = [join(dir, program), ...fixed, ...args];
  return exec(bin, [...enclose(dir, false, tmp, tool.display === true).slice(1), ...(tool.display === true ? withScreen(command[0] ?? "", command.slice(1)) : command)], { env: cleanEnv(env, dir, { BRIGADE_WORKTREE: dir, ...(mac ? {} : { TMPDIR: "/tmp" }) }), ...(mac ? { cwd: dir } : {}) }, "it").finally(() => tmp && fs.rmSync(tmp, { recursive: true }));
}

export type ScreenRun = (worktree: string, tool: Tool, args: string[]) => Promise<ToolResult>;

export function screenRun(clone: string, env: Env = process.env, platform: NodeJS.Platform = process.platform): ScreenRun {
  const place = enclosureOf(clone, env, platform);
  return async (worktree, tool, args) => {
    const failed = await runEnclosed(place, env, worktree, tool, args);
    return { ok: failed === null, exit: failed === null ? 0 : null, output: "", ...(failed === null ? {} : { error: `tool “${tool.name}”: ${failed}` }), files: [] };
  };
}

export function proofRun(clone: string, env: Env = process.env, platform: NodeJS.Platform = process.platform, portOf?: () => number | null): ProofRun {
  const place = enclosureOf(clone, env, platform), { enclose } = place;
  return async (folder, tool, setup) => {
    const rules = () => tool.hosts.map(ruleOf).filter((rule) => typeof rule !== "string");
    const own = portOf?.() ?? null, gate = own === null ? await openDoor({ port: 0, projet: tool.name, regles: rules }) : null;
    const port = own ?? gate?.port ?? 0;
    const ready = prepare(folder, setup, env, enclose, port);
    const missing = await ready.finally(() => gate?.fermer());
    if (missing !== null) return missing;
    fs.mkdirSync(join(fs.realpathSync.native(folder), PROOF_DIR), { recursive: true });
    return runEnclosed(place, env, folder, tool, ["--gallery", PROOF_DIR]);
  };
}
