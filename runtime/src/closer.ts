// The closer of a project served by the kitchen: once `MERGES_PER_PASS` merges reached the base since the last closing issue, never
// twice within a day and never while one is open, it observes the base (the duplicated passages and dead code to prune, the drift of
// the latest merges) and opens one closing issue. The issue is an ordinary ticket: the manager, cook and pass take it like any other.
// The last one is read back from GitHub, by its mark or its title, so a restart or a second station opens no duplicate. When it
// cannot open one, `reason()` says why in one line: the kitchen logs it and the station publishes it (`en-service`).
// The closer's settings are those of `.claude/brigade/projet.json` on the base: `closer.calibration` (without one, no pass) and
// `closer.maxRemovedLines` (500 by default).
import { inert } from "./chef-approval.ts";
import { candidates, propose, type Candidate } from "./closing/candidates.ts";
import { readMerges, readTexts } from "./closing/reading.ts";
import type { Gestures, Gh } from "./kitchen/github.ts";
import { TRUSTED } from "./shared/trust.ts";
import { LABELS } from "./shared/labels.ts";
import type { Git } from "./worktree-git.ts";

const MERGES_PER_PASS = 20;
const DAY_MS = 24 * 60 * 60 * 1000;
// The closer looks at GitHub and the clone at most this often: a pass is due once a day at most.
const EVERY_MS = 10 * 60_000;
const DEFAULT_REMOVED_LINES = 500;
const PAGES = 3, LAST_PAGE = 5;
const SETTINGS_FILE = ".claude/brigade/projet.json";

type Settings = { calibration: { model: string; effort: string } | null; maxRemovedLines: number };
type Raw = { number: number; title: string; body: string | null; state: "open" | "closed"; created_at: string; author_association: string; labels: Array<{ name: string }>; pull_request?: unknown };
type Closing = { number: number; createdAt: string; open: boolean };

// The same rule as `isClosing` in app/src/team-of-the-box.ts: the closer's mark in the body, or the title `Closing pass on …`.
const isClosing = (issue: Pick<Raw, "title" | "body">) => /<!--\s*brigade:fermeture\b/.test(issue.body ?? "") || /^Closing pass\b/.test(issue.title);
const mark = (sha: string) => `<!-- brigade:fermeture sha=${sha} -->`;
const title = (base: string) => `Closing pass on \`${base}\`: prune dead code and duplicates`;
const num = (n: number) => n.toLocaleString("en-US");
// What the latest merges (most recent first) added and removed over windows of 20, 50 and 100: a window the branch does not fill is said once.
const drift = (merges: Array<{ added: number; removed: number }>) => [20, 50, 100].map((window) => ({ window, own: merges.slice(0, window) })).filter(({ own }, i, all) => own.length > 0 && own.length !== all[i - 1]?.own.length).map(({ own }) => {
  const [added, removed] = [own.reduce((sum, one) => sum + one.added, 0), own.reduce((sum, one) => sum + one.removed, 0)];
  return `- last ${own.length} merges: +${num(added)} / −${num(removed)} (${removed === 0 ? "nothing removed" : `${(added / removed).toLocaleString("en-US", { maximumFractionDigits: 1 })}:1`})`;
});

export async function readCloserSettings(git: Git, clone: string, base: string): Promise<Settings> {
  const none: Settings = { calibration: null, maxRemovedLines: DEFAULT_REMOVED_LINES };
  try {
    const closer = (JSON.parse(await git(clone, ["show", `origin/${base}:${SETTINGS_FILE}`])) as { closer?: { calibration?: { model?: unknown; effort?: unknown }; maxRemovedLines?: unknown } }).closer ?? {};
    const { model, effort } = closer.calibration ?? {};
    const lines = closer.maxRemovedLines;
    return { calibration: typeof model === "string" && typeof effort === "string" ? { model, effort } : null, maxRemovedLines: typeof lines === "number" && Number.isSafeInteger(lines) && lines > 0 ? lines : DEFAULT_REMOVED_LINES };
  } catch {
    return none;
  }
}

// The latest issues of the project, newest first, closed ones included.
async function readIssues(gh: Gh, repo: string): Promise<{ issues: Raw[]; closings: Closing[] }> {
  const issues: Raw[] = [];
  for (let page = 1; page <= LAST_PAGE; page++) {
    const got = (JSON.parse(await gh(["api", `repos/${repo}/issues?state=all&sort=created&direction=desc&per_page=100&page=${page}`])) as Raw[]).filter((one) => one.pull_request === undefined);
    issues.push(...got);
    const found = issues.some((one) => TRUSTED.has(one.author_association) && isClosing(one));
    if (got.length < 100 || (page >= PAGES && found)) break;
  }
  const closings = issues.filter((one) => TRUSTED.has(one.author_association) && isClosing(one)).map((one) => ({ number: one.number, createdAt: one.created_at, open: one.state === "open" })).sort((a, b) => b.number - a.number);
  return { issues, closings };
}

// What the latest merged tickets cost and how often they went through at the first try: from the pull requests' opening to their merge,
// and the tickets that carry no `try:N` label.
async function readTimes(gh: Gh, repo: string, base: string, issues: Raw[]): Promise<string[]> {
  const prs = (JSON.parse(await gh(["api", `repos/${repo}/pulls?state=closed&base=${base}&sort=updated&direction=desc&per_page=100`])) as Array<{ number: number; created_at: string; merged_at: string | null; head: { ref: string } }>)
    .flatMap((pr) => { const ticket = /^cook\/(\d+)-github$/.exec(pr.head.ref)?.[1]; return pr.merged_at === null || ticket === undefined ? [] : [{ ticket: Number(ticket), hours: (Date.parse(pr.merged_at) - Date.parse(pr.created_at)) / 3_600_000 }]; });
  if (prs.length === 0) return ["No merged ticket to measure."];
  const hours = prs.map(({ hours }) => hours).sort((a, b) => a - b);
  const at = (share: number) => (hours[Math.min(hours.length - 1, Math.floor(share * hours.length))] as number).toFixed(1);
  const labels = new Map(issues.map((one) => [one.number, one.labels.map((label) => label.name)]));
  const known = prs.filter(({ ticket }) => labels.has(ticket));
  const first = known.filter(({ ticket }) => !(labels.get(ticket) ?? []).some((label) => /^try:\d+$/.test(label))).length;
  return [
    `Ticket times, from the pull request's opening to its merge, over the last ${prs.length} merged tickets: median ${at(0.5)} h, slowest tenth ${at(0.9)} h, longest ${at(1)} h.`,
    known.length === 0 ? "First-try rate: no ticket of the latest issues to read." : `First-try rate: ${first} of ${known.length} tickets merged with no refusal (${Math.round((100 * first) / known.length)}%).`,
  ];
}

function body({ base, sha, merges, since, times, proposed, left, files, removedLines }: { base: string; sha: string; merges: Array<{ added: number; removed: number }>; since: number; times: string[]; proposed: Candidate[]; left: number; files: string[]; removedLines: number }): string {
  return [
    mark(sha),
    inert([
      "", "## Context", "",
      `The closer's pass over \`${base}\`, opened by the kitchen after ${since} merges since the last one. Goal: remove as much as it safely can, by deleting dead code and factoring duplicated passages into one place, and add nothing else, no feature, no file. A cook that errs adds bad code and the pass catches it; a closer that errs removes good code and the gates still say green. When in doubt, leave it and say why.`,
      "", "## Drift", "", `Lines added / removed by the latest merges of \`${base}\`:`, "", ...drift(merges),
      "", "## Times", "", ...times,
      "", "## Candidates", "", `What the observation spots on \`${sha}\`: candidates, not verdicts (text compared with text; a framework may read an export nobody names).`, "",
      ...proposed.map(({ id, what }) => `- ${id} — ${what}`), ...(left === 0 ? [] : ["", `${left} more are left for a next pass.`]),
      "", "- A dead export (`M…`): delete it with what existed only for it (its test, its doc sentence). Never weaken a test of living code to make a removal pass.",
      "- A duplicate (`D…`): keep one copy, in one of the files below, under a name that says what it does, and have the other place call it. Passages that must evolve on their own are left, saying so.",
      "- Leave what a framework or tool may read by convention (entry points, the API `docs/` names, files loaded by name): search the whole repository for uses, imports or not.",
      "", "## Files", "", ...files.map((file) => `- \`${file}\``),
      "", "## Acceptance criteria", "",
      "- The diff of this ticket removes more lines than it adds.",
      "- Each candidate is deleted, factored, or left with its reason: one line `LEFT <candidate>: <why>` per candidate left.",
      `- No more than ${num(removedLines)} lines removed in all, factorings included: a short and safe pass is better.`,
      "- Only the files above are written, and no file is created.",
      "- The gates and the CI stay green after each gesture: a gesture that turns them red is undone, and its candidate left.",
      "", "---", "", "_Opened by the closer of the kitchen, with no gesture from the chef._",
    ].join("\n")),
  ].join("\n");
}

export type Closer = { run: () => Promise<void>; reason: () => string | null };

export function closerOf(options: { gh: Gh; act: Pick<Gestures, "ensureLabels" | "close">; git: Git; repo: string; clone: string; base: string; now: () => number; log: (line: string) => void; settings?: () => Promise<Settings> }): Closer {
  const { gh, act, git, repo, clone, base, now, log } = options;
  const settings = options.settings ?? (() => readCloserSettings(git, clone, base));
  let calibrated = false, reason: string | null = null, lastRun = Number.NEGATIVE_INFINITY, empty: string | null = null;
  // A project with no closer set is no anomaly: its reason is published, not logged.
  const say = (why: string | null) => {
    if (why !== null && why !== reason && calibrated) log(`closer: no closing issue — ${why}`);
    reason = why;
  };
  async function pass() {
    const { calibration, maxRemovedLines } = await settings();
    calibrated = calibration !== null;
    if (calibration === null) return say(`no calibration: set closer.calibration in ${SETTINGS_FILE}`);
    const { issues, closings } = await readIssues(gh, repo);
    const last = closings[0];
    if (last?.open) return say(`closing issue #${last.number} is still open`);
    if (last !== undefined && now() - Date.parse(last.createdAt) < DAY_MS) return say(`the last closing issue #${last.number} was opened less than 24 h ago`);
    await git(clone, ["fetch", "--quiet", "origin", base]);
    const merges = await readMerges(git, clone, base);
    const since = last === undefined ? Number.NEGATIVE_INFINITY : Date.parse(last.createdAt);
    const count = merges.filter(({ at }) => Date.parse(at) > since).length;
    if (count < MERGES_PER_PASS) return say(`${count} of ${MERGES_PER_PASS} merges since ${last === undefined ? "the start" : `the last closing issue #${last.number}`}`);
    const sha = merges[0]?.sha as string;
    if (sha === empty) return;
    const { proposed, left, files } = propose(candidates(await readTexts(git, clone, sha)));
    if (proposed.length === 0) return (empty = sha), say(`the observation spots neither duplicates nor dead code on \`${base}\` (${sha.slice(0, 7)})`);
    const times = await readTimes(gh, repo, base, issues).catch((error: Error) => [`Times not read: ${error.message}.`]);
    // Read again before writing: another station may have opened one meanwhile.
    if (((await readIssues(gh, repo)).closings[0]?.number ?? null) !== (last?.number ?? null)) return say("another station just opened a closing issue");
    const labels = [LABELS.ready, `model:${calibration.model}`, `effort:${calibration.effort}`];
    await act.ensureLabels(labels);
    // Not through `act.open`: it would make the closer's own mark inert.
    const url = await gh(["issue", "create", "-R", repo, "--title", title(base), "--label", labels.join(","), "--body-file", "-"], body({ base, sha, merges, since: count, times, proposed, left, files, removedLines: maxRemovedLines }));
    const number = Number(url.trim().split("/").pop());
    // Two stations that opened one together: the oldest stays.
    const oldest = (await readIssues(gh, repo)).closings.filter((one) => one.number > (last?.number ?? 0)).at(-1)?.number ?? number;
    if (oldest < number) {
      await act.close(number, "Duplicate: another station opened the closing issue first.", "not planned");
      return say(`another station opened closing issue #${oldest} first`);
    }
    reason = null;
    log(`closer: closing issue #${number} opened — ${count} merges since the last one, ${proposed.length} candidate${proposed.length > 1 ? "s" : ""}`);
  }
  return {
    reason: () => reason,
    run: async () => {
      if (now() - lastRun < EVERY_MS) return;
      lastRun = now();
      // A reading that fails stops neither the kitchen nor the closer: the next look reads again.
      await pass().catch((error: Error) => log(`closer: not run — ${error.message}`));
    },
  };
}
