// A project's lock (#5149, plan 2026-12-01-one-station-lock.md, task 2): `refs/brigade/station` on GitHub points to a
// commit that names its holder, a station's random ID or `stopped`. The commit is computed the same way on every machine,
// with no git and no network, so a mark is compared without reading any object. Every change is a push with a lease on
// the exact commit that was read; the reference is never deleted, and a lock that cannot be read is never a free one.
import { createHash } from "node:crypto";
import type { Git } from "../worktree-git.ts";

export const LOCK_REF = "refs/brigade/station";
export const STOPPED = "stopped";
// A station's ID (32 lowercase hex characters) or STOPPED.
export type Holder = string;

const ID = /^[0-9a-f]{32}$/;
const SHA1 = /^[0-9a-f]{40}$/;
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

function contentOf(holder: Holder): string {
  if (holder !== STOPPED && !ID.test(holder)) throw new Error(`the lock's holder must be a station ID or "${STOPPED}", not ${JSON.stringify(holder).slice(0, 80)}`);
  return `tree ${EMPTY_TREE}\nauthor brigade <brigade@localhost> 1000000000 +0000\ncommitter brigade <brigade@localhost> 1000000000 +0000\n\nbrigade station ${holder}\n`;
}

// The commit's SHA-1 for `holder`: what git would write for it. The app uses it too.
export function markOf(holder: Holder): string {
  const content = Buffer.from(contentOf(holder), "utf8");
  return createHash("sha1").update(Buffer.concat([Buffer.from(`commit ${content.length}\0`), content])).digest("hex");
}

// The lock's commit on GitHub, or null if there has never been one. Throws if it cannot tell: an origin that does not
// answer, an answer that cannot be read, a repository that uses SHA-256. A local reference has no say.
export async function readLock(git: Git, clone: string): Promise<string | null> {
  const listed = (await git(clone, ["ls-remote", "origin", "HEAD", LOCK_REF])).split("\n").filter(Boolean).map((line) => line.split("\t"));
  if (listed.some(([sha]) => /^[0-9a-f]{64}$/.test(sha ?? ""))) throw new Error("the repository uses SHA-256 object names: its lock is not supported");
  const found = listed.filter(([, name]) => name === LOCK_REF);
  if (found.length === 0) return null;
  const sha = found[0]?.[0] ?? "";
  if (found.length > 1 || !SHA1.test(sha)) throw new Error(`the lock on GitHub cannot be read (${JSON.stringify(found.map((line) => line.join(" "))).slice(0, 200)})`);
  return sha;
}

// Moves the lock from `from` (null: it has never existed) to `to`'s mark, with a lease on `from`. A refused push reads
// the lock again: "changed" if it is no longer `from` (and is not `to`'s mark), otherwise the error is thrown.
export async function moveLock(git: Git, clone: string, from: string | null, to: Holder): Promise<"moved" | "changed"> {
  const mark = markOf(to);
  // An empty source would delete the reference, and an empty lease would allow a move over any holder.
  if (from !== null && !SHA1.test(from)) throw new Error(`the lock's last reading must be a commit, not ${JSON.stringify(from).slice(0, 80)}`);
  const tree = (await git(clone, ["mktree"], "")).trim();
  const written = (await git(clone, ["hash-object", "-t", "commit", "-w", "--stdin"], contentOf(to))).trim();
  if (tree !== EMPTY_TREE || written !== mark || !SHA1.test(written)) throw new Error(`git wrote the lock's commit as ${written.slice(0, 64)}, not ${mark}: nothing is pushed`);
  try {
    await git(clone, ["push", "--quiet", `--force-with-lease=${LOCK_REF}:${from ?? ""}`, "origin", `${written}:${LOCK_REF}`]);
    return "moved";
  } catch (error) {
    const now = await readLock(git, clone);
    if (now === mark) return "moved";
    if (now !== from) return "changed";
    throw error;
  }
}
