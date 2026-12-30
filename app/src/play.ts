import { execFile, spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, rmSync, existsSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";

export type Launch = { launched: true; commit: string } | { launched: false; reason: string; commit?: string };
export type PlayedProject = { nom: string; dossier: string; base: string };
export type Player = { launch(project: PlayedProject): Promise<Launch>; lastLaunched(name: string): string | null; committedAt(folder: string, commit: string): Promise<number | null> };
type Step = { program: string; args: string[] };
type Parsed = { step: Step } | { refused: string } | null;

const bindingPattern = (label: string) => new RegExp(`\\*\\*${label}\\*\\*[^\`\\n]*\`([^\`\\n]+)\``, "i");
const PLAY_WORKTREE_PATTERN = "<n>-<slug>";
const GRACE_OF_A_FAST_EXIT_MS = 2000;

export function stepOfBinding(claudeMd: string, label: string): Parsed {
  const text = bindingPattern(label).exec(claudeMd)?.[1]?.trim();
  if (text === undefined || text === "") return null;
  const [program = "", ...args] = text.split(/\s+/);
  const unsafe = [program, ...args].find((token) => /^([/\\]|[A-Za-z]:)/.test(token) || token.split(/[/\\]/).includes(".."));
  return unsafe === undefined ? { step: { program, args } } : { refused: `the ${label} command \`${text}\` is refused: \`${unsafe}\` is absolute or goes up with \`..\`` };
}

export function worktreeOfBinding(claudeMd: string, repository: string): string | null {
  const text = bindingPattern("Worktrees").exec(claudeMd)?.[1];
  if (text === undefined || !text.trim().endsWith(`/${PLAY_WORKTREE_PATTERN}`)) return null;
  const path = text.trim().replace("<parent of the repo>", dirname(repository)).replace(PLAY_WORKTREE_PATTERN, "play");
  return path.includes("<") || !isAbsolute(path) ? null : path;
}

const run = (program: string, args: string[], cwd: string) =>
  new Promise<string>((done, fail) => execFile(program, args, { cwd, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => (error === null ? done(stdout.trim()) : fail(new Error(oneLine(stderr) || error.message)))));
const oneLine = (text: string) => text.trim().split(/\r?\n/).filter(Boolean).at(-1) ?? "";

function readCommits(file: string): Record<string, string> {
  try {
    const raw = (JSON.parse(readFileSync(file, "utf8")) as { projets?: Record<string, { commit?: unknown }> }).projets ?? {};
    return Object.fromEntries(Object.entries(raw).flatMap(([name, { commit }]) => (typeof commit === "string" && commit !== "" ? [[name, commit]] : [])));
  } catch {
    return {};
  }
}

function writeCommits(file: string, commits: Record<string, string>): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.neuf`, `${JSON.stringify({ projets: Object.fromEntries(Object.entries(commits).map(([name, commit]) => [name, { commit }])) }, null, 2)}\n`);
  renameSync(`${file}.neuf`, file);
}

export function playerInFile(options: { file: string; git?: string; graceMs?: number }): Player {
  const git = options.git ?? "git";
  const grace = options.graceMs ?? GRACE_OF_A_FAST_EXIT_MS;
  const running = new Map<string, ChildProcess>();

  const watch = (child: ChildProcess) =>
    new Promise<string | null>((done) => {
      const timer = setTimeout(() => done(null), grace);
      child.once("error", (error) => (clearTimeout(timer), done(`the Play command could not start: ${error.message}`)));
      child.once("exit", (code, signal) => (clearTimeout(timer), done(code === 0 ? null : `the Play command exited with ${code === null ? `signal ${signal}` : `code ${code}`}`)));
    });

  async function replaceWorktree(repository: string, worktree: string, commit: string): Promise<void> {
    await run(git, ["worktree", "prune"], repository);
    if (existsSync(worktree)) await run(git, ["worktree", "remove", "--force", worktree], repository).catch(() => rmSync(worktree, { recursive: true, force: true }));
    mkdirSync(dirname(worktree), { recursive: true });
    await run(git, ["worktree", "add", "--detach", worktree, commit], repository);
  }

  async function launch({ nom, dossier, base }: PlayedProject): Promise<Launch> {
    const commit = await run(git, ["fetch", "--quiet", "origin", base], dossier)
      .catch(() => "")
      .then(() => run(git, ["rev-parse", "--verify", "--quiet", `origin/${base}^{commit}`], dossier).catch(() => run(git, ["rev-parse", "--verify", "--quiet", `${base}^{commit}`], dossier)))
      .catch(() => null);
    if (commit === null) return { launched: false, reason: `the base branch \`${base}\` is not in the project's clone` };
    const failed = (reason: string): Launch => ({ launched: false, reason, commit });
    const claudeMd = await run(git, ["show", `${commit}:CLAUDE.md`], dossier).catch(() => null);
    if (claudeMd === null) return failed(`no CLAUDE.md on \`${base}\``);
    const play = stepOfBinding(claudeMd, "Play");
    if (play === null) return failed("no Play binding in the project's CLAUDE.md");
    if ("refused" in play) return failed(play.refused);
    const setup = stepOfBinding(claudeMd, "Setup worktree");
    if (setup !== null && "refused" in setup) return failed(setup.refused);
    const worktree = worktreeOfBinding(claudeMd, dossier);
    if (worktree === null) return failed("no usable Worktrees binding in the project's CLAUDE.md");

    running.get(nom)?.kill();
    running.delete(nom);
    try {
      await replaceWorktree(dossier, worktree, commit);
    } catch (error) {
      return failed(`the worktree could not be made: ${(error as Error).message}`);
    }
    if (setup !== null) {
      const args = setup.step.args.map((arg) => arg.replace("<n>", "0").replace("<WT>", worktree));
      try {
        await run(resolve(worktree, setup.step.program), args, worktree);
      } catch (error) {
        return failed(`the worktree setup failed: ${(error as Error).message}`);
      }
    }
    const child = spawn(resolve(worktree, play.step.program), play.step.args, { cwd: worktree, stdio: "ignore", detached: true });
    const problem = await watch(child);
    if (problem !== null) return failed(problem);
    child.unref();
    running.set(nom, child);
    writeCommits(options.file, { ...readCommits(options.file), [nom]: commit });
    return { launched: true, commit };
  }

  const committedAt = (folder: string, commit: string) => run(git, ["show", "-s", "--format=%ct", commit], folder).then((seconds) => (Number.isFinite(Number(seconds)) ? Number(seconds) * 1000 : null), () => null);

  return { launch, lastLaunched: (name) => readCommits(options.file)[name] ?? null, committedAt };
}
