import { existsSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SEATBELT, seatbeltBaseRules } from "../shared/index.ts";
import { localFilesystem, type LocalSandbox } from "../sandbox/index.ts";

export type CommandLine = { commande: string; args: string[] };

export const WORKTREE_SETUP = join(".claude", "brigade", "worktree-setup.sh");

const START = fileURLToPath(new URL("./start.ts", import.meta.url));

export function cookStart(worktree: string, sandbox: LocalSandbox | null, agent: (exports?: string) => CommandLine): CommandLine {
  if (!existsSync(join(worktree, WORKTREE_SETUP))) return agent();
  const setup = { commande: join(worktree, WORKTREE_SETUP), args: [basename(worktree), worktree] }, exports = sandbox === null ? undefined : `${worktree}.exports.sh`;
  const started = agent(exports);
  return { commande: process.execPath, args: [START, JSON.stringify({ setup: sandbox === null ? setup : seatbeltEnvelope(sandbox, tmpdir()).envelopper(setup, { cwd: worktree, depot: "ecriture" }), ...(exports === undefined ? {} : { exports }) }), started.commande, ...started.args] };
}

const TLS_RULE = '(allow mach-lookup (global-name "com.apple.trustd") (global-name "com.apple.trustd.agent"))';

export const seatbeltEnvelope = (sandbox: LocalSandbox, temporary: string) => ({
  envelopper(launch: CommandLine, access: { cwd: string; depot: "ecriture" | "lecture" | null }): CommandLine {
    const filesystem = localFilesystem(sandbox, access.cwd, access.depot === "ecriture"), writable = [...filesystem.allowWrite, realpathSync.native(temporary)];
    const profile = [
      ...seatbeltBaseRules(true), TLS_RULE,
      ...writable.map((_, i) => `(allow file-write* (subpath (param "WRITE${i}")))`), ...filesystem.denyRead.map((_, i) => `(deny file-read* (subpath (param "HIDDEN${i}")))`),
    ].join("\n");
    const places = [...writable.map((place, i) => `WRITE${i}=${place}`), ...filesystem.denyRead.map((place, i) => `HIDDEN${i}=${place}`)];
    return { commande: SEATBELT, args: [...places.flatMap((place) => ["-D", place]), "-p", profile, launch.commande, ...launch.args] };
  },
});
