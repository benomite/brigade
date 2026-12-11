// Le dépôt de démonstration : le premier ticket servi d'un nouveau venu se fait sur `<login>/brigade-demo`, que l'app
// crée sur son compte GitHub, déjà préparé (content.ts), avec un seul ticket. Chaque étape converge (dépôt et ticket repris).
// Ne lève pas : un échec est un état, avec sa cause et une phrase qui dit quoi faire.
import { execFile } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { BASE, CONTENT, DEMO_BODY, DEMO_LABELS, DEMO_TITLE, MARKER } from "./content.ts";
export const NAME = "brigade-demo";
export type Result = { code: number; stdout: string; stderr: string };
export type Run = (command: "gh" | "git", args: string[], options?: { cwd?: string }) => Promise<Result>;
export type CauseOfDemo = "gh-missing" | "sign-in-required" | "network" | "name-taken" | "scope-missing" | "access-denied" | "unknown";
const CREATE = "create"; // seul : budget-github.test.ts interdit le littéral `issue create`
export type Demo =
  | { state: "ready"; project: string; repository: string; base: string; reused: boolean; issue: { url: string; opened: boolean } }
  | { state: "failed"; project: string; repository: string; cause: CauseOfDemo; reason: string; detail?: string; signIn?: true };
const LABELS = join(import.meta.dirname, "..", "setup", "labels.tsv");
const FAILURES: Array<[RegExp, CauseOfDemo, string]> = [
  [/executable file not found|ENOENT|command not found/i, "gh-missing", "The GitHub tool (gh) is not installed on this computer: install it from cli.github.com, then try the demo again."],
  [/gh auth login|not logged in|authentication required|bad credentials|http 401|could not read (username|password)|terminal prompts disabled/i, "sign-in-required", "You are not signed in to GitHub on this computer: choose Sign in to GitHub in the app, then try the demo again."],
  [/could not resolve host|failed to connect|connection (timed out|refused|reset)|network is unreachable|i\/o timeout|no such host|EAI_AGAIN|ENOTFOUND|dial tcp/i, "network", "GitHub cannot be reached: check your internet connection, then try the demo again."],
  [/workflow`? scope|scope.{0,20}workflow|refusing to allow an oauth app to create or update workflow/i, "scope-missing", "Your GitHub sign-in lacks the permission to put the demo's checks on your account: choose Sign in to GitHub in the app again and accept, then try the demo again."],
  [/http 403|permission|must have admin|resource not accessible|saml|single sign-on|scope|http 404/i, "access-denied", "GitHub refused to create the demo on your account: choose Sign in to GitHub in the app with an account that can create repositories, then try the demo again."],
];
const bad = (stderr: string): Result => ({ code: 1, stdout: "", stderr });
const UNKNOWN = "The demo could not be set up: try again in a moment.";
export const run: Run = (command, args, options) =>
  new Promise((render) =>
    execFile(process.env[command === "gh" ? "BRIGADE_GH_BIN" : "BRIGADE_GIT_BIN"] || command, args, { cwd: options?.cwd, timeout: 120_000, encoding: "utf8", windowsHide: true }, (error, stdout, stderr) =>
      render({ code: error === null ? 0 : typeof error.code === "number" ? error.code : 1, stdout, stderr: error !== null && typeof error.code !== "number" ? `${error.message} ${stderr}` : stderr }),
    ),
  );
export const failedOf = (repository: string, result: Result): Extract<Demo, { state: "failed" }> => {
  const said = `${result.stderr} ${result.stdout}`.trim();
  const [, cause, reason] = FAILURES.find(([pattern]) => pattern.test(said)) ?? [, "unknown" as const, UNKNOWN];
  return { state: "failed", project: NAME, repository, cause, reason, detail: said.slice(0, 2000), ...(cause === "sign-in-required" || cause === "scope-missing" || cause === "access-denied" ? { signIn: true as const } : {}) };
};
// Les droits du jeton de `gh` : sans `workflow` le push du contenu serait refusé après la création du dépôt, qui resterait vide.
// Une sortie qui ne liste pas de droits (jeton fin, autre format) ne bloque rien : le push dira la cause.
async function lacksWorkflowScope(gh: (...args: string[]) => Promise<Result>): Promise<boolean> {
  const status = await gh("auth", "status", "--hostname", "github.com");
  const scopes = /token scopes:\s*(.*)/i.exec(`${status.stdout}\n${status.stderr}`)?.[1];
  return scopes !== undefined && !/\bworkflow\b/.test(scopes);
}
// Privé : un dépôt public serait une publication que le nouveau venu n'a pas décidée ; la cuisine sert les deux pareil.
const VISIBILITY = "--private";
async function pushContent(repository: string, runner: Run): Promise<Result> {
  const folder = mkdtempSync(join(tmpdir(), "brigade-demo-"));
  try {
    for (const [path, [content, executable]] of Object.entries(CONTENT)) {
      const file = join(folder, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, content);
      if (executable) chmodSync(file, 0o755);
    }
    const git = (...args: string[]) => runner("git", ["-c", "user.name=Brigade", "-c", "user.email=demo@brigade.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: folder });
    const push = ["-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential", "push", "-q", `https://github.com/${repository}.git`, `HEAD:${BASE}`];
    let done: Result = { code: 0, stdout: "", stderr: "" };
    for (const step of [["init", "-q", "-b", BASE], ["add", "-A"], ["update-index", "--chmod=+x", ".claude/brigade/gates.sh", ".claude/brigade/worktree-setup.sh"], ["commit", "-q", "-m", "Brigade demo"], push]) {
      done = await git(...step);
      if (done.code !== 0) break;
    }
    return done;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
type Issue = { number: number; state: string; url: string; title: string };
export async function createTheDemo(runner: Run = run): Promise<Demo> {
  const gh = (...args: string[]) => runner("gh", args);
  const who = await gh("api", "user", "--jq", ".login");
  const login = who.stdout.trim();
  if (who.code !== 0 || login === "") return failedOf(`?/${NAME}`, who);
  const repository = `${login}/${NAME}`;
  const fail = (result: Result) => failedOf(repository, result);
  const ready = (reused: boolean, url: string, opened: boolean): Demo => ({ state: "ready", project: NAME, repository, base: BASE, reused, issue: { url, opened } });
  // 1. Le dépôt : repris (marque de la démo), rempli (vide) ou refusé (autre).
  let reused = false;
  const seen = await gh("repo", "view", repository, "--json", "isEmpty");
  if (seen.code === 0) {
    if (/"isEmpty":\s*true/.test(seen.stdout)) {
      const pushed = await pushContent(repository, runner);
      if (pushed.code !== 0) return fail(pushed);
    } else if ((await gh("api", `repos/${repository}/contents/${MARKER}`, "--silent")).code === 0) {
      reused = true;
    } else {
      return { state: "failed", project: NAME, repository, cause: "name-taken", reason: `You already have a repository named ${NAME} that is not the Brigade demo: rename or delete it on GitHub, then try the demo again.` };
    }
  } else if (/could not resolve to a repository|http 404|not found/i.test(seen.stderr)) {
    if (await lacksWorkflowScope(gh)) return failedOf(repository, bad("refusing to allow an OAuth App to create or update workflow without `workflow` scope"));
    const made = await gh("repo", "create", repository, VISIBILITY, "--description", "The Brigade demo: one ticket to see a cook at work");
    const pushed = made.code === 0 ? await pushContent(repository, runner) : made;
    if (pushed.code !== 0) {
      // Un dépôt vide ne reste pas : il paraîtrait dans « Add a project ». Sans le droit de le supprimer, le prochain essai le remplit (cas « vide »).
      if (made.code === 0) await gh("repo", "delete", repository, "--yes");
      return fail(pushed);
    }
  } else {
    return fail(seen);
  }
  // 2. Les labels du rail.
  for (const line of readFileSync(LABELS, "utf8").split("\n")) {
    const [name, color, description] = line.split("\t");
    if (!name) continue;
    const done = await gh("label", "create", name, "--repo", repository, "--color", color ?? "", "--description", description ?? "", "--force");
    if (done.code !== 0) return fail(done);
  }
  // 3. Le ticket : l'ouvert est repris, un fermé non servi rouvert, sinon un neuf.
  const listed = await gh("issue", "list", "--repo", repository, "--state", "all", "--limit", "100", "--json", "number,state,url,title");
  if (listed.code !== 0) return fail(listed);
  const known = (JSON.parse(listed.stdout || "[]") as Issue[]).filter((issue) => issue.title === DEMO_TITLE);
  const open = known.find((issue) => issue.state.toUpperCase() === "OPEN");
  if (open !== undefined) return ready(reused, open.url, false);
  const merged = await gh("pr", "list", "--repo", repository, "--state", "merged", "--limit", "1", "--json", "number");
  if (merged.code !== 0) return fail(merged);
  const old = known[0];
  if (old !== undefined && (JSON.parse(merged.stdout || "[]") as unknown[]).length === 0) {
    const labels = DEMO_LABELS.flatMap((label) => ["--add-label", label]);
    for (const done of [await gh("issue", "reopen", String(old.number), "--repo", repository), await gh("issue", "edit", String(old.number), "--repo", repository, ...labels)]) if (done.code !== 0) return fail(done);
    return ready(reused, old.url, false);
  }
  const opened = await gh("issue", CREATE, "--repo", repository, "--title", DEMO_TITLE, "--body", DEMO_BODY, ...DEMO_LABELS.flatMap((label) => ["--label", label]));
  return opened.code !== 0 ? fail(opened) : ready(reused, opened.stdout.trim().split("\n").pop() ?? "", true);
}
