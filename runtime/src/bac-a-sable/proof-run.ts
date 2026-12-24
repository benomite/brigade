// How the pass runs a review's tool (design/proof.ts): in the agents' enclosure, as a cook's own tool runs: no network, a write only in the
// folder, nothing of the clone or of what the sandbox hides. The folder holds the delivery's code, which is never run outside it.
import * as fs from "node:fs";
import { dirname, join } from "node:path";
import { ouvrirPorte } from "../porte.ts";
import { variablesDeRelais } from "../reseau.ts";
import { ruleOf } from "../shared/host-rules.ts";
import type { Tool } from "../shared/tools-declaration.ts";
import { PROOF_DIR, type ProofRun } from "../design/proof.ts";
import { LIMITS } from "../shared/design/limits.ts";
import { execFileSync, spawn } from "../shared/sans-invite.ts";
import { strict } from "../worktree-git.ts";
import { SEATBELT } from "./detection.ts";
import { bwrapArgs, hiddenOf, seatbeltArgs } from "./ticket-git.ts";

type Env = NodeJS.ProcessEnv;
type SpawnOptions = NonNullable<Parameters<typeof spawn>[2]>;
// Gives a tool that declares `display: true` a screen (#6100, #6346): a virtual display (`xvfb-run`, when the station has it) and software GL on Linux; as it is on a Mac, whose session draws. It runs inside
// the proof's enclosure as `sh -c`, so it needs no file on the station (#6219: a script beside the runtime was not in the station package).
const DISPLAY = 'if [ "$(uname)" != Darwin ] && command -v xvfb-run >/dev/null 2>&1; then export LIBGL_ALWAYS_SOFTWARE=1; exec xvfb-run -a -s "-screen 0 1280x720x24 -nolisten tcp" "$@"; fi; exec "$@"';
const SHOW = () => ["sh", "-c", DISPLAY, "sh"];
// What a program of the pass sees: nothing of the station's environment but its PATH.
const cleanEnv = (env: Env, dir: string, more: Env = {}) => strict({ PATH: env.PATH, LANG: "C.UTF-8", HOME: dir, TMPDIR: dir, ...more });

// Runs one program, its last 500 characters of stderr kept: `null` when it exits 0, else why not (it failed to start, was stopped at the limit, or exited with a code).
// With `steps`, each line it prints is timed, and a failure says how long it ran and which step was the slowest (the line after which it was silent the longest).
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

// The folder is prepared as a cook's worktree is, by the project's own setup alone (an engine, packages, a build): the base's `.claude/brigade/` (merged code, put in
// place of the delivery's own) runs `worktree-setup.sh` in the tool's enclosure (`enclose`): a write only in the folder, nothing of the station's environment, and
// the gate on `port` only (#6116). Brigade installs nothing itself: a project with no setup gets its tool run on the folder as it is. `null` when prepared, else why not.
async function prepare(folder: string, setup: { from: string; issue: number } | undefined, env: Env, enclose: (dir: string, net: boolean) => string[], port: number): Promise<string | null> {
  const dir = fs.realpathSync.native(folder), kit = join(".claude", "brigade");
  if (setup === undefined || !fs.existsSync(join(setup.from, kit, "worktree-setup.sh"))) return null;
  const from = fs.realpathSync.native(setup.from);
  if (from !== dir) { fs.rmSync(join(dir, kit), { recursive: true, force: true }); fs.cpSync(join(from, kit), join(dir, kit), { recursive: true }); }
  // A setup that took minutes does not start from nothing twice for one base (#6216): only what it produced (untracked or ignored files, never the sources) is kept
  // for the base's commit and put in the next folder before its own setup runs again, so a file the delivery deletes stays deleted.
  const cached = cacheOf(from), restored = cached !== undefined && fs.existsSync(cached);
  if (restored) fs.cpSync(cached, dir, { recursive: true, force: false, errorOnExist: false, verbatimSymlinks: true });
  const [bin = "", ...fixed] = enclose(dir, true);
  const failed = await exec(bin, [...fixed, join(dir, kit, "worktree-setup.sh"), String(setup.issue), dir], { cwd: dir, env: cleanEnv(env, dir, variablesDeRelais(port)) }, "the project's worktree setup", LIMITS.setupSeconds, true);
  if (failed !== null) return `preparing the folder failed: ${failed}`;
  if (cached !== undefined && !restored && from === dir) keep(dir, cached);
  return null;
}

// Keeps what the setup made in `dir`: its untracked and ignored files, copied beside the folder then put in place at once. A cache that cannot be kept only costs the next setup.
function keep(dir: string, cached: string): void {
  const temp = `${cached}.${process.pid}`;
  try {
    // A workspace's link to a folder is listed as a file and copied as the link: `recursive` is needed for cpSync to accept it.
    const list = (...flags: string[]) => execFileSync("git", ["-C", dir, "ls-files", "-z", "--others", "--exclude-standard", ...flags], { maxBuffer: 1 << 28 }).toString().split("\0").filter((file) => file !== "");
    const files = [...list(), ...list("--ignored")].filter((file) => file !== ".git" && file !== PROOF_DIR && !file.startsWith(`${PROOF_DIR}/`));
    fs.rmSync(dirname(cached), { recursive: true, force: true }); // one base at a time: the older ones are never asked for again
    fs.mkdirSync(temp, { recursive: true });
    for (const file of files) { fs.mkdirSync(dirname(join(temp, file)), { recursive: true }); fs.cpSync(join(dir, file), join(temp, file), { recursive: true, verbatimSymlinks: true }); }
    fs.renameSync(temp, cached);
  } catch { fs.rmSync(temp, { recursive: true, force: true }); }
}

// Where what the setup of a base's folder made is kept: beside the folder, by the commit the folder is at (read from its worktree's HEAD), or `undefined` when it is not known.
function cacheOf(from: string): string | undefined {
  try {
    const link = fs.readFileSync(join(from, ".git"), "utf8").match(/^gitdir: (.+)$/m)?.[1], commit = link === undefined ? "" : fs.readFileSync(join(link.trim(), "HEAD"), "utf8").trim();
    return /^[0-9a-f]{40,64}$/.test(commit) ? join(dirname(from), ".proof-setup", commit) : undefined;
  } catch { return undefined; }
}

export function proofRun(clone: string, env: Env = process.env, platform: NodeJS.Platform = process.platform, portOf?: () => number | null): ProofRun {
  const mac = platform === "darwin", bin = mac ? SEATBELT : env.BRIGADE_SANDBOX_BIN ?? "/usr/bin/bwrap";
  const enclose = (dir: string, net: boolean, tmp?: string, display = false) => (mac ? [bin, ...seatbeltArgs(clone, dir, true, hiddenOf(env), display, net)] : [bin, ...bwrapArgs(clone, dir, true, hiddenOf(env), net, tmp)]);
  return async (folder, tool, setup) => {
    // The gate the setup goes through, closed once the folder is prepared: the project's own (`portOf`, the station's gates) on a station whose service reaches
    // nothing but localhost, where a gate opened here could reach nothing (#6229); else one opened here for the hosts of the proof tool only.
    const rules = () => tool.hosts.map(ruleOf).filter((rule) => typeof rule !== "string");
    const own = portOf?.() ?? null, gate = own === null ? await ouvrirPorte({ port: 0, projet: tool.name, regles: rules }) : null;
    const port = own ?? gate?.port ?? 0;
    const ready = prepare(folder, setup, env, enclose, port);
    const missing = await ready.finally(() => gate?.fermer());
    if (missing !== null) return missing;
    const dir = fs.realpathSync.native(folder), [program = "", ...fixed] = tool.command.split(/\s+/);
    fs.mkdirSync(join(dir, PROOF_DIR), { recursive: true });
    // A private /tmp for Xvfb's lock and socket, beside the folder (never under the /tmp it covers), removed after. It is the tool's TMPDIR too: a bundled browser
    // that unpacks there finds its fonts where its own config names them, `/tmp/fonts` (#6225).
    const tmp = mac ? undefined : fs.mkdtempSync(join(dirname(dir), "brigade-proof-"));
    return exec(bin, [...enclose(dir, false, tmp, tool.display === true).slice(1), ...(tool.display === true ? SHOW() : []), join(dir, program), ...fixed, "--gallery", PROOF_DIR], { env: cleanEnv(env, dir, { BRIGADE_WORKTREE: dir, ...(mac ? {} : { TMPDIR: "/tmp" }) }), ...(mac ? { cwd: dir } : {}) }, "it").finally(() => tmp && fs.rmSync(tmp, { recursive: true }));
  };
}
