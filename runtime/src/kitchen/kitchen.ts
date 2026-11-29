// One turn of a project's kitchen: read what the finished agents left, read
// GitHub, decide, act. The agents judge; this file only does the few
// gestures that stay locked in code: merge, the try count, places, risk zones.
import { execFile } from "../sans-invite.ts";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decide, LABELS, triesOf, TRIES_MAX, unjudged, type Action, type Issue, type PullRequest } from "./decide.ts";
import { branchOf, gestures, mainFacts, readState, ticketText, trustedComments, type Gh } from "./github.ts";
import { applyAgentActions, parseAgentActions, parseVerdict, prompts, type Prompts } from "./agents.ts";
import { baseOf, chefSaidMerge, closeFinishedEpics, closeMergedChild, epicBranch, epicChildOfAction, openFinishedEpics, riskZoneComment, userChangesInBody } from "../epics.ts";
import { allowlistPublisher, KITCHEN_ALLOWLIST } from "../porte-journal.ts";
import { masquerIdentifiants } from "../identifiants.ts";
import { masqueDesSecrets } from "../masque.ts";
import { removeWorktreesOfClosedTickets } from "../station/closed-worktrees.ts";
import { forget, listRuns, startRun, type Finished, type Kind, type Launch } from "./runs.ts";

export type Git = (cwd: string, args: string[]) => Promise<string>;
export const gitCli = (env: NodeJS.ProcessEnv): Git => (cwd, args) =>
  new Promise((resolve, reject) => {
    execFile("git", ["-C", cwd, ...args], { env, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => (error ? reject(new Error(`git ${args[0]}: ${stderr.trim() || error.message}`)) : resolve(stdout)));
  });

export type KitchenOptions = {
  repo: string; base: string; clone: string; worktrees: string; state: string;
  gh: Gh; git: Git;
  // Builds the launch of one agent: `claude` with its calibration, wrapped in the sandbox.
  launch: (kind: Kind, cwd: string, write: boolean, calibration: { model: string; effort: string }, input: string) => Launch;
  places: () => number; passPlaces?: number; riskPaths: () => string[];
  // Who merges an epic's pull request: the pass (auto, the default) or the chef.
  release?: () => "auto" | "chef";
  // The kitchen's own secrets, masked by value in the CI logs it posts, as the relay masks an agent's.
  secrets?: Record<string, string>;
  prompts?: Prompts; supervisorEveryMs?: number; now?: () => number; log: (line: string) => void;
};

const calibrationOf = (labels: readonly string[], fallback: { model: string; effort: string }) => ({
  model: labels.find((label) => label.startsWith("model:"))?.slice(6) ?? fallback.model,
  effort: labels.find((label) => label.startsWith("effort:"))?.slice(7) ?? fallback.effort,
});
const WORKTREE_SWEEP_EVERY_MS = 10 * 60_000, COOK = { model: "sonnet", effort: "medium" }, JUDGE = { model: "opus", effort: "medium" };
const NO_CI_GRACE_MS = 10 * 60_000, NO_CI_TITLE = "Pull requests have no CI: their deliveries wait";
const NO_CI_BODY = "The kitchen's pull requests on this project have no check: it can tell no good delivery from a bad one, so it neither reviews nor merges them, and they wait.\n\nFix: a workflow on `pull_request` that plays the project's tests, with `permissions: contents: read` and no secret. This is the chef's decision: it can cost money on a private repository, and it runs the cooks' code.";
const MIN_REPORT = 40; // under this many characters, a cook's last message is not a report

export function openKitchen(options: KitchenOptions) {
  const { repo, base, gh, git, log } = options;
  const act = gestures(gh, repo);
  const text = prompts(options.prompts);
  const runs = join(options.state, "runs");
  const lastSupervisorFile = join(options.state, "supervisor.last");
  const now = options.now ?? Date.now;
  const worktreeOf = (issue: number) => join(options.worktrees, `${issue}-github`);
  mkdirSync(runs, { recursive: true });
  const maskSecrets = masqueDesSecrets(options.secrets ?? {});
  const mask = (raw: string) => masquerIdentifiants(maskSecrets(raw)).texte;
  const lastSupervisor = () => (existsSync(lastSupervisorFile) ? Number(readFileSync(lastSupervisorFile, "utf8")) || 0 : 0);
  // The failing checks' last log lines, for a cook that has no token to read them.
  async function ciLogs(pr: number): Promise<string> {
    const logs = await act.failedLogs(pr).catch((error: Error) => [{ name: "CI logs", log: `unreadable: ${error.message}` }]);
    return logs.map((one) => `\n\n#### ${one.name}\n\n\`\`\`\`\n${mask(one.log).replaceAll("````", "` ` ` `")}\n\`\`\`\``).join("");
  }

  async function sendBack(issue: Issue, reason: string, counts: boolean, details = "") {
    const tries = triesOf(issue.labels) + (counts ? 1 : 0);
    const old = issue.labels.filter((label) => /^try:\d+$/.test(label));
    if (counts && tries >= TRIES_MAX) {
      await act.labels(issue.number, [LABELS.parked], [LABELS.inPass, LABELS.taken]);
      await act.comment(issue.number, `Parked for the supervisor: refused ${tries} times. Last reason: ${reason}${details}`);
      return log(`#${issue.number} parked for the supervisor after ${tries} tries — ${reason}`);
    }
    const waiting = issue.labels.includes(LABELS.approved) ? [LABELS.parkedChef, LABELS.approved] : [];
    await act.labels(issue.number, counts ? [`try:${tries}`] : [], [LABELS.inPass, LABELS.taken, ...waiting, ...(counts ? old : [])]);
    await act.comment(issue.number, `Sent back to a cook${counts ? ` (try ${tries}/${TRIES_MAX})` : ""}: ${reason}${details}`);
    log(`#${issue.number} sent back — ${reason}`);
  }

  // A child goes to its epic's branch once it exists; an older epic without one still goes to the base.
  let epicBranches: number[] = [];
  const baseFor = (issue: Issue | undefined) => (issue?.epic !== undefined && epicBranches.includes(issue.epic) ? baseOf(issue, base) : base);
  // The worktree of a ticket, on its branch, with the target merged in (a conflict is left to the cook); for a review, exactly the pushed delivery.
  async function prepare(issue: number, target: string, forReview = false, branch = branchOf(issue)): Promise<string> {
    const wt = worktreeOf(issue);
    await git(options.clone, ["fetch", "--quiet", "--prune", "origin"]);
    if (!existsSync(wt)) {
      await git(options.clone, ["worktree", "prune"]);
      // A worktree left elsewhere on this branch (by an older kitchen) would forbid ours.
      const listed = await git(options.clone, ["worktree", "list", "--porcelain"]);
      for (const block of listed.split("\n\n")) {
        const path = /^worktree (.+)$/m.exec(block)?.[1];
        if (path !== undefined && block.split("\n").includes(`branch refs/heads/${branch}`)) await git(options.clone, ["worktree", "remove", "--force", path]).catch(() => "");
      }
      const remote = (await git(options.clone, ["ls-remote", "--heads", "origin", branch])).trim() !== "";
      await git(options.clone, ["worktree", "add", "--force", "-B", branch, wt, remote ? `origin/${branch}` : `origin/${target}`]);
    }
    if (forReview) await git(wt, ["reset", "--hard", "--quiet", `origin/${branch}`]);
    else await git(wt, ["merge", "--no-edit", `origin/${target}`]).catch(() => "");
    return wt;
  }

  async function onCookEnd(run: Finished, issue: Issue | undefined) {
    if (issue === undefined || run.issue === null || run.worktree === null) return;
    const wt = run.worktree;
    // A ticket that must wait for others goes back to the backlog and waits on its own: no try, no question.
    const on = [...(/^DEPENDS:\s*(.+)$/m.exec(run.result)?.[1] ?? "").matchAll(/#(\d+)/g)].map((match) => `#${match[1]}`);
    if (on.length > 0) {
      await act.appendToBody(issue.number, `Depends on ${on.join(", ")} (noted by its cook).`);
      await act.labels(issue.number, [], [LABELS.taken]);
      log(`#${issue.number} waits for ${on.join(", ")}`);
      return;
    }
    const park = /^PARK:\s*(.+)$/m.exec(run.result);
    if (park !== null) {
      await act.labels(issue.number, [LABELS.parkedChef], [LABELS.taken]);
      await act.comment(issue.number, `Parked for the chef by its cook: ${park[1]}`);
      return;
    }
    // Work the cook left uncommitted is kept, not lost.
    if ((await git(wt, ["status", "--porcelain"]).catch(() => "")).trim() !== "") {
      await git(wt, ["add", "-A"]);
      await git(wt, ["commit", "--quiet", "--no-verify", "-m", `#${issue.number} — work left uncommitted by the cook`]).catch(() => "");
    }
    const ahead = (await git(wt, ["rev-list", "--count", `origin/${baseFor(issue)}..HEAD`]).catch(() => "0")).trim();
    // A goal already reached is proved, not delivered: the pass checks the proof, and the ticket closes instead of counting a refusal.
    const done = /^DONE:/m.exec(run.result);
    if (ahead === "0" && done !== null) {
      const proof = mask(run.result.slice(done.index)).trim();
      await act.comment(issue.number, `Already done, according to its cook:\n\n${proof}`);
      await act.labels(issue.number, [LABELS.inPass], [LABELS.taken]);
      startRun(runs, { kind: "pass", issue: issue.number, pr: null, worktree: wt }, options.launch("pass", wt, false, JUDGE, text.pass({ issue: issue.number, base: baseFor(issue), pr: 0, ticket: await ticketText(gh, repo, issue.number), description: proof })));
      return log(`#${issue.number} already done, its proof is in review`);
    }
    if (ahead === "0") return sendBack(issue, `the cook delivered nothing${run.end.erreur ? ` (${run.end.erreur})` : ""}: ${run.result.slice(-600) || "no last words"}`, true);
    try {
      await git(wt, ["push", "--quiet", "--force-with-lease", "origin", `HEAD:refs/heads/${branchOf(issue.number)}`]);
      const report = mask(run.result).trim();
      const unreached = await act.openPr(issue.number, baseFor(issue), issue.title, report.length < MIN_REPORT ? "" : report);
      // A report that does not reach the description is said on the ticket, never left as a silent `Closes #N`.
      const lost = report.length < MIN_REPORT ? `delivered without a report (${report.length} characters): the PR description stays as it is` : unreached;
      if (lost !== "") {
        log(`#${issue.number} ${lost}`);
        await act.comment(issue.number, `The kitchen: ${lost}.`).catch(() => "");
      }
      await act.labels(issue.number, [LABELS.inPass], [LABELS.taken]);
      log(`#${issue.number} delivered`);
    } catch (error) {
      await sendBack(issue, `its delivery could not be pushed: ${(error as Error).message}`, false);
    }
  }

  async function onPassEnd(run: Finished, issue: Issue | undefined, pr: PullRequest | undefined) {
    if (issue === undefined || !issue.labels.includes(LABELS.inPass)) return;
    const verdict = parseVerdict(run.result);
    if (run.pr === null) {
      if (verdict === null || !verdict.merge) return sendBack(issue, `the proof that it is already done was refused: ${verdict === null ? "the pass gave no verdict" : verdict.reason}`, true);
      await act.close(issue.number, "Already done: the pass accepted the proof above.", "completed");
      await act.labels(issue.number, [], [LABELS.inPass]).catch(() => "");
      return log(`#${issue.number} closed, already done`);
    }
    const epic = issue.labels.includes(LABELS.epic);
    const toCook = (reason: string, counts: boolean) => (epic ? epicChildOfAction(act, issue, reason, log) : sendBack(issue, reason, counts));
    if (epic && pr !== undefined) await userChangesInBody(gh, repo, pr.number, run.result).catch((error: Error) => log(`#${issue.number} user changes not added to PR #${pr.number} — ${error.message}`));
    if (verdict === null || !verdict.merge) return toCook(verdict === null ? "the pass gave no verdict" : verdict.reason, true);
    if (pr === undefined) return;
    // The CI read now, not when the pass started: red goes back to a cook, unfinished waits for the next pass.
    if (pr.checks === "failure") return toCook(`the CI is red: ${pr.failing.slice(0, 5).join(", ")}`, true);
    if (unjudged(pr)) return;
    const files = await act.prFiles(pr.number);
    const risky = baseFor(issue) !== base /* risk zones are judged at the epic's PR */ ? [] : files.filter((file) => options.riskPaths().some((zone) => file.startsWith(zone)));
    if ((risky.length > 0 || (epic && options.release?.() === "chef")) && !(await chefSays(issue.number, pr.number))) {
      await act.labels(issue.number, [LABELS.parkedChef, LABELS.approved], [LABELS.inPass]);
      await act.comment(issue.number, `${riskZoneComment(pr.number)}${risky.length > 0 ? `it touches a risk zone (${risky.slice(0, 5).join(", ")})` : "this project's release is the chef's"}: it waits for the chef to merge it.`);
      return;
    }
    await merge(issue, pr.number).catch((error: Error) => toCook(`the merge failed: ${error.message}`, false));
  }

  const chefSays = async (issue: number, pr: number) => chefSaidMerge((await trustedComments(gh, repo, issue)).map((one) => one.body), pr);
  async function merge(issue: Issue, pr: number) {
    await act.merge(pr);
    await act.labels(issue.number, [], [LABELS.inPass, LABELS.approved]).catch(() => "");
    await git(options.clone, ["worktree", "remove", "--force", worktreeOf(issue.number)]).catch(() => "");
    await closeMergedChild(act, issue).catch((error: Error) => log(`#${issue.number} not closed — ${error.message}`));
    log(`#${issue.number} merged (PR #${pr})`);
  }

  async function execute(action: Action, issues: Map<number, Issue>, prs: Map<number, PullRequest>) {
    const issue = "issue" in action ? issues.get(action.issue) : undefined;
    switch (action.kind) {
      case "send-back": {
        const pr = prs.get(action.issue);
        return sendBack(issue as Issue, action.reason, action.counts, pr !== undefined && !pr.conflicting && pr.checks === "failure" ? await ciLogs(pr.number) : "");
      }
      case "epic-child": return epicChildOfAction(act, issues.get(action.epic) as Issue, action.reason, log);
      case "requeue":
        await act.labels(action.issue, [], [LABELS.taken, LABELS.inPass]);
        return log(`#${action.issue} back on the rail — ${action.reason}`);
      case "take": {
        // The chef answered merge on its approved PR: it is merged, with no cook and no new pass.
        const pr = prs.get(action.issue);
        if (pr !== undefined && (await chefSays(action.issue, pr.number))) {
          if (unjudged(pr)) return;
          if (!pr.conflicting && pr.checks !== "failure") {
            const merged = await merge(issue as Issue, pr.number).then(() => true, (error: Error) => (log(`#${action.issue} could not be merged as the chef answered, a cook brings it up to date — ${error.message}`), false));
            if (merged) return;
          }
        }
        if (issue?.labels.includes(LABELS.epic)) return act.labels(action.issue, [LABELS.inPass], [LABELS.approved]);
        await act.labels(action.issue, [LABELS.taken]);
        const wt = await prepare(action.issue, baseFor(issue));
        const input = text.cook({ issue: action.issue, base: baseFor(issue), worktree: wt, ticket: await ticketText(gh, repo, action.issue) });
        startRun(runs, { kind: "cook", issue: action.issue, pr: null, worktree: wt }, options.launch("cook", wt, true, calibrationOf(issue?.labels ?? [], COOK), input));
        return log(`#${action.issue} taken`);
      }
      case "review": {
        const wt = await prepare(action.issue, baseFor(issue), true, issue?.labels.includes(LABELS.epic) ? epicBranch(action.issue) : undefined);
        const input = text.pass({ issue: action.issue, base: baseFor(issue), pr: action.pr, ticket: await ticketText(gh, repo, action.issue), description: await act.prBody(action.pr) });
        startRun(runs, { kind: "pass", issue: action.issue, pr: action.pr, worktree: wt }, options.launch("pass", wt, false, JUDGE, input));
        return log(`#${action.issue} in review (PR #${action.pr})`);
      }
      case "manager": {
        const tickets = await Promise.all(action.issues.map((n) => ticketText(gh, repo, n)));
        startRun(runs, { kind: "manager", issue: null, pr: null, worktree: null, given: action.issues }, options.launch("manager", options.clone, false, JUDGE, text.manager({ tickets })));
        return log(`manager called on ${action.issues.map((n) => `#${n}`).join(", ")}`);
      }
      case "supervisor": {
        writeFileSync(lastSupervisorFile, String(now()));
        const { running } = listRuns(runs);
        startRun(runs, { kind: "supervisor", issue: null, pr: null, worktree: null }, options.launch("supervisor", options.clone, false, JUDGE, text.supervisor({ issues: [...issues.values()], running, now: now(), ...(await mainFacts(gh, repo, base, [...issues.values()])) })));
        return log("supervisor called");
      }
    }
  }

  // A PR with no check once its CI had time to start: the project has none. One issue says so, in the project, while it is open.
  async function warnNoCi(state: { issues: Issue[]; prs: PullRequest[] }) {
    if (!state.prs.some((pr) => pr.checks === "none" && now() - (pr.since ?? now()) > NO_CI_GRACE_MS) || state.issues.some((one) => one.title === NO_CI_TITLE && one.labels.includes(LABELS.parkedChef))) return;
    await act.open(NO_CI_TITLE, NO_CI_BODY, [LABELS.parkedChef]).then((n) => log(`#${n} opened: this project's pull requests have no CI`), (error: Error) => log(`the no-CI issue could not be opened — ${error.message}`));
  }
  const publishAllowlist = allowlistPublisher(join(options.state, KITCHEN_ALLOWLIST), base, (args) => git(options.clone, args), log);
  let labelled = false;
  // A ready ticket that waits says so once, and again only when what it waits for changes.
  let waited = new Map<number, string>();
  const logWaiting = (issues: readonly Issue[]) => {
    const open = new Set(issues.map((one) => one.number));
    const now = new Map<number, string>();
    for (const one of issues) if (one.labels.includes(LABELS.ready) && !one.labels.includes(LABELS.taken) && one.dependsOn.some((n) => open.has(n))) now.set(one.number, one.dependsOn.filter((n) => open.has(n)).map((n) => `#${n}`).join(", "));
    for (const [n, on] of now) if (waited.get(n) !== on) log(`#${n} is ready but waits for ${on}`);
    waited = now;
  };
  async function turn() {
    await publishAllowlist();
    if (!labelled) {
      await act.ensureLabels([LABELS.ready, LABELS.taken, LABELS.inPass, LABELS.parkedChef, LABELS.parked, LABELS.approved, LABELS.epic, "try:1", "try:2"]);
      labelled = true;
    }
    const listed = listRuns(runs);
    let state = await readState(gh, repo);
    epicBranches = state.epicBranches;
    if (listed.finished.length > 0) {
      const issues = new Map(state.issues.map((issue) => [issue.number, issue]));
      const prs = new Map(state.prs.map((pr) => [pr.issue, pr]));
      for (const run of listed.finished) {
        const issue = run.issue === null ? undefined : issues.get(run.issue);
        try {
          if (run.kind === "cook") await onCookEnd(run, issue);
          else if (run.kind === "pass") await onPassEnd(run, issue, run.issue === null ? undefined : prs.get(run.issue));
          else {
            const acted = await applyAgentActions(parseAgentActions(run.result), { act, issues, log, who: run.kind, base });
            // A ticket the manager gave no usable gesture would come back to it every turn: it waits for the chef instead.
            for (const n of (run.given ?? []).filter((one) => !acted.has(one) && issues.has(one))) {
              await act.labels(n, [LABELS.parkedChef]);
              await act.comment(n, `Parked for the chef: the manager gave no usable gesture for it. Its last words: ${run.result.slice(-800) || "none"}`);
              log(`#${n} parked for the chef — the manager gave no usable gesture`);
            }
          }
        } catch (error) {
          log(`${run.name} ended, its outcome could not be applied — ${(error as Error).message}`);
        }
        forget(run);
      }
      state = await readState(gh, repo);
    }
    await warnNoCi(state);
    logWaiting(state.issues);
    await closeFinishedEpics(state.issues, (n) => trustedComments(gh, repo, n), act, log, state.epicBranches);
    await openFinishedEpics(state, { act, git, gh, repo, clone: options.clone, worktrees: options.worktrees, base, log });
    const { running } = listRuns(runs);
    const actions = decide(state.issues, state.prs, {
      places: options.places(),
      passPlaces: options.passPlaces ?? 2,
      running: {
        cooks: running.filter((run) => run.kind === "cook").map((run) => run.issue as number),
        passes: running.filter((run) => run.kind === "pass").map((run) => run.issue as number),
        manager: running.some((run) => run.kind === "manager"),
        supervisor: running.some((run) => run.kind === "supervisor"),
      },
      now: now(),
      lastSupervisor: lastSupervisor(),
      supervisorEveryMs: options.supervisorEveryMs ?? 15 * 60_000,
    });
    const issues = new Map(state.issues.map((issue) => [issue.number, issue]));
    for (const action of actions) {
      try {
        await execute(action, issues, new Map(state.prs.map((pr) => [pr.issue, pr])));
      } catch (error) {
        log(`${action.kind}${"issue" in action ? ` #${action.issue}` : ""} failed — ${(error as Error).message}`);
      }
    }
    await sweepClosedWorktrees(new Set(state.issues.map((one) => one.number))).catch((error: Error) => log(`the worktrees of closed tickets could not be swept — ${error.message}`));
  }

  // A ticket closed, merged or not, has no use for its worktree: the disk must not grow with the kitchen's work (#4658).
  let lastSweep = Number.NEGATIVE_INFINITY;
  async function sweepClosedWorktrees(openTickets: Set<number>) {
    if (now() - lastSweep < WORKTREE_SWEEP_EVERY_MS) return;
    lastSweep = now();
    const busy = new Set(listRuns(runs).running.flatMap((run) => (run.issue === null ? [] : [run.issue])));
    const removed = await removeWorktreesOfClosedTickets({
      dossier: options.worktrees,
      // A ticket in the open list is open; any other is read, and only a ticket read closed loses its worktree.
      ferme: async (ticket) => !openTickets.has(ticket) && (JSON.parse(await gh(["api", `repos/${repo}/issues/${ticket}`])) as { state?: string }).state === "closed",
      enCuisine: (ticket) => busy.has(ticket) || openTickets.has(ticket),
      retirer: async (path) => {
        await git(options.clone, ["worktree", "remove", "--force", path]);
      },
      avertir: log,
    });
    for (const path of removed) log(`worktree ${path} removed: its ticket is closed`);
  }

  return { turn };
}
