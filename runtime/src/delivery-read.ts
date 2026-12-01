// What a cook delivered, read from its worktree at its end (#5102). Work it left uncommitted is committed first, so it is
// kept, not lost. A git error that keeps the kitchen from telling what was delivered never reads as "nothing delivered":
// the reading says so, and the ticket waits for the supervisor. A command stopped at its time limit is thrown again (#5100).
import { timedOut, type Git } from "./worktree-git.ts";

export type Delivery =
  | { kind: "read"; ahead: number }
  // Work left uncommitted that could not be committed: it is still in the worktree, staged.
  | { kind: "staged" }
  | { kind: "unreadable"; reason: string };

export async function readDelivery(git: Git, wt: string, issue: number, base: string, log: (line: string) => void): Promise<Delivery> {
  try {
    if ((await git(wt, ["status", "--porcelain"])).trim() !== "") {
      await git(wt, ["add", "-A"]);
      await git(wt, ["commit", "--quiet", "--no-verify", "-m", `#${issue} — work left uncommitted by the cook`]).catch((error: Error) => {
        if (timedOut(error)) throw error;
        log(`#${issue} the work its cook left was not committed — ${error.message}`);
      });
      // Still staged: a delivery would leave it out, and its review would then discard it.
      if ((await git(wt, ["diff", "--cached", "--name-only"])).trim() !== "") return { kind: "staged" };
    }
    const ahead = (await git(wt, ["rev-list", "--count", `origin/${base}..HEAD`])).trim();
    if (!/^\d+$/.test(ahead)) throw new Error(`git rev-list --count origin/${base}..HEAD answered "${ahead.slice(0, 80)}", not a count`);
    return { kind: "read", ahead: Number(ahead) };
  } catch (error) {
    if (timedOut(error)) throw error;
    return { kind: "unreadable", reason: (error as Error).message };
  }
}
