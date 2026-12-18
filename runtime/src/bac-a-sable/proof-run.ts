// How the pass runs a review's tool (design/proof.ts): in the agents' enclosure, as a cook's own tool runs: no network, a write only in the
// folder, nothing of the clone or of what the sandbox hides. The folder holds the delivery's code, which is never run outside it.
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ProofRun } from "../design/proof.ts";
import { ouvrirPorte } from "../porte.ts";
import { variablesDeRelais } from "../reseau.ts";
import { ruleOf } from "../shared/host-rules.ts";
import type { Tool } from "../shared/tools-declaration.ts";
import { PROOF_DIR } from "../design/proof.ts";
import { LIMITS } from "../shared/design/limits.ts";
import { spawn, type ChildProcess } from "../sans-invite.ts";
import { stop, strict } from "../worktree-git.ts";
import { SEATBELT } from "./detection.ts";
import { bwrapArgs, hiddenOf, seatbeltArgs } from "./ticket-git.ts";

const MARK = ".brigade-lock-installe";
const installed = (dir: string) => { try { return readFileSync(join(dir, "node_modules", MARK)).equals(readFileSync(join(dir, "package-lock.json"))); } catch { return false; } };

// The tool needs its own dependencies (its browser) and the app's, which a folder just made does not have: `npm ci` without install scripts (the delivery's code never
// runs here), outside the enclosure (it has no network) but through a gate of the hosts of the project's `npm-install` tool only. `null` when they are there, else why not.
export async function installDeps(folder: string, tool: Tool, npm: Tool | undefined, env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  const dir = realpathSync.native(folder), dirs = [...new Set([dirname(tool.command.split(/\s+/)[0] ?? "."), "app"])];
  const todo = dirs.filter((one) => { const lock = join(dir, one, "package-lock.json"); return existsSync(lock) && lstatSync(lock).isFile() && !lstatSync(join(dir, one)).isSymbolicLink() && !installed(join(dir, one)); });
  if (todo.length === 0) return null;
  if (npm === undefined) return `${todo.join(" and ")} need their dependencies and the project declares no \`npm-install\` tool whose hosts the pass may reach`;
  const gate = await ouvrirPorte({ port: 0, projet: npm.name, regles: () => npm.hosts.map(ruleOf).filter((rule) => typeof rule !== "string") });
  try {
    for (const one of todo) {
      const failed = await new Promise<string | null>((done) => {
        const child = spawn(env.BRIGADE_NPM_BIN ?? "npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund", "--userconfig", "/dev/null", "--prefix", join(dir, one)], { cwd: dir, env: strict({ PATH: env.PATH, LANG: "C.UTF-8", HOME: dir, TMPDIR: dir, ...variablesDeRelais(gate.port) }), detached: true, stdio: ["ignore", "ignore", "pipe"] });
        let said = "", over = false;
        child.stderr?.on("data", (chunk: Buffer) => { said = (said + chunk.toString()).slice(-500); });
        const timer = setTimeout(() => { over = true; stop(child); }, LIMITS.proofSeconds * 1000);
        child.on("error", (error) => { clearTimeout(timer); done(error.message); });
        child.on("close", (code) => { clearTimeout(timer); done(over ? `it took more than ${LIMITS.proofSeconds} s` : code === 0 ? null : `npm exited with ${code}: ${said.trim()}`); });
      });
      if (failed !== null) return `installing the dependencies of ${one} failed: ${failed}`;
      mkdirSync(join(dir, one, "node_modules"), { recursive: true });
      copyFileSync(join(dir, one, "package-lock.json"), join(dir, one, "node_modules", MARK));
    }
    return null;
  } finally {
    await gate.fermer();
  }
}

export function proofRun(clone: string, env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): ProofRun {
  const mac = platform === "darwin", bin = mac ? SEATBELT : env.BRIGADE_SANDBOX_BIN ?? "/usr/bin/bwrap";
  return async (folder, tool, npm) => {
    const missing = await installDeps(folder, tool, npm, env);
    return missing ?? (await new Promise<string | null>((done) => {
    const dir = realpathSync.native(folder), [program = "", ...fixed] = tool.command.split(/\s+/);
    mkdirSync(join(dir, PROOF_DIR), { recursive: true });
    const enclosure = mac ? seatbeltArgs(clone, dir, true, hiddenOf(env)) : bwrapArgs(clone, dir, true, hiddenOf(env));
    let child: ChildProcess;
    try {
      child = spawn(bin, [...enclosure, join(dir, program), ...fixed, "--gallery", PROOF_DIR], { env: strict({ PATH: env.PATH, LANG: "C.UTF-8", HOME: dir, TMPDIR: dir, BRIGADE_WORKTREE: dir }), detached: true, stdio: ["ignore", "pipe", "pipe"], ...(mac ? { cwd: dir } : {}) });
    } catch (error) {
      return done((error as Error).message);
    }
    let said = "", over = false;
    child.stderr?.on("data", (chunk: Buffer) => { said = (said + chunk.toString()).slice(-500); });
    child.stdout?.resume();
    const timer = setTimeout(() => { over = true; stop(child); }, LIMITS.proofSeconds * 1000);
    child.on("error", (error) => { clearTimeout(timer); done(error.message); });
    child.on("close", (code) => { clearTimeout(timer); done(over ? `it took more than ${LIMITS.proofSeconds} s` : code === 0 ? null : `it exited with ${code}: ${said.trim()}`); });
  }));
  };
}
