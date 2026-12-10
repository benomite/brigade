// Ce dont un nouveau venu a besoin avant son premier projet : `git`, `gh` connecté à GitHub, `claude` connecté. Un appel
// rend l'état de chacun d'un coup, et pour chaque pièce qui manque son geste — la page où l'installer, ou un geste que
// l'app mène elle-même (`github-sign-in`, `claude-login`). Le login de Claude Code se lance d'ici, sans terminal : `claude
// auth login` ouvre le navigateur, et rend connecté, annulé, ou raté avec sa raison.
import { execFile, spawn } from "node:child_process";
import { readTheAccountGitHub } from "./connection-github.ts";
import { sessionOfClaude } from "./local-copy.ts";

export const PAGE_OF_GIT = "https://git-scm.com/downloads";
export const PAGE_OF_GH = "https://cli.github.com";
export const PAGE_OF_CLAUDE = "https://docs.claude.com/en/docs/claude-code/setup";
export const PAGES_OF_PREREQUISITES: readonly string[] = [PAGE_OF_GIT, PAGE_OF_GH, PAGE_OF_CLAUDE];

// Le geste d'une pièce qui manque : une page à ouvrir, un geste que l'app lance (l'id que la vue appelle), ou les mots de ce qu'il faut faire.
export type ActionOfPrerequisite = { kind: "install"; page: string; label: string } | { kind: "app"; id: "github-sign-in" | "claude-login"; label: string } | { kind: "words"; words: string };
export type StateOfPrerequisite = {
  id: "git" | "gh" | "claude";
  name: string;
  state: "ready" | "missing" | "signed-out" | "unknown";
  // Le compte GitHub connecté, pour `gh`.
  login?: string;
  detail?: string;
  action?: ActionOfPrerequisite;
};
export type Prerequisites = { ready: boolean; items: StateOfPrerequisite[] };

export type OptionsOfPrerequisites = { git: string; gh: string; claude: string; env: NodeJS.ProcessEnv };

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

async function readClaude(claude: string, env: NodeJS.ProcessEnv): Promise<StateOfPrerequisite> {
  const session = await sessionOfClaude(claude, env);
  if (session === "connectee") return { id: "claude", name: "Claude Code", state: "ready" };
  if (session === "introuvable") return { id: "claude", name: "Claude Code", state: "missing", action: installOf(PAGE_OF_CLAUDE, "get Claude Code") };
  return { id: "claude", name: "Claude Code", state: session === "absente" ? "signed-out" : "unknown", action: { kind: "app", id: "claude-login", label: "Log in to Claude" } };
}

export async function checkThePrerequisites(options: OptionsOfPrerequisites): Promise<Prerequisites> {
  const items = await Promise.all([readGit(options.git, options.env), readGh(options.gh, options.env), readClaude(options.claude, options.env)]);
  return { ready: items.every((item) => item.state === "ready"), items };
}

export type ResultOfClaudeLogin = { state: "logged-in" } | { state: "cancelled" } | { state: "failed"; reason: string; detail?: string };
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
