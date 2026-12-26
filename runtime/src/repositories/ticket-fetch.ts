import type { Git } from "../shared/index.ts";

export type UploadPack = readonly string[];

const SETTINGS = [
  "fetch.fsckObjects=true", "transfer.fsckObjects=true", "core.hooksPath=/dev/null", "core.fsmonitor=false", "fetch.recurseSubmodules=false",
  "gc.auto=0", "maintenance.auto=false", "protocol.allow=never", "protocol.file.allow=always", "uploadpack.allowAnySHA1InWant=false",
];
const quote = (word: string): string => `'${word.replaceAll("'", "'\\''")}'`;
const SAFE_BRANCH = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
export const isSafeBranch = (branch: string): boolean => SAFE_BRANCH.test(branch) && !branch.includes("..") && !branch.endsWith("/") && !branch.endsWith(".lock");

export const ticketRef = (n: number): string => {
  if (!Number.isSafeInteger(n) || n <= 0) throw new Error(`ticket fetch: ${n} is not a ticket number`);
  return `refs/brigade/tickets/${n}`;
};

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
