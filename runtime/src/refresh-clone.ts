// The supervisor reads files in its current directory, the kitchen's clone: a clone nobody
// updated shows the project as it was months ago (#5473). Before each pass the kitchen
// fetches the base and puts the clone's files on `origin/<base>`, detached, so no branch
// a worktree holds is moved. A failure is logged and the pass goes on: its prompt says
// to read `git show origin/<base>:<path>` anyway.
export async function refreshClone(git: (args: string[]) => Promise<string>, base: string, log: (line: string) => void): Promise<void> {
  try {
    await git(["fetch", "--quiet", "origin", base]);
    await git(["checkout", "--quiet", "--force", "--detach", `origin/${base}`]);
    await git(["clean", "--quiet", "-fd"]);
  } catch (error) {
    log(`supervisor: clone not refreshed to origin/${base} — ${(error instanceof Error ? error.message : String(error)).slice(0, 200)}`);
  }
}
