// Ce dont un nouveau venu a besoin avant son premier projet : `git`, `gh` connecté à GitHub, `claude` connecté. Un appel
// rend l'état de chacun d'un coup, et pour chaque pièce qui manque son geste — la page où l'installer, ou un geste que
// l'app mène elle-même (`github-sign-in`, `claude-login`). Le login de Claude Code se lance d'ici, sans terminal : `claude
// auth login` ouvre le navigateur, et rend connecté, annulé, ou raté avec sa raison.
import { execFile, spawn } from "node:child_process";
import type { ActionOfPrerequisite, Prerequisites, ResultOfClaudeLogin, StateOfPrerequisite } from "./vue/bridge.d.ts";
import { stateOfGlab } from "./account/glab-state.ts";
import { readTheAccountGitHub } from "./account/connection-github.ts";
import { sessionOfClaude } from "./account/local-copy.ts";
import { prerequisiteOfCodex } from "../../runtime/src/shared/engine/codex-session.ts";

export const PAGE_OF_GIT = "https://git-scm.com/downloads";
export const PAGE_OF_GH = "https://cli.github.com";
export const PAGE_OF_CLAUDE = "https://docs.claude.com/en/docs/claude-code/setup";
export const PAGE_OF_GLAB = "https://gitlab.com/gitlab-org/cli";
export const PAGES_OF_PREREQUISITES: readonly string[] = [PAGE_OF_GIT, PAGE_OF_GH, PAGE_OF_GLAB, PAGE_OF_CLAUDE];
// `glab`: given only when a project keeps its tickets on GitLab; then the GitLab CLI, signed in to gitlab.com, is a prerequisite too.
// `codex`: the station cooks on Codex, which takes the place of Claude Code.
export type OptionsOfPrerequisites = { git: string; gh: string; glab?: string; claude: string; codex?: boolean; env: NodeJS.ProcessEnv };
const installOf = (page: string, label: string): ActionOfPrerequisite => ({ kind: "install", page, label });

function readGit(git: string, env: NodeJS.ProcessEnv): Promise<StateOfPrerequisite> {
  return new Promise((render) => {
    execFile(git, ["--version"], { env, timeout: 30_000, windowsHide: true }, (error) => {
      if (error === null) return render({ id: "git", name: "Git", state: "ready" });
      const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
      render({ id: "git", name: "Git", state: missing ? "missing" : "unknown", detail: error.message, action: installOf(PAGE_OF_GIT, "get Git") });
    });
  });
}

async function readGh(gh: string, env: NodeJS.ProcessEnv): Promise<StateOfPrerequisite> {
  const account = await readTheAccountGitHub({ gh, env });
  if ("login" in account) return { id: "gh", name: "GitHub", state: "ready", login: account.login };
  if ("nonConnecte" in account) return { id: "gh", name: "GitHub", state: "signed-out", action: { kind: "app", id: "github-sign-in", label: "Sign in to GitHub" } };
  // Sans `gh` : sa page. Une autre panne (réseau, limite) : le geste est de réessayer, pas d'installer.
  if (account.lien !== undefined) return { id: "gh", name: "GitHub", state: "missing", detail: account.refus, action: installOf(PAGE_OF_GH, "get the GitHub CLI") };
  return { id: "gh", name: "GitHub", state: "unknown", detail: account.refus, action: { kind: "words", words: account.refus } };
}

async function readGlab(glab: string, env: NodeJS.ProcessEnv): Promise<StateOfPrerequisite> {
  const state = await stateOfGlab(glab, env);
  if (state === "ready") return { id: "glab", name: "GitLab", state };
  if (state === "missing") return { id: "glab", name: "GitLab", state, action: installOf(PAGE_OF_GLAB, "get the GitLab CLI") };
  return { id: "glab", name: "GitLab", state, action: { kind: "words", words: "Sign in to gitlab.com with `glab auth login --hostname gitlab.com`." } };
}

// Before a GitLab card's second starts: why it cannot, with the page to install `glab` or the line to sign in; undefined when `glab` is ready.
export async function refusalWithoutGlab(glab: string, env: NodeJS.ProcessEnv): Promise<string | undefined> {
  const state = await stateOfGlab(glab, env);
  if (state === "ready") return undefined;
  if (state === "missing") return `nothing was sent: this project keeps its tickets on GitLab and the GitLab CLI (\`glab\`) is not installed on this computer: install it from ${PAGE_OF_GLAB}, then sign in.`;
  return "nothing was sent: this project keeps its tickets on GitLab and `glab` is not signed in to gitlab.com: run `glab auth login --hostname gitlab.com`, then send again.";
}

async function readClaude(claude: string, env: NodeJS.ProcessEnv): Promise<StateOfPrerequisite> {
  const session = await sessionOfClaude(claude, env);
  if (session === "connectee") return { id: "claude", name: "Claude Code", state: "ready" };
  if (session === "introuvable") return { id: "claude", name: "Claude Code", state: "missing", action: installOf(PAGE_OF_CLAUDE, "get Claude Code") };
  return { id: "claude", name: "Claude Code", state: session === "absente" ? "signed-out" : "unknown", action: { kind: "app", id: "claude-login", label: "Log in to Claude" } };
}

export async function checkThePrerequisites(options: OptionsOfPrerequisites): Promise<Prerequisites> {
  const items = await Promise.all([readGit(options.git, options.env), readGh(options.gh, options.env), ...(options.glab === undefined ? [] : [readGlab(options.glab, options.env)]), options.codex ? prerequisiteOfCodex(options.env) : readClaude(options.claude, options.env)]);
  return { ready: items.every((item) => item.state === "ready"), items };
}

export type OptionsOfClaudeLogin = { claude: string; env: NodeJS.ProcessEnv; gardeMs?: number };

// Le temps laissé au chef pour finir dans le navigateur : au-delà, le login est arrêté.
const GUARD_MS = 15 * 60_000;
const DETAIL_MAX = 2_000;
const CANCELLED = /cancel|abort|denied/i;
const COLORS = /\x1b\[[0-9;]*m/g;

// Un seul login à la fois : un second clic rend le résultat du premier.
export function holdLoginOfClaude(options: OptionsOfClaudeLogin): () => Promise<ResultOfClaudeLogin> {
  let inProgress: Promise<ResultOfClaudeLogin> | undefined;
  return () => {
    if (inProgress !== undefined) return inProgress;
    const run = new Promise<ResultOfClaudeLogin>((render) => {
      let output = "";
      const child = spawn(options.claude, ["auth", "login"], { windowsHide: true, env: options.env, stdio: ["pipe", "pipe", "pipe"] });
      const guard = setTimeout(() => child.kill(), options.gardeMs ?? GUARD_MS);
      child.stdin.on("error", () => undefined);
      const read = (piece: Buffer) => void (output = `${output}${piece.toString().replace(COLORS, "")}`.slice(-16_384));
      child.stdout.on("data", read);
      child.stderr.on("data", read);
      child.once("error", (error: NodeJS.ErrnoException) => {
        clearTimeout(guard);
        render(
          error.code === "ENOENT"
            ? { state: "failed", reason: `Claude Code (\`${options.claude}\`) is not installed on this computer: install it, then log in.`, detail: error.message }
            : { state: "failed", reason: `The Claude Code login could not be started: ${error.message}.`, detail: error.message },
        );
      });
      child.once("close", (code, signal) => {
        clearTimeout(guard);
        const detail = output.trim().slice(-DETAIL_MAX);
        const said = (detail.split("\n").map((line) => line.trim()).filter((line) => line !== "").at(-1) ?? "").replace(/[.\s]+$/, "");
        if (signal !== null || (code !== 0 && CANCELLED.test(output))) return render({ state: "cancelled" });
        if (code !== 0) return render({ state: "failed", reason: `The Claude Code login did not finish (code ${code})${said === "" ? "" : `: ${said}`}.`, detail });
        // Le login dit avoir fini : le statut confirme, ou la raison dit qu'il ne tient pas.
        void sessionOfClaude(options.claude, options.env).then((session) => render(session === "connectee" ? { state: "logged-in" } : { state: "failed", reason: "The Claude Code login finished, but Claude Code still says it is not logged in on this computer.", detail }));
      });
    }).finally(() => void (inProgress = undefined));
    inProgress = run;
    return run;
  };
}
