// Le dépôt de démonstration : le premier ticket servi d'un nouveau venu se fait sur `<login>/brigade-demo`, que l'app
// crée sur son compte GitHub, déjà préparé (content.ts), avec un seul ticket que le cook fait en quelques minutes.
// Chaque étape converge : un dépôt déjà là est repris, jamais recréé, et son ticket de démo est rouvert ou
// remplacé s'il a été servi. Ne lève pas : un échec est un état, avec sa cause et une phrase qui dit quoi faire.
// Le projet entre ensuite dans le fichier des projets comme tout projet (first-launch.ts, `ajouter`).
import { execFile } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { BASE, CONTENT, DEMO_BODY, DEMO_LABELS, DEMO_TITLE, MARKER } from "./content.ts";

export const NAME = "brigade-demo";
export type Result = { code: number; stdout: string; stderr: string };
export type Run = (command: "gh" | "git", args: string[], options?: { cwd?: string }) => Promise<Result>;
export type CauseOfDemo = "gh-missing" | "sign-in-required" | "network" | "name-taken" | "access-denied" | "unknown";
export type Demo =
  | { state: "ready"; project: string; repository: string; base: string; reused: boolean; issue: { url: string; opened: boolean } }
  | { state: "failed"; project: string; repository: string; cause: CauseOfDemo; reason: string; detail?: string };

const LABELS = join(import.meta.dirname, "..", "setup", "labels.tsv");
const FAILURES: Array<[RegExp, CauseOfDemo]> = [
  [/executable file not found|ENOENT|command not found/i, "gh-missing"],
  [/gh auth login|not logged in|authentication required|bad credentials|http 401|could not read (username|password)|terminal prompts disabled/i, "sign-in-required"],
  [/could not resolve host|failed to connect|connection (timed out|refused|reset)|network is unreachable|i\/o timeout|no such host|EAI_AGAIN|ENOTFOUND|dial tcp/i, "network"],
  [/http 403|permission|must have admin|resource not accessible|saml|single sign-on|scope|http 404/i, "access-denied"],
];
const SENTENCES: Record<CauseOfDemo, string> = {
  "gh-missing": "The GitHub tool (gh) is not installed on this computer: install it from cli.github.com, then try the demo again.",
  "sign-in-required": "You are not signed in to GitHub on this computer: sign in (gh auth login), then try the demo again.",
  network: "GitHub cannot be reached: check your internet connection, then try the demo again.",
  "name-taken": "",
  "access-denied": "GitHub refused to create the demo on your account: sign in with an account that can create repositories (gh auth login), then try the demo again.",
  unknown: "The demo could not be set up: try again in a moment.",
};

const run: Run = (command, args, options) =>
  new Promise((render) =>
    execFile(process.env[command === "gh" ? "BRIGADE_GH_BIN" : "BRIGADE_GIT_BIN"] || command, args, { cwd: options?.cwd, timeout: 120_000, encoding: "utf8", windowsHide: true }, (error, stdout, stderr) =>
      render({ code: error === null ? 0 : typeof error.code === "number" ? error.code : 1, stdout: String(stdout), stderr: error !== null && typeof error.code !== "number" ? `${error.message} ${stderr}` : String(stderr) }),
    ),
  );

const failedOf = (repository: string, result: Result): Demo => {
  const said = `${result.stderr} ${result.stdout}`.trim();
  const cause = FAILURES.find(([pattern]) => pattern.test(said))?.[1] ?? "unknown";
  return { state: "failed", project: NAME, repository, cause, reason: SENTENCES[cause], detail: said.slice(0, 2000) };
};

// Public ou privé : privé. Le dépôt est celui d'un nouveau venu qui essaie ; rien n'y est à montrer, et un dépôt
// public à son nom serait une publication qu'il n'a pas décidée. La cuisine sert un dépôt privé comme un public.
const VISIBILITY = "--private";

// Pose le contenu dans un dossier neuf, le commite et le pousse sur `main` du dépôt (vide).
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
    for (const step of [
      ["init", "-q", "-b", BASE],
      ["add", "-A"],
      // Le bit exécutable est noté même là où le système de fichiers ne le garde pas (Windows).
      ["update-index", "--chmod=+x", ".claude/brigade/gates.sh", ".claude/brigade/worktree-setup.sh"],
      ["commit", "-q", "-m", "Brigade demo"],
      ["-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential", "push", "-q", `https://github.com/${repository}.git`, `HEAD:${BASE}`],
    ]) {
      const done = await git(...step);
      if (done.code !== 0) return done;
    }
    return { code: 0, stdout: "", stderr: "" };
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

  // 1. Le dépôt : repris s'il porte la marque de la démo, rempli s'il est vide, refusé s'il est à autre chose.
  let reused = false;
  const seen = await gh("repo", "view", repository, "--json", "isEmpty");
  if (seen.code === 0) {
    let empty = false;
    try {
      empty = (JSON.parse(seen.stdout) as { isEmpty?: boolean }).isEmpty === true;
    } catch {
      return failedOf(repository, seen);
    }
    if (empty) {
      const pushed = await pushContent(repository, runner);
      if (pushed.code !== 0) return failedOf(repository, pushed);
    } else {
      const mark = await gh("api", `repos/${repository}/contents/${MARKER}`, "--silent");
      if (mark.code !== 0) {
        return { state: "failed", project: NAME, repository, cause: "name-taken", reason: `You already have a repository named ${NAME} that is not the Brigade demo: rename or delete it on GitHub, then try the demo again.` };
      }
      reused = true;
    }
  } else if (/could not resolve to a repository|http 404|not found/i.test(seen.stderr)) {
    const created = await gh("repo", "create", repository, VISIBILITY, "--description", "The Brigade demo: one ticket to see a cook at work");
    if (created.code !== 0) return failedOf(repository, created);
    const pushed = await pushContent(repository, runner);
    if (pushed.code !== 0) return failedOf(repository, pushed);
  } else {
    return failedOf(repository, seen);
  }

  // 2. Les labels du rail : le catalogue de la préparation, créé ou corrigé.
  for (const line of readFileSync(LABELS, "utf8").split("\n")) {
    const [name, color, description] = line.split("\t");
    if (!name) continue;
    const done = await gh("label", "create", name, "--repo", repository, "--color", color ?? "", "--description", description ?? "", "--force");
    if (done.code !== 0) return failedOf(repository, done);
  }

  // 3. Le ticket de démo : celui qui est ouvert est repris ; un fermé que personne n'a servi est rouvert ; servi
  // (une PR du dépôt a été fusionnée), un neuf est ouvert.
  const listed = await gh("issue", "list", "--repo", repository, "--state", "all", "--limit", "100", "--json", "number,state,url,title");
  if (listed.code !== 0) return failedOf(repository, listed);
  let known: Issue[];
  try {
    known = (JSON.parse(listed.stdout) as Issue[]).filter((issue) => issue.title === DEMO_TITLE);
  } catch {
    return failedOf(repository, listed);
  }
  const open = known.find((issue) => issue.state.toUpperCase() === "OPEN");
  if (open !== undefined) return { state: "ready", project: NAME, repository, base: BASE, reused, issue: { url: open.url, opened: false } };
  const merged = await gh("pr", "list", "--repo", repository, "--state", "merged", "--limit", "1", "--json", "number");
  if (merged.code !== 0) return failedOf(repository, merged);
  const served = (JSON.parse(merged.stdout || "[]") as unknown[]).length > 0;
  const old = known[0];
  if (old !== undefined && !served) {
    const reopened = await gh("issue", "reopen", String(old.number), "--repo", repository);
    if (reopened.code !== 0) return failedOf(repository, reopened);
    const labelled = await gh("issue", "edit", String(old.number), "--repo", repository, ...DEMO_LABELS.flatMap((label) => ["--add-label", label]));
    if (labelled.code !== 0) return failedOf(repository, labelled);
    return { state: "ready", project: NAME, repository, base: BASE, reused, issue: { url: old.url, opened: false } };
  }
  const opened = await gh("issue", "create", "--repo", repository, "--title", DEMO_TITLE, "--body", DEMO_BODY, ...DEMO_LABELS.flatMap((label) => ["--label", label]));
  if (opened.code !== 0) return failedOf(repository, opened);
  return { state: "ready", project: NAME, repository, base: BASE, reused, issue: { url: opened.stdout.trim().split("\n").pop() ?? "", opened: true } };
}
