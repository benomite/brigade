// One turn of a project's kitchen: read what the finished agents left, read
// GitHub, decide, act. The agents judge; this file only does the few
// gestures that stay locked in code: merge, the try count, places, risk zones.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decide, LABELS, redReason, triesOf, TRIES_MAX, unjudged, type Action, type Issue, type PullRequest } from "./decide.ts";
import { branchOf, gestures, mainFacts, readState, ticketText, trustedComments, type Gh } from "./github.ts";
import { applyAgentActions, parseAgentActions, parseVerdict, prompts, type Prompts } from "./agents.ts";
import { keepEpicBranchesGreen } from "../epic-ci.ts";
import { syncEpicBranches } from "../epic-sync.ts";
import { baseOf, closeFinishedEpics, closeMergedChild, epicBranch, epicChildOfAction, openFinishedEpics, userChangesInBody } from "../epics.ts";
import { inert, mergeOrAsk, onChefAnswer, REFUSED, type ChefKitchen } from "../chef-approval.ts";
import { allowlistPublisher, KITCHEN_ALLOWLIST } from "../porte-journal.ts";
import { masquerIdentifiants } from "../identifiants.ts";
import { masqueDesSecrets } from "../masque.ts";
import { removeWorktreesOfClosedTickets } from "../station/closed-worktrees.ts";
import { forget, listRuns, startRun, type Finished, type Kind, type Launch } from "./runs.ts";
import { askAgain } from "../reask.ts";
import { keptDeliveries } from "../kept-deliveries.ts";
import { worktreeRepair } from "../worktree-repair.ts";
import { previousReport } from "../previous-report.ts";
import { noCiWatch } from "../no-ci.ts";
import { notificationFault } from "../notification-fault.ts";
import { ciTries } from "../ci-tries.ts";
import { waitingLog } from "../waiting-log.ts";
import { checkServed, gitCli, type Git } from "../worktree-git.ts";

export { gitCli, type Git };

export type KitchenOptions = {
  repo: string; base: string; clone: string; worktrees: string; state: string;
  gh: Gh; git: Git;
  // Builds the launch of one agent: `claude` with its calibration, wrapped in the sandbox.
  launch: (kind: Kind, cwd: string, write: boolean, calibration: { model: string; effort: string }, input: string, session?: string) => Launch;
  ended?: (cwd: string) => void;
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
const REVIEW_RETRY_MS = 5 * 60_000, BASE_WAIT_MS = 15 * 60_000;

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

  // The tests a ref's CI fails (`null`: its result is missing, unfinished or unreadable). A failing job that names no test counts as one test, unless it is the base's; a part with an empty log (cancelled by `fail-fast`) counts for none (#4935).
  const failingOn = (ref: number | string) => act.failedLogs(ref, Infinity, Infinity).then((logs) => logs.filter((one) => one.log.trim() !== "").flatMap((one) => {
    const named = [...one.log.matchAll(/✖ (.+?) \(\d+(?:\.\d+)?ms\)$/gm)].map((found) => found[1] as string);
    if (named.length === 0 && typeof ref === "string") throw new Error(`no test named in ${one.name}`);
    return named.length > 0 ? named : [one.name];
  })).catch(() => null);
  const waitsFile = join(options.state, "base-waits.json");
  // A red CI read against its base's: the tests only the ticket fails (none: as today), or `null` to wait (no try counted).
  async function againstBase(issue: Issue, pr: PullRequest): Promise<string[] | null> {
    const waits = (existsSync(waitsFile) ? JSON.parse(readFileSync(waitsFile, "utf8")) : {}) as Record<number, { since: number; said: string }>;
    const keep = (entry?: { since: number; said: string }) => writeFileSync(waitsFile, JSON.stringify({ ...waits, [issue.number]: entry }));
    const target = baseFor(issue), theirs = await failingOn(target), ours = (await failingOn(pr.number)) ?? [], wait = waits[issue.number];
    if (theirs === null) return (late => (keep(late ? undefined : { said: "", ...wait, since: wait?.since || now() }), late ? [] : null))(now() - (wait?.since || now()) >= BASE_WAIT_MS);
    if (theirs.length === 0 && wait?.said) {
      // The base is green: the ticket takes it in and its CI runs again, no try counted. A conflict is left to its own turn.
      const branch = issue.labels.includes(LABELS.epic) ? epicBranch(issue.number) : branchOf(issue.number), wt = await prepare(issue.number, target, true, branch);
      await git(wt, ["merge", "--no-edit", `origin/${target}`]).then(() => git(wt, ["push", "--quiet", "origin", `HEAD:refs/heads/${branch}`]), () => git(wt, ["merge", "--abort"]).catch(() => ""));
      return keep(), null;
    }
    const only = ours.filter((name) => !theirs.includes(name));
    if (ours.length === 0 || only.length > 0) return keep(), only;
    if (wait?.said !== ours.join()) await act.comment(issue.number, `The CI is red, but every failing test also fails on ${target}: ${ours.slice(0, 5).join(", ")}. No try is counted and no cook is sent: it waits for ${target} to be repaired.`);
    return keep({ since: 0, said: ours.join() }), null;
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

  const redTry = ciTries({ file: join(options.state, "ci-tries.json"), gh, repo, act, log });
  const kept = keptDeliveries({ dir: join(options.state, "kept"), clone: options.clone, git, act, mask, log, toCook: (issue, reason) => sendBack(issue, reason, false) });
  const repairs = worktreeRepair({ dir: join(options.state, "repairs"), clone: options.clone, git, act, log, deliver: kept.deliver, toCook: (issue, reason) => sendBack(issue, reason, false) });
  // A child goes to its epic's branch once it exists; an older epic without one still goes to the base.
  let epicBranches: number[] = [];
  const baseFor = (issue: Issue | undefined) => (issue?.epic !== undefined && epicBranches.includes(issue.epic) ? baseOf(issue, base) : base);
  // The worktree of a ticket, on its branch, with the target merged in (a conflict is left to the cook); for a review, exactly the pushed delivery.
  async function prepare(issue: number, target: string, forReview = false, branch = branchOf(issue)): Promise<string> {
    const wt = worktreeOf(issue);
    await git(options.clone, ["fetch", "--quiet", "--prune", "origin"]);
    if ((await repairs.ensure(issue, wt, branch, target)) === "handled") throw new Error(`its worktree is broken and both branches moved: parked for the supervisor`);
    if (forReview) await git(wt, ["reset", "--hard", "--quiet", `origin/${branch}`]);
    else await git(wt, ["merge", "--no-edit", `origin/${target}`]).catch(() => "");
    return wt;
  }

  async function onCookEnd(run: Finished, issue: Issue | undefined) {
    if (issue === undefined || run.issue === null || run.worktree === null) return;
    const wt = run.worktree;
    if ((await repairs.ensure(issue.number, wt, branchOf(issue.number), baseFor(issue), { issue, base: baseFor(issue), report: mask(run.result).trim() })) === "handled") return;
    // A ticket that must wait for others goes back to the backlog and waits on its own: no try, no question.
    const on = [...(/^DEPENDS:\s*(.+)$/m.exec(run.result)?.[1] ?? "").matchAll(/#(\d+)/g)].map((match) => `#${match[1]}`);
    if (on.length > 0) {
      await act.appendToBody(issue.number, `Depends on ${on.join(", ")} (noted by its cook).`);
      await act.labels(issue.number, [], [LABELS.taken]);
      return log(`#${issue.number} waits for ${on.join(", ")}`);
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
      await git(wt, ["commit", "--quiet", "--no-verify", "-m", `#${issue.number} — work left uncommitted by the cook`]).catch((error: Error) => log(`#${issue.number} the work its cook left was not committed — ${error.message}`));
      // Still staged: a delivery would leave it out, and its review would then discard it.
      if ((await git(wt, ["diff", "--cached", "--name-only"])).trim() !== "") return sendBack(issue, "the work its cook left uncommitted could not be committed: it is still in the worktree, commit it", true);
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
    await kept.deliver(issue, wt, baseFor(issue), mask(run.result).trim(), await ticketText(gh, repo, issue.number).catch(() => ""));
  }

  async function onPassEnd(run: Finished, issue: Issue | undefined, pr: PullRequest | undefined) {
    if (issue === undefined || !issue.labels.includes(LABELS.inPass)) return;
    const verdict = parseVerdict(run.result);
    if (run.pr === null) {
      if (verdict === null || !verdict.merge) return sendBack(issue, `${REFUSED}the proof that it is already done was refused: ${verdict === null ? "the pass gave no verdict" : verdict.reason}`, true);
      await act.close(issue.number, "Already done: the pass accepted the proof above.", "completed");
      await act.labels(issue.number, [], [LABELS.inPass]).catch(() => "");
      return log(`#${issue.number} closed, already done`);
    }
    const epic = issue.labels.includes(LABELS.epic);
    const toCook = (reason: string, counts: boolean) => (epic ? epicChildOfAction(act, issue, reason, log) : sendBack(issue, reason, counts));
    if (epic && pr !== undefined) await userChangesInBody(gh, repo, pr.number, inert(run.result)).catch((error: Error) => log(`#${issue.number} user changes not added to PR #${pr.number} — ${error.message}`));
    // A report that was an answer to a notification (#4960) is the kitchen's fault: its refusal is not counted (#5006).
    if (verdict === null || !verdict.merge) return notificationFault(join(options.state, "done"), issue.number, await act.prBody(run.pr).catch(() => "")) ? toCook(`the report was an answer to a background task's notification, not the cook's: ${verdict?.reason ?? "no verdict"}. This refusal is not counted`, false) : toCook(`${REFUSED}${verdict === null ? "it gave no verdict" : verdict.reason}`, true);
    if (pr === undefined) return;
    // The CI read now, not when the pass started: red goes back to a cook, unfinished waits for the next pass.
    if (pr.checks === "failure" || unjudged(pr)) return;
    // The head the pass judged is the one merged, or the one the chef is asked about; only a failed merge goes back to a cook.
    const judged = (await git(run.worktree as string, ["rev-parse", "HEAD"])).trim();
    await mergeOrAsk({ ...chef(issue), merge: (one, n, head) => merge(one, n, head).catch((error: Error) => toCook(`the merge failed: ${error.message}`, false)) }, issue, pr.number, judged);
  }

  // The chef's approval (chef-approval.ts): risk zones are judged at the epic's PR, never at its children's.
  const chef = (issue: Issue): ChefKitchen => ({ act, git, clone: options.clone, base: baseFor(issue), branch: issue.labels.includes(LABELS.epic) ? epicBranch(issue.number) : branchOf(issue.number), zones: baseFor(issue) !== base ? [] : options.riskPaths(), chefRelease: options.release?.() === "chef", comments: async (n) => (await trustedComments(gh, repo, n)).map((one) => one.body), merge, log });
  async function merge(issue: Issue, pr: number, head: string) {
    await act.merge(pr, head);
    await act.labels(issue.number, [], [LABELS.inPass, LABELS.approved]).catch(() => "");
    await git(options.clone, ["worktree", "remove", "--force", worktreeOf(issue.number)]).catch(() => "");
    await closeMergedChild(act, issue).catch((error: Error) => log(`#${issue.number} not closed — ${error.message}`));
    log(`#${issue.number} merged (PR #${pr})`);
  }

  async function execute(action: Action, issues: Map<number, Issue>, prs: Map<number, PullRequest>) {
    const issue = "issue" in action ? issues.get(action.issue) : undefined;
    const red = action.kind === "send-back" || action.kind === "epic-child" ? prs.get("issue" in action ? action.issue : action.epic) : undefined;
    if (red?.checks === "failure" && !red.conflicting) {
      const only = await againstBase(issues.get(red.issue) as Issue, red);
      if (only === null) return;
      if (only.length > 0 && (action.kind === "send-back" || action.kind === "epic-child")) action = { ...action, reason: redReason({ failing: only }) };
      if (action.kind === "send-back") { const { reason } = action; return redTry(issue as Issue, red, reason, () => ciLogs(red.number), (details) => sendBack(issue as Issue, reason, true, details)); }
    }
    switch (action.kind) {
      case "send-back": return sendBack(issue as Issue, action.reason, action.counts);
      case "epic-child": return epicChildOfAction(act, issues.get(action.epic) as Issue, action.reason, log);
      case "requeue":
        await act.labels(action.issue, [], [LABELS.taken, LABELS.inPass]);
        return log(`#${action.issue} back on the rail — ${action.reason}`);
      case "take": {
        // A ticket the chef answered: merged on an approval of this very change, judged again, or cooked with the chef's words.
        const pr = prs.get(action.issue);
        if (pr !== undefined && issue?.labels.includes(LABELS.approved) && (await onChefAnswer(chef(issue), issue, pr, issues))) return;
        await act.labels(action.issue, [LABELS.taken]);
        const wt = await prepare(action.issue, baseFor(issue));
        const input = text.cook({ issue: action.issue, base: baseFor(issue), worktree: wt, ticket: await ticketText(gh, repo, action.issue), pr: pr?.number ?? 0, previous: pr === undefined ? "" : await previousReport({ gh, repo, mask, log }, action.issue, pr.number) });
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

  const warnNoCi = noCiWatch({ file: join(options.state, "no-ci.json"), act, now, log });
  const publishAllowlist = allowlistPublisher(join(options.state, KITCHEN_ALLOWLIST), base, (args) => git(options.clone, args), log);
  let labelled = false;
  const logWaiting = waitingLog(log);
  const reviewFailedAt = new Map<number, number>(); // reviews that failed to start, and when (#5016)
  async function turn() {
    await checkServed(git, options.clone);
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
          // Its real final answer cannot be told: it is asked again, nothing is delivered or refused (#5003).
          if (run.session !== undefined) await askAgain(run, run.session, { runs, act, log, launch: (input, session) => options.launch(run.kind, run.worktree ?? options.clone, run.kind === "cook", run.kind === "cook" ? calibrationOf(issue?.labels ?? [], COOK) : JUDGE, input, session) });
          else if (run.kind === "cook") await onCookEnd(run, issue);
          else if (run.kind === "pass") await onPassEnd(run, issue, run.issue === null ? undefined : prs.get(run.issue));
          else {
            const acted = await applyAgentActions(parseAgentActions(run.result), { act, issues, log, who: run.kind, base, gh, repo });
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
        if (run.worktree !== null && run.session === undefined) options.ended?.(run.worktree);
        // An agent asked again keeps its folder: the new run took its place.
        if (run.session === undefined) forget(run);
      }
      state = await readState(gh, repo);
    }
    // The kept deliveries are retried before the decision, which holds them as they were: none is taken or requeued this turn.
    const publishing = kept.waiting();
    await kept.retry(new Map(state.issues.map((issue) => [issue.number, issue])));
    await warnNoCi(state);
    logWaiting(state.issues, state.prs);
    await closeFinishedEpics(state.issues, (n) => trustedComments(gh, repo, n), act, log, state.epicBranches);
    await keepEpicBranchesGreen(state, { act, git, gh, repo, clone: options.clone, worktrees: options.worktrees, base, mask, log });
    await syncEpicBranches(state, { act, git, gh, repo, clone: options.clone, worktrees: options.worktrees, base, state: options.state, now, log });
    await openFinishedEpics(state, { act, git, gh, repo, clone: options.clone, worktrees: options.worktrees, base, log });
    // A run that ended since the turn began holds its place until the next turn reads its outcome: none is launched over it.
    const running = Object.values(listRuns(runs)).flat();
    const actions = decide(state.issues, state.prs, {
      places: options.places(),
      passPlaces: options.passPlaces ?? 2,
      running: {
        cooks: running.filter((run) => run.kind === "cook").map((run) => run.issue as number),
        passes: running.filter((run) => run.kind === "pass").map((run) => run.issue as number),
        manager: running.some((run) => run.kind === "manager"),
        supervisor: running.some((run) => run.kind === "supervisor"),
        publishing,
        heldReviews: [...reviewFailedAt].flatMap(([n, at]) => (now() - at < REVIEW_RETRY_MS ? [n] : [])),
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
        if (action.kind === "review") reviewFailedAt.set(action.issue, now());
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
      retirer: (path) => git(options.clone, ["worktree", "remove", "--force", path]).then(() => {}),
      avertir: log,
    });
    for (const path of removed) log(`worktree ${path} removed: its ticket is closed`);
  }

  return { turn };
}
