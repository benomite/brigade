// How the pass runs a review's tool (design/proof.ts): in the agents' enclosure, as a cook's own tool runs: no network, a write only in the
// folder, nothing of the clone or of what the sandbox hides. The folder holds the delivery's code, which is never run outside it.
import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { ProofRun } from "../design/proof.ts";
import { PROOF_DIR } from "../design/proof.ts";
import { LIMITS } from "../shared/design/limits.ts";
import { spawn, type ChildProcess } from "../sans-invite.ts";
import { stop, strict } from "../worktree-git.ts";
import { SEATBELT } from "./detection.ts";
import { bwrapArgs, hiddenOf, seatbeltArgs } from "./ticket-git.ts";

export function proofRun(clone: string, env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): ProofRun {
  const mac = platform === "darwin", bin = mac ? SEATBELT : env.BRIGADE_SANDBOX_BIN ?? "/usr/bin/bwrap";
  return (folder, tool) => new Promise((done) => {
    const dir = realpathSync.native(folder), [program = "", ...fixed] = tool.command.split(/\s+/);
    mkdirSync(join(dir, PROOF_DIR), { recursive: true });
    const enclosure = mac ? seatbeltArgs(clone, dir, true, hiddenOf(env)) : bwrapArgs(clone, dir, true, hiddenOf(env));
    let child: ChildProcess;
    try {
      child = spawn(bin, [...enclosure, join(dir, program), ...fixed, "--gallery", join(dir, PROOF_DIR)], { env: strict({ PATH: env.PATH, LANG: "C.UTF-8", HOME: dir, TMPDIR: dir, BRIGADE_WORKTREE: dir }), detached: true, stdio: ["ignore", "pipe", "pipe"], ...(mac ? { cwd: dir } : {}) });
    } catch (error) {
      return done((error as Error).message);
    }
    let said = "", over = false;
    child.stderr?.on("data", (chunk: Buffer) => { said = (said + chunk.toString()).slice(-500); });
    child.stdout?.resume();
    const timer = setTimeout(() => { over = true; stop(child); }, LIMITS.proofSeconds * 1000);
    child.on("error", (error) => { clearTimeout(timer); done(error.message); });
    child.on("close", (code) => { clearTimeout(timer); done(over ? `it took more than ${LIMITS.proofSeconds} s` : code === 0 ? null : `it exited with ${code}: ${said.trim()}`); });
  });
}
