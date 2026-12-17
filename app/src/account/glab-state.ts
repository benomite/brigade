// The account's gesture for the GitLab CLI: whether `glab` is installed and signed in to gitlab.com.
import { execFile } from "node:child_process";

export function stateOfGlab(glab: string, env: NodeJS.ProcessEnv): Promise<"ready" | "missing" | "signed-out"> {
  return new Promise((render) => {
    execFile(glab, ["auth", "status", "--hostname", "gitlab.com"], { env, timeout: 30_000, windowsHide: true }, (error) => {
      if (error === null) return render("ready");
      render((error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "signed-out");
    });
  });
}
