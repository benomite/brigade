// A git error at the end of a cook is not "nothing delivered" (#5000): a worktree git cannot read (its `.git/worktrees/<name>`
// entry is gone, say) says nothing about the cook's work. The cook is not blamed, no try is counted, no cook is launched into
// the folder, and the branch and the folder stay as they are; the ticket is parked for the supervisor with git's own message.
import { LABELS, type Issue } from "./kitchen/decide.ts";
import type { Gestures } from "./kitchen/github.ts";
import type { Git } from "./kitchen/kitchen.ts";

// What a worktree holds at the end of a cook: the commits ahead of `base` (what the cook left uncommitted is committed first), or why git cannot say.
export async function inspectWorktree(git: Git, wt: string, base: string, issue: number): Promise<{ ahead: number } | { unreadable: string }> {
  try {
    if ((await git(wt, ["status", "--porcelain"])).trim() !== "") {
      await git(wt, ["add", "-A"]);
      await git(wt, ["commit", "--quiet", "--no-verify", "-m", `#${issue} — work left uncommitted by the cook`]).catch(() => "");
    }
    return { ahead: Number((await git(wt, ["rev-list", "--count", `${base}..HEAD`])).trim()) };
  } catch (error) {
    return { unreadable: (error as Error).message };
  }
}

// The comment first: a ticket seen parked always says why.
export async function parkUnreadable(act: Gestures, issue: Issue, wt: string, why: string, mask: (raw: string) => string, log: (line: string) => void) {
  await act.comment(issue.number, `Parked for the supervisor: the worktree ${wt} cannot be read by git, so what its cook delivered is unknown. No try is counted, no cook is sent into it, and its branch and folder are kept as they are. Git said: ${mask(why).slice(0, 600)}`);
  await act.labels(issue.number, [LABELS.parked], [LABELS.inPass, LABELS.taken]);
  log(`#${issue.number} parked — its worktree cannot be read: ${mask(why).slice(0, 200)}`);
}
