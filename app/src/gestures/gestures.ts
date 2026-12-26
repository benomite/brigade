// The kitchen's gestures as one command: what an agent, a person's session or the setup runs to read and write tickets and
// deliveries, whatever provider serves the project (docs/seams.md). It speaks Brigade's words — ticket, delivery, label, comment —
// and runs them through the ticket store and the code host of the project; no agent is told a `gh` command.
//
// Usage: `node gestures.ts <owner>/<repo> <ticket|delivery|account> <verb> …` (`.` for the repository of the current folder; USAGE below).
// One line (or a list) says what was done, or why nothing was; the exit code says which: 0 done, 1 refused by the provider, 2 not formed.
import { readFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { clientGitHub, byFetch, type AnswerGitHub } from "../account/board/client.ts";
import { whoIs, whoIsOnGitLab } from "../account/who.ts";
import { SIGN_IN_HINT } from "../account/sign-in-hint.ts";
import { tokenOfGh } from "../account/board/token-gh.ts";
import { tokenOfGlab } from "../account/board/client-gitlab.ts";
import { gitlabClient } from "../code-host/of-project.ts";
import { isGitLabProject, usesGitLab, type Provider } from "../projects/services.ts";
import { clientOfThePriority, sendByFetch, type ClientOfThePriority } from "../priority.ts";
import { NUMBER, wordsOf, type Words } from "./words.ts";
import { contextOfGestures } from "./context.ts";
import { EVENT } from "../../../runtime/src/shared/second/hook-of-the-file.ts";
import { providersFromEnvironment, ticketStoreOf, codeHostOf } from "./providers.ts";
import type { TicketStore, Writer } from "../ticket-store/store.ts";
import type { CodeHost } from "../code-host/host.ts";
type Raw = Record<string, unknown>;
export type World = {
  store: TicketStore<unknown>;
  host: CodeHost<unknown>;
  // The account behind the provider: who it is signed in as (null when nobody), checked once.
  account: () => Promise<string | null>;
  file: (path: string) => string;
  tell: (line: string) => void;
  complain: (line: string) => void;
};

export const USAGE = [
  "usage: gestures.ts <owner>/<repo> ticket read <n> | list [--label L] [--search Q] [--all] | comment <n> --body T | label <n> [--add L]… [--remove L]… | open --title T --body B [--label L]… | close <n> | reopen <n> | ensure-labels <file>",
  "       gestures.ts <owner>/<repo> delivery read <n> | list [--search Q] [--all] | open --head H --base B --title T --body B | comment <n> --body T | close <n> | reopen <n>",
  "       gestures.ts <owner>/<repo> account status | repository",
].join("\n");

const one = (words: Words, option: string): string | undefined => words.options.get(option)?.at(-1);
const messageOf = (answer: AnswerGitHub): string => {
  const data = answer.data;
  const said = typeof data === "object" && data !== null && typeof (data as Raw).message === "string" ? ` — ${(data as Raw).message}` : "";
  return `refused (HTTP ${answer.status})${said}`;
};
const labelsOf = (raw: unknown): string => (Array.isArray(raw) ? raw.map((label) => String(typeof label === "object" && label !== null ? (label as Raw).name : label)).join(", ") : "");
const loginOf = (raw: unknown): string => String(typeof raw === "object" && raw !== null ? ((raw as Raw).login ?? "?") : "?");

function sheet(raw: unknown, comments: Raw[], kind: string): string {
  const ticket = (raw ?? {}) as Raw;
  const lines = [`#${String(ticket.number)} ${String(ticket.title)} [${String(ticket.state)}${ticket.merged_at ? ", merged" : ""}] — ${kind} by ${loginOf(ticket.user)}`, `labels: ${labelsOf(ticket.labels) || "none"}`];
  if (typeof ticket.head === "object" && ticket.head !== null) lines.push(`branch: ${String((ticket.head as Raw).ref)} → ${String((ticket.base as Raw | undefined)?.ref)}`);
  lines.push("", String(ticket.body ?? ""));
  for (const comment of comments) lines.push("", `--- comment by ${loginOf(comment.user)}${typeof comment.author_association === "string" ? ` [${comment.author_association}]` : ""} (${String(comment.created_at)})`, String(comment.body ?? ""));
  return lines.join("\n");
}
// The checks of a commit in one line: what passed, what failed, what is still running.
function checksLine([runs]: [unknown, unknown]): string {
  const list = (Array.isArray((runs as Raw | null)?.check_runs) ? (runs as { check_runs: Raw[] }).check_runs : []);
  const count = (verdict: (run: Raw) => boolean) => list.filter(verdict).length;
  const failed = count((run) => ["failure", "cancelled", "timed_out", "action_required"].includes(String(run.conclusion))), waiting = count((run) => run.status !== "completed");
  return `checks: ${list.length === 0 ? "none" : `${list.length - failed - waiting} passed, ${failed} failed, ${waiting} pending`}`;
}
const lineOf = (raw: Raw): string => `#${String(raw.number)} [${String(raw.state)}] ${String(raw.title)}${labelsOf(raw.labels) === "" ? "" : ` (${labelsOf(raw.labels)})`}`;

// A catalogue of labels: `name<TAB>color<TAB>description`, one per line.
export function catalogOf(text: string): { name: string; color: string; description: string }[] {
  return text.split("\n").map((line) => line.split("\t")).filter(([name]) => (name ?? "") !== "").map(([name = "", color = "", description = ""]) => ({ name, color, description }));
}
const LEGACY_LABEL = { from: "hors-cuisine", to: "served-elsewhere" };

export async function run(args: readonly string[], world: World): Promise<number> {
  const { store, host, tell, complain } = world;
  const [family, verb, ...rest] = args;
  const words = wordsOf(rest);
  const bad = (): number => (complain(USAGE), 2);
  const refuse = (answer: AnswerGitHub): number => (complain(messageOf(answer)), 1);
  const done = (answer: AnswerGitHub, line: string): number => (answer.status >= 200 && answer.status < 300 ? (tell(line), 0) : refuse(answer));
  if (words === null) return bad();
  const { positional } = words;
  const n = positional[0] !== undefined && NUMBER.test(positional[0]) ? Number(positional[0]) : null;
  const nothing = (...options: string[]) => options.every((option) => !words.options.has(option)) && words.flags.size === 0;
  const listing = (...options: string[]) => options.every((option) => !words.options.has(option));
  const need = (...options: string[]) => options.every((option) => words.options.has(option));
  try {
    if (family === "ticket") {
      if (verb === "read" && n !== null && positional.length === 1 && nothing()) {
        const [ticket, comments] = await Promise.all([store.ticket(n), store.allComments(n)]);
        tell(sheet(ticket, comments, "ticket"));
        return 0;
      }
      if (verb === "list" && positional.length === 0 && listing("--body", "--title", "--add", "--remove", "--head", "--base")) {
        const label = one(words, "--label"), search = one(words, "--search");
        const found = search !== undefined || words.flags.has("--all") ? await store.find(`${search ?? ""}${label === undefined ? "" : ` label:"${label}"`}`, words.flags.has("--all")) : (await store.open(label)).filter((ticket) => ticket.pull_request === undefined);
        for (const ticket of found) tell(lineOf(ticket));
        return 0;
      }
      if (verb === "comment" && n !== null && positional.length === 1 && need("--body") && words.options.size === 1) return done(await store.comment(n, one(words, "--body") ?? ""), `commented on #${n}`);
      if (verb === "label" && n !== null && positional.length === 1 && (need("--add") || need("--remove")) && nothing("--body", "--title", "--label", "--search", "--head", "--base")) {
        for (const label of words.options.get("--add") ?? []) { const answer = await store.label(n, label); if (answer.status >= 300) return refuse(answer); }
        for (const label of words.options.get("--remove") ?? []) { const answer = await store.unlabel(n, label); if (answer.status >= 300 && answer.status !== 404) return refuse(answer); }
        tell(`labels of #${n} changed`);
        return 0;
      }
      if (verb === "open" && positional.length === 0 && need("--title", "--body") && nothing("--add", "--remove", "--search", "--head", "--base")) {
        const answer = await store.create(one(words, "--title") ?? "", one(words, "--body") ?? "", words.options.get("--label") ?? []);
        const made = (answer.data ?? {}) as Raw;
        return done(answer, `opened #${String(made.number)} ${String(made.html_url ?? "")}`.trim());
      }
      if ((verb === "close" || verb === "reopen") && n !== null && positional.length === 1 && nothing()) return done(await store.setState(n, verb === "close" ? "closed" : "open"), `#${n} ${verb === "close" ? "closed" : "reopened"}`);
      if (verb === "ensure-labels" && positional.length === 1 && nothing()) {
        const catalogue = catalogOf(world.file(positional[0] ?? ""));
        const names = new Set((await store.labels()).map((label) => String(label.name)));
        if (names.has(LEGACY_LABEL.from) && !names.has(LEGACY_LABEL.to)) { const answer = await store.renameLabel(LEGACY_LABEL.from, LEGACY_LABEL.to); if (answer.status >= 300) return refuse(answer); }
        for (const { name, color, description } of catalogue) {
          const answer = await store.ensureLabel(name, color, description);
          if (answer.status >= 300) return refuse(answer);
          complain(`label ${name}`);
        }
        tell(`${catalogue.length} labels in place`);
        return 0;
      }
      return bad();
    }
    if (family === "delivery") {
      if (verb === "read" && n !== null && positional.length === 1 && nothing()) {
        const [delivery, comments] = await Promise.all([host.pull(n), store.allComments(n)]);
        tell(sheet(delivery, comments, "delivery"));
        const sha = (((delivery as Raw).head ?? {}) as Raw).sha;
        if (typeof sha === "string") tell(`\n${checksLine(await host.checks(sha))}`);
        return 0;
      }
      if (verb === "list" && positional.length === 0 && listing("--body", "--title", "--label", "--add", "--remove", "--head", "--base")) {
        const search = one(words, "--search");
        const found = search !== undefined || words.flags.has("--all") ? await host.findPulls(search ?? "", words.flags.has("--all")) : await host.openPulls();
        for (const delivery of found) tell(lineOf(delivery));
        return 0;
      }
      if (verb === "open" && positional.length === 0 && need("--head", "--base", "--title", "--body") && nothing("--label", "--add", "--remove", "--search")) {
        const head = one(words, "--head") ?? "";
        // Convergent: a delivery already open from this branch is the answer.
        const existing = (await host.openPulls()).find((delivery) => ((delivery.head ?? {}) as Raw).ref === head);
        if (existing !== undefined) return (tell(`already open: #${String(existing.number)} ${String(existing.html_url ?? "")}`.trim()), 0);
        const answer = await host.openPull({ head, base: one(words, "--base"), title: one(words, "--title"), body: one(words, "--body") });
        const made = (answer.data ?? {}) as Raw;
        return done(answer, `opened #${String(made.number)} ${String(made.html_url ?? "")}`.trim());
      }
      if (verb === "comment" && n !== null && positional.length === 1 && need("--body") && words.options.size === 1) return done(await store.comment(n, one(words, "--body") ?? ""), `commented on #${n}`);
      if ((verb === "close" || verb === "reopen") && n !== null && positional.length === 1 && nothing()) return done(await host.setPullState(n, verb === "close" ? "closed" : "open"), `#${n} ${verb === "close" ? "closed" : "reopened"}`);
      return bad();
    }
    if (family === "account" && positional.length === 0 && nothing()) {
      if (verb === "status") {
        const who = await world.account();
        if (who === null) return (complain(`not signed in: ${SIGN_IN_HINT}`), 1);
        tell(`signed in as ${who}`);
        return 0;
      }
      if (verb === "repository") {
        const repository = (await host.repository()) as Raw;
        tell(`${String(repository.full_name)} — base ${String(repository.default_branch)}, ${repository.private === true ? "private" : "public"}, you can ${((repository.permissions ?? {}) as Raw).push === true ? "write" : "only read"}`);
        return 0;
      }
    }
    return bad();
  } catch (error) {
    complain(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

// The repository of the current folder: `origin`'s `owner/repo` — on gitlab.com, its whole path, `group/subgroup/project`.
export function pathOfOrigin(origin: string): string | null {
  const gitlab = /^(?:https?:\/\/(?:[^@/]+@)?|ssh:\/\/(?:[^@/]+@)?|[^@/]+@)gitlab\.com[:/](.+?)(?:\.git)?\/?$/i.exec(origin.trim())?.[1];
  if (gitlab !== undefined) return isGitLabProject(gitlab) ? gitlab : null;
  return /[:/]([^/:]+\/[^/]+?)(?:\.git)?\s*$/.exec(origin)?.[1] ?? null;
}
function repositoryHere(): Promise<string | null> {
  return new Promise((resolve) => execFile("git", ["remote", "get-url", "origin"], { windowsHide: true }, (error, out) => resolve(error === null ? pathOfOrigin(out) : null)));
}

if (import.meta.main) {
  const [target = "", ...args] = process.argv.slice(2);
  // The start-of-session hook: the command's exact form, always exit 0 (a hook never blocks the session).
  if (target === "context") {
    try { process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: EVENT, additionalContext: contextOfGestures(args[0] ?? "", process.execPath, import.meta.filename) } })}\n`); } catch {}
    process.exit(0);
  }
  const providers = providersFromEnvironment(process.env);
  if ("refus" in providers) {
    console.error(providers.refus);
    process.exit(2);
  }
  const onGitLab = usesGitLab(providers);
  const shaped = (path: string) => (onGitLab ? isGitLabProject(path) : /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9._-]+$/.test(path));
  const repository = target === "." ? await repositoryHere() : shaped(target) ? target : null;
  if (repository === null) {
    console.error(target === "." ? "this folder has no `origin` remote" : USAGE);
    process.exit(2);
  }
  // The tickets' project when the tickets are not where the code is (a mixed project): the session says it, the code host keeps `repository`.
  const ticketsRepository = process.env.BRIGADE_TICKET_REPOSITORY?.trim() || repository;
  if (ticketsRepository !== repository && !shaped(ticketsRepository)) {
    console.error(`BRIGADE_TICKET_REPOSITORY is not a project path: ${ticketsRepository}`);
    process.exit(2);
  }
  const token = tokenOfGh({ gh: process.env.BRIGADE_GH_BIN || "gh", delaiMs: 10_000 });
  const client: ClientOfThePriority = clientOfThePriority({ jeton: token, appeler: clientGitHub({ jeton: token, envoyer: byFetch() }), envoyer: sendByFetch() });
  // gitlab.com: the computer's `glab` token (`GITLAB_TOKEN` first), the same answers as GitHub's — a status and its data.
  const tokenOfGitLab = tokenOfGlab({ glab: process.env.BRIGADE_GLAB_BIN || "glab", delaiMs: 10_000 });
  const gitlab = gitlabClient({ token: tokenOfGitLab });
  const readerOf = (provider: Provider) => async (path: string): Promise<unknown> => {
    const answer = await (provider === "gitlab" ? gitlab.lire(path) : client.lire(path));
    if (answer.status >= 300) throw new Error(messageOf(answer));
    return answer.data;
  };
  const writerOf = (provider: Provider): Writer => (provider === "gitlab" ? gitlab.ecrire : client.ecrire);
  const accounts = (): Promise<string | null> =>
    Promise.all([...new Set([providers.ticketStore, providers.codeHost])].map(async (provider) => (provider === "gitlab" ? whoIsOnGitLab(tokenOfGitLab, gitlab.lire) : whoIs(token, client.lire)))).then((who) => (who.includes(null) ? null : [...new Set(who)].join(" and ")));
  process.exitCode = await run(args, {
    store: ticketStoreOf(providers.ticketStore, ticketsRepository, readerOf(providers.ticketStore), writerOf(providers.ticketStore)),
    host: codeHostOf(providers.codeHost, repository, readerOf(providers.codeHost), writerOf(providers.codeHost)),
    account: accounts,
    file: (path) => readFileSync(path, "utf8"),
    tell: (line) => console.log(line),
    complain: (line) => console.error(line),
  });
}
