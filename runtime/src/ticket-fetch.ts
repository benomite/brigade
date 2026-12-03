// Takes a ticket's work out of its repository (#5217, design: docs/superpowers/specs/2026-12-02-ticket-repos-design.md).
// The ticket repository is untrusted: the clone's git fetches from it as from any foreign repository, and only runs in the clone.
// The side that reads the ticket repository (`upload-pack`) is a program the caller gives, run in the agent sandbox, read-only:
// its configuration, hooks and `uploadpack.*` settings are read there and nowhere else.
import type { Git } from "./worktree-git.ts";

// The command that runs `git upload-pack <ticket repository>` inside the sandbox, as a program and its leading arguments
// (for example `["bwrap", ..., "git", "upload-pack"]`). Git adds the repository's path last.
export type UploadPack = readonly string[];

// Settings given on the command line, which win over every file: every object received is checked, nothing is run, nothing
// but one reference is written, and no submodule is opened.
const SETTINGS = [
  "fetch.fsckObjects=true", "transfer.fsckObjects=true", "core.hooksPath=/dev/null", "core.fsmonitor=false", "fetch.recurseSubmodules=false",
  "gc.auto=0", "maintenance.auto=false", "protocol.allow=never", "protocol.file.allow=always", "uploadpack.allowAnySHA1InWant=false",
];

const quote = (word: string): string => `'${word.replaceAll("'", "'\\''")}'`;
const SAFE_BRANCH = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
export const isSafeBranch = (branch: string): boolean => SAFE_BRANCH.test(branch) && !branch.includes("..") && !branch.endsWith("/") && !branch.endsWith(".lock");

// The reference where the kitchen keeps what it fetched for ticket `n`; no agent and no ticket repository can name it.
export const ticketRef = (n: number): string => {
  if (!Number.isSafeInteger(n) || n <= 0) throw new Error(`ticket fetch: ${n} is not a ticket number`);
  return `refs/brigade/tickets/${n}`;
};

// Fetches `branch` of `repository` (the ticket repository's path) into `clone` as `refs/brigade/tickets/<n>`, and returns the
// commit it now names. `git` is the kitchen's and runs in `clone` only. A refused fetch (a corrupt or malformed object, a branch
// the repository lacks) throws and leaves the clone as it was.
export async function fetchTicket(git: Git, uploadPack: UploadPack, clone: string, repository: string, branch: string, n: number): Promise<string> {
  const ref = ticketRef(n);
  if (!isSafeBranch(branch)) throw new Error(`ticket fetch: ${JSON.stringify(branch)} is not a branch name the kitchen takes`);
  if (uploadPack.length === 0) throw new Error("ticket fetch: no sandboxed upload-pack given");
  if (repository.startsWith("-") || repository.includes("\0")) throw new Error(`ticket fetch: ${JSON.stringify(repository)} is not a repository path`);
  await git(clone, [
    ...SETTINGS.flatMap((setting) => ["-c", setting]),
    "fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "--no-auto-maintenance", "--no-recurse-submodules", "--no-auto-gc",
    `--upload-pack=${uploadPack.map(quote).join(" ")}`,
    "--", repository, `+refs/heads/${branch}:${ref}`,
  ]);
  return (await git(clone, ["rev-parse", "--verify", `${ref}^{commit}`])).trim();
}
