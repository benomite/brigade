import { existsSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SEATBELT } from "../shared/index.ts";
import { localFilesystem, type LocalSandbox } from "../sandbox/index.ts";

export type CommandLine = { commande: string; args: string[] };

export const WORKTREE_SETUP = join(".claude", "brigade", "worktree-setup.sh");

const START = fileURLToPath(new URL("./start.ts", import.meta.url));

export function cookStart(worktree: string, sandbox: LocalSandbox | null, agent: (exports?: string) => CommandLine): CommandLine {
  if (!existsSync(join(worktree, WORKTREE_SETUP))) return agent();
  const setup = { commande: join(worktree, WORKTREE_SETUP), args: [basename(worktree), worktree] }, exports = sandbox === null ? undefined : `${worktree}.exports.sh`;
  const started = agent(exports);
  return { commande: process.execPath, args: [START, JSON.stringify({ setup: sandbox === null ? setup : inSeatbelt(setup, localFilesystem(sandbox, worktree)), ...(exports === undefined ? {} : { exports }) }), started.commande, ...started.args] };
}

function inSeatbelt(setup: CommandLine, filesystem: ReturnType<typeof localFilesystem>): CommandLine {
  const writable = [...filesystem.allowWrite, realpathSync.native(tmpdir())];
  const profile = [
    "(version 1)", "(allow default)", "(deny network*)", '(allow network* (remote ip "localhost:*"))', "(deny lsopen)",
    '(deny process-exec (literal "/usr/bin/open") (literal "/usr/bin/osascript"))', "(deny file-write*)", '(allow file-write* (literal "/dev/null"))',
    ...writable.map((_, i) => `(allow file-write* (subpath (param "WRITE${i}")))`), ...filesystem.denyRead.map((_, i) => `(deny file-read* (subpath (param "HIDDEN${i}")))`),
  ].join("\n");
  const places = [...writable.map((place, i) => `WRITE${i}=${place}`), ...filesystem.denyRead.map((place, i) => `HIDDEN${i}=${place}`)];
  return { commande: SEATBELT, args: [...places.flatMap((place) => ["-D", place]), "-p", profile, setup.commande, ...setup.args] };
}
