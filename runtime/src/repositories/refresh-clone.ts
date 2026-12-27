export async function refreshClone(git: (args: string[]) => Promise<string>, base: string, log: (line: string) => void): Promise<void> {
  try {
    await git(["fetch", "--quiet", "origin", base]);
    await git(["checkout", "--quiet", "--force", "--detach", `origin/${base}`]);
    await git(["clean", "--quiet", "-fd"]);
  } catch (error) {
    log(`supervisor: clone not refreshed to origin/${base} — ${(error instanceof Error ? error.message : String(error)).slice(0, 200)}`);
  }
}
