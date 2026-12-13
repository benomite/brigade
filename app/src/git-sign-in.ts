// The app's GitHub sign-in, lent to this computer's git: the kitchen fetches and pushes with plain git, and a `gh` signed in
// from the app gives git nothing on its own (`gh auth login` sets git up only when it can ask at a terminal). So before this
// computer's kitchen serves a project, git is asked, without any prompt, whether it already holds credentials for github.com.
// It does: nothing is changed. It does not: `gh auth setup-git` makes `gh` git's helper for github.com, in the global config.
import { execFile } from "node:child_process";

export type SignInForGit = { kept: true } | { setUp: true } | { refus: string; detail?: string };
export type OptionsOfLending = { git: string; gh: string; env: Record<string, string | undefined>; delayMs?: number };

const DELAY_MS = 30_000;
const DETAIL_MAX = 2_000;
// No terminal, no askpass program, no credential manager window: a helper that holds nothing makes git fail at once.
const NO_PROMPT = { GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "", SSH_ASKPASS: "", SSH_ASKPASS_REQUIRE: "never", GCM_INTERACTIVE: "never", GH_PROMPT_DISABLED: "1", NO_COLOR: "1" };
const QUESTION = "protocol=https\nhost=github.com\n\n";

type Ran = { code: number | string | null; killed: boolean; stdout: string; stderr: string };
const ran = (command: string, args: string[], env: Record<string, string | undefined>, delayMs: number, input?: string) =>
  new Promise<Ran>((render) => {
    const child = execFile(command, args, { env: { ...env, ...NO_PROMPT }, timeout: delayMs, windowsHide: true, encoding: "utf8" }, (error, stdout, stderr) =>
      render({ code: error === null ? 0 : (error.code ?? 1), killed: error?.killed === true, stdout, stderr: error !== null && typeof error.code !== "number" ? `${error.message} ${stderr}` : stderr }),
    );
    child.stdin?.on("error", () => undefined).end(input ?? "");
  });

export async function lendTheSignInToGit(options: OptionsOfLending): Promise<SignInForGit> {
  const delayMs = options.delayMs ?? DELAY_MS;
  const asked = await ran(options.git, ["credential", "fill"], options.env, delayMs, QUESTION);
  // A helper that does not answer in time may still be the chef's own: it is left as it is.
  if ((asked.code === 0 && /^password=./m.test(asked.stdout)) || asked.killed) return { kept: true };
  const setUp = await ran(options.gh, ["auth", "setup-git", "--hostname", "github.com"], options.env, delayMs);
  if (setUp.code === 0) return { setUp: true };
  const detail = `${setUp.stderr} ${setUp.stdout}`.trim().slice(0, DETAIL_MAX);
  if (setUp.code === "ENOENT") return { refus: `the GitHub CLI (\`${options.gh}\`) is not installed on this computer, and git gets your GitHub sign-in through it`, detail };
  return { refus: "git on this computer cannot use your GitHub sign-in: choose Sign in to GitHub in the app, then try again", ...(detail === "" ? {} : { detail }) };
}
