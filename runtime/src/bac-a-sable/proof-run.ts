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
import { spawn } from "../shared/sans-invite.ts";
import { strict } from "../worktree-git.ts";
import { SEATBELT } from "./detection.ts";
import { bwrapArgs, hiddenOf, seatbeltArgs } from "./ticket-git.ts";

type Env = NodeJS.ProcessEnv;
type SpawnOptions = NonNullable<Parameters<typeof spawn>[2]>;
// Gives the tool a screen (#6100); its text runs as `sh -c`, so it needs no path inside the enclosure.
const WITH = join(import.meta.dirname, "../../deploy/with-display.sh");
const SHOW = () => ["sh", "-c", fs.readFileSync(WITH, "utf8"), "sh"];
const FILES = ["package.json", "package-lock.json"];
// What a program of the pass sees: nothing of the station's environment but its PATH.
const cleanEnv = (env: Env, dir: string, more: Env = {}) => strict({ PATH: env.PATH, LANG: "C.UTF-8", HOME: dir, TMPDIR: dir, ...more });

// Runs one program, its last 500 characters of stderr kept: `null` when it exits 0, else why not (it failed to start, was stopped at the limit, or exited with a code).
function exec(bin: string, args: string[], o: SpawnOptions, what: string) {
  return new Promise<string | null>((done) => {
    let said = "";
    const child = spawn(bin, args, { stdio: ["ignore", "ignore", "pipe"], timeout: LIMITS.proofSeconds * 1000, killSignal: "SIGKILL", ...o });
    child.stderr?.on("data", (chunk: Buffer) => { said = (said + chunk.toString()).slice(-500); });
    child.on("error", (error) => done(error.message));
    child.on("close", (code) => done(code === 0 ? null : `${what} ${code === null ? `was stopped after ${LIMITS.proofSeconds} s` : `exited with ${code}`}: ${said.trim()}`));
  });
}

// What a delivery's `package.json` and lockfile ask npm to fetch outside `https://` on one of the hosts (the first, else `undefined`): a `resolved` or a dependency spec
// that is a URL or a path, a `link`. They are read as JSON (an escaped key counts as what it spells); a file that does not parse throws.
function outsideHosts(texts: string[], hosts: string[]): string | undefined {
  const asked: unknown[] = [];
  const reach = (key: string, value: unknown) => (key === "resolved" ? [value] : key === "link" && value === true ? ["link:"] : /ependencies$/.test(key) ? Object.values(value as object).filter((spec) => typeof spec === "string") : []);
  for (const text of texts) JSON.parse(text, (key, value) => (asked.push(...reach(key, value)), value));
  return asked.map(String).find((one) => !hosts.some((host) => one.startsWith(`https://${host}/`)) && /[:/]/.test(one.replace(/^npm:(@[\w.-]+\/)?/, "")));
}

// The tool needs its own dependencies (its browser) and the app's, which a folder just made does not have. The delivery's folder is never where npm runs (it would read
// the delivery's `.npmrc`): only its `package.json` and lockfile are copied to a fresh folder beside it, `npm ci` runs there without install scripts, with no config file
// and no `npm_config_*`, through a gate of the hosts of the project's `npm-install` tool only, and a lockfile that resolves elsewhere is refused. `null` when the
// dependencies are there, else why not.
export async function installDeps(folder: string, tool: Tool, npm: Tool | undefined, env: Env = process.env): Promise<string | null> {
  const dir = fs.realpathSync.native(folder);
  const todo = [...new Set([dirname(tool.command.split(/\s+/)[0] ?? "."), "app"])].filter((one) => fs.existsSync(join(dir, one, "package-lock.json")) && !fs.lstatSync(join(dir, one)).isSymbolicLink());
  if (todo.length === 0) return null;
  if (npm === undefined) return `${todo.join(" and ")} need their dependencies and the project declares no \`npm-install\` tool whose hosts the pass may reach`;
  const gate = await ouvrirPorte({ port: 0, projet: npm.name, regles: () => npm.hosts.map(ruleOf).filter((rule) => typeof rule !== "string") });
  const work = fs.mkdtempSync(join(dirname(dir), ".npm-"));
  try {
    // npm 11 refuses one file loaded as both configs: the user's is an empty file, the global one a path with none.
    const user = join(work, "user.npmrc");
    fs.writeFileSync(user, "");
    for (const one of todo) {
      const from = fs.mkdtempSync(join(work, "d-"));
      for (const file of FILES) fs.copyFileSync(join(dir, one, file), join(from, file));
      const bad = outsideHosts(FILES.map((file) => fs.readFileSync(join(from, file), "utf8")), npm.hosts);
      if (bad !== undefined) return `${one} resolves \`${bad}\` outside the hosts of \`${npm.name}\``;
      const failed = await exec(env.BRIGADE_NPM_BIN ?? "npm", [..."ci --ignore-scripts --userconfig".split(" "), user, "--globalconfig", `${user}.none`], { cwd: from, env: cleanEnv(env, from, variablesDeRelais(gate.port)) }, "npm");
      if (failed !== null) return `installing the dependencies of ${one} failed: ${failed}`;
      fs.mkdirSync(join(from, "node_modules"), { recursive: true });
      fs.renameSync(join(from, "node_modules"), join(dir, one, "node_modules"));
    }
    return null;
  } catch (error) {
    return `installing the dependencies failed: ${(error as Error).message}`;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
    await gate.fermer();
  }
}

// The folder is prepared as a cook's worktree is, by the project's own setup (an engine, packages, a build): the base's `.claude/brigade/` (merged code, put in
// place of the delivery's own) runs `worktree-setup.sh` in the tool's enclosure (`enclose`): a write only in the folder, nothing of the station's environment, and
// the hosts of `npm-install` only (#6116). A project with no setup script gets the tool's npm dependencies (`installDeps`). `null` when prepared, else why not.
export async function prepare(folder: string, tool: Tool, npm: Tool | undefined, setup: { from: string; issue: number } | undefined, env: Env, enclose: (dir: string, net: boolean) => string[]): Promise<string | null> {
  const dir = fs.realpathSync.native(folder), kit = join(".claude", "brigade");
  if (setup === undefined || !fs.existsSync(join(setup.from, kit, "worktree-setup.sh"))) return installDeps(folder, tool, npm, env);
  if (npm === undefined) return "the project has a worktree setup and declares no `npm-install` tool whose hosts it may reach";
  const from = fs.realpathSync.native(setup.from), gate = await ouvrirPorte({ port: 0, projet: npm.name, regles: () => npm.hosts.map(ruleOf).filter((rule) => typeof rule !== "string") });
  try {
    if (from !== dir) { fs.rmSync(join(dir, kit), { recursive: true, force: true }); fs.cpSync(join(from, kit), join(dir, kit), { recursive: true }); }
    const [bin = "", ...fixed] = enclose(dir, true);
    const failed = await exec(bin, [...fixed, join(dir, kit, "worktree-setup.sh"), String(setup.issue), dir], { cwd: dir, env: cleanEnv(env, dir, variablesDeRelais(gate.port)) }, "the project's worktree setup");
    return failed === null ? null : `preparing the folder failed: ${failed}`;
  } finally {
    await gate.fermer();
  }
}

export function proofRun(clone: string, env: Env = process.env, platform: NodeJS.Platform = process.platform): ProofRun {
  const mac = platform === "darwin", bin = mac ? SEATBELT : env.BRIGADE_SANDBOX_BIN ?? "/usr/bin/bwrap";
  const enclose = (dir: string, net: boolean, tmp?: string) => (mac ? [bin, ...seatbeltArgs(clone, dir, true, hiddenOf(env), !net, net)] : [bin, ...bwrapArgs(clone, dir, true, hiddenOf(env), net, tmp)]);
  return async (folder, tool, npm, setup) => {
    const missing = await prepare(folder, tool, npm, setup, env, enclose);
    if (missing !== null) return missing;
    const dir = fs.realpathSync.native(folder), [program = "", ...fixed] = tool.command.split(/\s+/);
    fs.mkdirSync(join(dir, PROOF_DIR), { recursive: true });
    const tmp = mac ? undefined : fs.mkdtempSync(join(dirname(dir), "brigade-proof-")); // a private /tmp for Xvfb's lock and socket, beside the folder (never under the /tmp it covers), removed after
    return exec(bin, [...enclose(dir, false, tmp).slice(1), ...SHOW(), join(dir, program), ...fixed, "--gallery", PROOF_DIR], { env: cleanEnv(env, dir, { BRIGADE_WORKTREE: dir }), ...(mac ? { cwd: dir } : {}) }, "it").finally(() => tmp && fs.rmSync(tmp, { recursive: true }));
  };
}
