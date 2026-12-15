// Sign this computer in to gitlab.com from a button, as connection-github.ts does for GitHub: `glab auth login --web`, by the `glab`
// of this computer, in the browser — no token typed. The scopes are the adapters' (API, read/write repository). Nothing here runs
// unless the chef picks GitLab: the GitHub sign-in never goes through this file.
//
// One login at a time: a second click while the first waits for the chef returns the same page. The login is stopped after a guard.
import { execFile, spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export type ConnectedToGitLab = { connecte: true; compte?: string | null };
export type RefusalOfGitLab = { refus: string; detail?: string; nouvelEssai?: true };
// `page`: the gitlab.com page `glab` opened (or asks to open); the chef accepts brigade there.
export type StartOfGitLab = { page: string } | ConnectedToGitLab | RefusalOfGitLab;
export type EndOfGitLab = ConnectedToGitLab | RefusalOfGitLab;

export type OptionsOfGitLab = {
  glab: string;
  env: Record<string, string | undefined>;
  open: (address: string) => unknown;
  after: (end: EndOfGitLab) => void;
  guardMs?: number;
  readMs?: number;
};

const GUARD_MS = 15 * 60_000;
const READ_MS = 8_000;
const DETAIL_MAX = 2_000;
const COLORS = /\x1b\[[0-9;]*m/g;
const PAGE = /https:\/\/gitlab\.com\/\S+/i;
export const GITLAB_SCOPES = "api,read_repository,write_repository";

export const signInToGitLab = (glab: string): string[] => [glab, "auth", "login", "--hostname", "gitlab.com", "--web", "--git-protocol", "https"];

const UNANSWERED = /HTTP 5\d\d|bad gateway|service unavailable|gateway time-?out|internal server error/i;
const UNREACHABLE = /error connecting|could not resolve|no such host|dial tcp|network is unreachable|connection refused|connection reset|i\/o timeout|TLS handshake|EAI_AGAIN|ENOTFOUND|ECONNREFUSED/i;
const DECLINED = /access_denied|access denied|denied|cancel|declined|refused|expired|HTTP 40[13]|401 Unauthorized/i;
export function explainGitLabSignInFailure(said: string, signal?: string | null): Pick<RefusalOfGitLab, "refus" | "nouvelEssai"> {
  if (UNANSWERED.test(said)) return { refus: "GitLab is not answering right now. Try again in a minute.", nouvelEssai: true };
  if (UNREACHABLE.test(said)) return { refus: "GitLab cannot be reached from this computer. Check its network connection, then try again.", nouvelEssai: true };
  if (DECLINED.test(said)) return { refus: "GitLab sign-in was refused or cancelled. Try again, and accept it on the GitLab page.", nouvelEssai: true };
  if (signal != null) return { refus: "The GitLab sign-in was stopped before it finished. Try again.", nouvelEssai: true };
  return { refus: "GitLab sign-in did not work. Try again.", nouvelEssai: true };
}

export function holdConnectionGitLab(options: OptionsOfGitLab): () => Promise<StartOfGitLab> {
  let inProgress: Promise<StartOfGitLab> | undefined;
  return () => {
    if (inProgress !== undefined) return inProgress;
    const [glab = options.glab, ...args] = signInToGitLab(options.glab);
    inProgress = new Promise<StartOfGitLab>((resolve) => {
      let output = "";
      let start: StartOfGitLab | undefined;
      const begin = (rendered: StartOfGitLab) => {
        if (start !== undefined) return;
        start = rendered;
        resolve(rendered);
      };
      const child = spawn(glab, args, { windowsHide: true, env: { ...options.env, NO_COLOR: "1" }, stdio: ["pipe", "pipe", "pipe"] });
      const guard = setTimeout(() => child.kill(), options.guardMs ?? GUARD_MS);
      child.stdin.on("error", () => undefined);
      const reading = setTimeout(() => {
        if (start !== undefined) return;
        inProgress = undefined;
        begin({ refus: "GitLab sign-in did not show a page the app could read, so it was stopped.", detail: output.trim().slice(-DETAIL_MAX) || "glab said nothing." });
        child.kill();
      }, options.readMs ?? READ_MS);
      const read = (piece: Buffer) => {
        output = `${output}${piece.toString().replace(COLORS, "")}`.slice(-16_384);
        if (start !== undefined) return;
        const page = PAGE.exec(output)?.[0];
        if (page === undefined) return;
        clearTimeout(reading);
        void Promise.resolve(options.open(page)).catch(() => undefined);
        begin({ page });
      };
      child.stdout.on("data", read);
      child.stderr.on("data", read);
      child.once("error", (error: NodeJS.ErrnoException) => {
        clearTimeout(guard);
        clearTimeout(reading);
        inProgress = undefined;
        begin(
          error.code === "ENOENT"
            ? { refus: `The GitLab CLI (\`${glab}\`) is not installed on this computer, so brigade cannot sign you in to GitLab.`, detail: error.message }
            : { refus: `The GitLab sign-in could not be started on this computer: ${error.message}.`, detail: error.message },
        );
      });
      child.once("close", (code, signal) => {
        clearTimeout(guard);
        clearTimeout(reading);
        inProgress = undefined;
        const detail = output.trim().slice(-DETAIL_MAX);
        const end: EndOfGitLab = code === 0 ? { connecte: true } : { ...explainGitLabSignInFailure(output, signal), detail };
        if (start === undefined) return begin(end);
        if ("page" in start) options.after(end);
      });
    });
    return inProgress;
  };
}

// The GitLab account this `glab` holds: `glab api user` answers a JSON with `username`. A `glab` with no account is a step to do,
// not a failure; any other failure says why, in the same shape as GitHub's.
export type AccountGitLab = { login: string } | { nonConnecte: true } | { refus: string; detail?: string; lien?: string };
const SIGNED_OUT = /glab auth login|not logged in|401|unauthorized|no token found|invalid token|expired/i;
const NETWORK = UNREACHABLE;
export function readTheAccountGitLab(options: { glab: string; env: Record<string, string | undefined>; delayMs?: number }): Promise<AccountGitLab> {
  const delayMs = options.delayMs ?? 30_000;
  return new Promise((render) => {
    execFile(options.glab, ["api", "user"], { timeout: delayMs, windowsHide: true, env: { ...options.env, NO_COLOR: "1" } }, (error, output, errors) => {
      let login = "";
      try { login = String((JSON.parse(String(output)) as { username?: unknown }).username ?? ""); } catch {}
      if (error === null && login !== "") return render({ login });
      const said = `${errors}`;
      const detail = said.trim() || (error?.message ?? "glab gave no login");
      if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT") return render({ refus: `The GitLab CLI (\`${options.glab}\`) is not installed on this computer, and brigade reads your GitLab account through it.`, detail, lien: "https://gitlab.com/gitlab-org/cli" });
      if (error?.killed === true) return render({ refus: `GitLab gave no answer within ${Math.round(delayMs / 1000)} s, so your GitLab account could not be read.`, detail });
      if (SIGNED_OUT.test(said) || error === null) return render({ nonConnecte: true });
      if (NETWORK.test(said)) return render({ refus: "GitLab cannot be reached from this computer, so your GitLab account could not be read: check its network connection.", detail });
      if (/rate limit|429/i.test(said)) return render({ refus: "GitLab is limiting this account's calls for now, so your GitLab account could not be read.", detail });
      render({ refus: "GitLab did not say which account this computer is connected to.", detail });
    });
  });
}

// The token the station is given, the way GITHUB's reaches it (the station's GITLAB_TOKEN): the token of this `glab`, read only when
// the chef signed in to GitLab from the app (`signedIn`) — a computer with no GitLab project never asks `glab` anything.
export function tokenOfGlab(options: { glab: string; env?: NodeJS.ProcessEnv; delayMs: number; signedIn: () => boolean }): () => Promise<string | null> {
  return () =>
    new Promise((resolve) => {
      if (!options.signedIn()) return resolve(null);
      execFile(options.glab, ["config", "get", "token", "--host", "gitlab.com"], { windowsHide: true, timeout: options.delayMs, env: { ...(options.env ?? process.env), NO_COLOR: "1" } }, (error, output) => {
        const token = String(output).trim();
        resolve(error === null && token !== "" && !/\s/.test(token) ? token : null);
      });
    });
}

// The mark of a sign-in done from the app: what makes the station's launch read the token.
export const markGitLabSignIn = (file: string): void => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, "gitlab.com\n");
};
export const hasGitLabSignIn = (file: string): boolean => existsSync(file);

export const withTheGitLabToken = (env: NodeJS.ProcessEnv, token: string | null): NodeJS.ProcessEnv => (token === null ? env : { ...env, GITLAB_TOKEN: token });

// git on this computer, for gitlab.com (as git-sign-in.ts does for github.com): git is asked, with no prompt, whether it holds credentials
// for gitlab.com. It does: nothing changes. It does not: `glab`'s credential helper becomes git's for gitlab.com, in the global config.
export type SignInForGitLab = { kept: true } | { setUp: true } | { refus: string; detail?: string };
const NO_PROMPT = { GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "", SSH_ASKPASS: "", SSH_ASKPASS_REQUIRE: "never", GCM_INTERACTIVE: "never", NO_COLOR: "1" };
type Ran = { code: number | string | null; killed: boolean; stdout: string; stderr: string };
const ran = (command: string, args: string[], env: Record<string, string | undefined>, delayMs: number, input?: string) =>
  new Promise<Ran>((render) => {
    const child = execFile(command, args, { env: { ...env, ...NO_PROMPT }, timeout: delayMs, windowsHide: true, encoding: "utf8" }, (error, stdout, stderr) =>
      render({ code: error === null ? 0 : (error.code ?? 1), killed: error?.killed === true, stdout, stderr: error !== null && typeof error.code !== "number" ? `${error.message} ${stderr}` : stderr }),
    );
    child.stdin?.on("error", () => undefined).end(input ?? "");
  });
export async function lendTheGitLabSignInToGit(options: { git: string; glab: string; env: Record<string, string | undefined>; delayMs?: number }): Promise<SignInForGitLab> {
  const delayMs = options.delayMs ?? 30_000;
  const asked = await ran(options.git, ["credential", "fill"], options.env, delayMs, "protocol=https\nhost=gitlab.com\n\n");
  if ((asked.code === 0 && /^password=./m.test(asked.stdout)) || asked.killed) return { kept: true };
  const key = "credential.https://gitlab.com.helper";
  const cleared = await ran(options.git, ["config", "--global", "--replace-all", key, ""], options.env, delayMs);
  const added = cleared.code === 0 ? await ran(options.git, ["config", "--global", "--add", key, `!'${options.glab.replace(/'/g, "'\\''")}' auth git-credential`], options.env, delayMs) : cleared;
  if (added.code === 0) return { setUp: true };
  const detail = `${added.stderr} ${added.stdout}`.trim().slice(0, DETAIL_MAX);
  return { refus: "git on this computer cannot use your GitLab sign-in: choose Sign in to GitLab in the app, then try again", ...(detail === "" ? {} : { detail }) };
}

// The app's wiring, in one call: the channels of the view, the mark of the sign-in, and the env the station is launched with (the token
// of this `glab`, read only once the chef signed in from the app).
export function wireGitLab(app: {
  handle: (channel: string, run: () => unknown) => void;
  open: (address: string) => unknown;
  tell: (channel: string, end: EndOfGitLab) => void;
  relaunch: () => unknown;
  markFile: string;
  env: NodeJS.ProcessEnv;
}): (env: NodeJS.ProcessEnv) => Promise<NodeJS.ProcessEnv> {
  const glab = app.env.BRIGADE_GLAB_BIN || "glab";
  const signedIn = () => { markGitLabSignIn(app.markFile); void app.relaunch(); };
  const hold = holdConnectionGitLab({ glab, env: app.env, open: app.open, after: (end) => { if ("connecte" in end) signedIn(); app.tell("connexionGitLab", end); } });
  app.handle("seConnecterAGitLab", async () => { const start = await hold(); if ("connecte" in start) signedIn(); return start; });
  app.handle("compteGitLab", () => readTheAccountGitLab({ glab, env: app.env }));
  app.handle("preterGitLabAGit", () => lendTheGitLabSignInToGit({ git: app.env.BRIGADE_GIT_BIN || "git", glab, env: app.env }));
  const token = tokenOfGlab({ glab, env: app.env, delayMs: 10_000, signedIn: () => hasGitLabSignIn(app.markFile) });
  return async (env) => withTheGitLabToken(env, await token());
}

// What the view's bridge holds for GitLab; its end arrives by `surConnexionGitLab`.
export type BridgeOfGitLab = {
  seConnecterAGitLab?(): Promise<StartOfGitLab>;
  compteGitLab?(): Promise<AccountGitLab>;
  preterGitLabAGit?(): Promise<SignInForGitLab>;
  surConnexionGitLab?(receive: (end: EndOfGitLab) => void): void;
};
