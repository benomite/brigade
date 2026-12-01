// One turn of a project's kitchen: read what the finished agents left, read
// GitHub, decide, act. The agents judge; this file only does the few
// gestures that stay locked in code: merge, the try count, places, risk zones.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decide, LABELS, redReason, triesOf, TRIES_MAX, unjudged, type Action, type Issue, type PullRequest } from "./decide.ts";
import { branchOf, gestures, mainFacts, readState, ticketText, trustedComments, type Gh } from "./github.ts";
import { SplitStopped } from "../split.ts";
import { temporaryErrors } from "../github-temporary.ts";
import { keptAnswers, unlessTemporary } from "../kept-answers.ts";
import { applyAgentActions, DEFAULT_DIR, parseAgentActions, prompts, type Applied, type Prompts } from "./agents.ts";
import { parseDepends, parseDone, parsePark, parseSketchesQuestion, parseVerdict } from "../final-answer.ts";
import { keepEpicBranchesGreen } from "../epic-ci.ts";
import { syncEpicBranches } from "../epic-sync.ts";
import { backToThePass, baseOf, closeFinishedEpics, closeMergedChild, epicBranch, epicChildOfAction, epicTries, openFinishedEpics, userChangesInBody } from "../epics.ts";
import { inert, mergeOrAsk, onChefAnswer, REFUSED, type ChefKitchen } from "../chef-approval.ts";
import { allowlistPublisher, KITCHEN_ALLOWLIST } from "../porte-journal.ts";
import { masquerIdentifiants } from "../identifiants.ts";
import { masqueDesSecrets } from "../masque.ts";
import { worktreeSweeper } from "../worktree-sweep.ts";
import { forget, listRuns, startRun, type Finished, type Kind, type Launch } from "./runs.ts";
import { keptDeliveries } from "../kept-deliveries.ts";
import { worktreeRepair } from "../worktree-repair.ts";
import type { KitchenSettings } from "../design/review-file.ts";
import { capturesGate, sketchesDelivery } from "../design/captures.ts";
import { sketchesState } from "../design/decisions.ts";
import { previousReport } from "../previous-report.ts";
import { redAgainstBase } from "../red-against-base.ts";
import { noCiWatch } from "../no-ci.ts";
import { ciTries } from "../ci-tries.ts";
import { waitingLog } from "../waiting-log.ts";
import { readDelivery } from "../delivery-read.ts";
const SPLIT_TRIES = 5, readApplied = (file: string): Applied | undefined => { try { return JSON.parse(readFileSync(file, "utf8")) as Applied; } catch { return undefined; } }; // SPLIT_TRIES: turns a stopped split is replayed before its ticket is parked (#5136)
import { checkServed, gitCli, timedOut, unlessTimedOut, type Git } from "../worktree-git.ts";

export { gitCli, type Git };

export type KitchenOptions = {
  repo: string; base: string; clone: string; worktrees: string; state: string;
  gh: Gh; git: Git;
  // Builds the launch of one agent: `claude` with its calibration, wrapped in the sandbox.
  launch: (kind: Kind, cwd: string, write: boolean, calibration: { model: string; effort: string }, input: string) => Launch;
  ended?: (cwd: string) => void;
  places: () => number; passPlaces?: number;
  // The base branch's settings (risk zones, who merges an epic's PR, design); null: kitchen.json cannot be read, so nothing is judged or merged.
  settings?: () => KitchenSettings | null;
  // The kitchen's own secrets, masked by value in the CI logs it posts, as the relay masks an agent's.
  secrets?: Record<string, string>;
  prompts?: Prompts; supervisorEveryMs?: number; now?: () => number; log: (line: string) => void;
};

const calibrationOf = (labels: readonly string[], fallback: { model: string; effort: string }) => ({
  model: labels.find((label) => label.startsWith("model:"))?.slice(6) ?? fallback.model,
  effort: labels.find((label) => label.startsWith("effort:"))?.slice(7) ?? fallback.effort,
});
const COOK = { model: "sonnet", effort: "medium" }, JUDGE = { model: "opus", effort: "medium" };
const REVIEW_RETRY_MS = 5 * 60_000;

export function openKitchen(options: KitchenOptions) {
  const { repo, base, gh, git, log } = options;
  const answers = keptAnswers({ act: gestures(gh, repo), gh, repo, log }), act = answers.act;
  const runs = join(options.state, "runs");
  const lastSupervisorFile = join(options.state, "supervisor.last");
  const now = options.now ?? Date.now;
  const settings = options.settings ?? (() => ({ risk: [], release: "auto" as const, design: "auto" as const, screens: [] }));
  const text = prompts({ ...(options.prompts ?? { dir: DEFAULT_DIR }), design: () => settings()?.design ?? "auto" });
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
    // The reason first, then the labels and the try: a cook never starts on a refused ticket without it (#5154).
    if (counts && tries >= TRIES_MAX) {
      await act.comment(issue.number, `Parked for the supervisor: refused ${tries} times. Last reason: ${reason}${details}`);
      await act.labels(issue.number, [LABELS.parked], [LABELS.inPass, LABELS.taken]);
      return log(`#${issue.number} parked for the supervisor after ${tries} tries — ${reason}`);
    }
    const waiting = issue.labels.includes(LABELS.approved) ? [LABELS.parkedChef, LABELS.approved] : [];
    await act.comment(issue.number, `Sent back to a cook${counts ? ` (try ${tries}/${TRIES_MAX})` : ""}: ${reason}${details}`);
    await act.labels(issue.number, counts ? [`try:${tries}`] : [], [LABELS.inPass, LABELS.taken, ...waiting, ...(counts ? old : [])]);
    log(`#${issue.number} sent back — ${reason}`);
  }

  const redTry = ciTries({ file: join(options.state, "ci-tries.json"), gh, repo, act, log });
  const commentsOf = async (n: number) => (await trustedComments(gh, repo, n)).map((one) => one.body);
  const kept = keptDeliveries({ dir: join(options.state, "kept"), clone: options.clone, git, act, mask, log, toCook: (issue, reason) => sendBack(issue, reason, false), comments: commentsOf });
  const repairs = worktreeRepair({ dir: join(options.state, "repairs"), clone: options.clone, git, act, log, deliver: kept.deliver, toCook: (issue, reason) => sendBack(issue, reason, false) });
  const tries = epicTries(git, options.clone, commentsOf);
  // A child goes to its epic's branch once it exists; an older epic without one still goes to the base.
  let epicBranches: number[] = [], openIssues: Issue[] = [];
  const gate = capturesGate({ git, clone: options.clone, base, settings, epicBranches: () => epicBranches, issues: () => openIssues, comments: commentsOf, tries, act, sendBack, log });
  const baseFor = (issue: Issue | undefined) => (issue?.epic !== undefined && epicBranches.includes(issue.epic) ? baseOf(issue, base) : base);
  const sketching = sketchesDelivery({ git, clone: options.clone, baseFor, epicBranches: () => epicBranches, comments: commentsOf, sendBack, deliver: (issue, wt, target, sketches) => kept.deliver(issue, wt, target, "", sketches) });
  const againstBase = redAgainstBase({ act, git, state: options.state, now, baseFor, prepare });
  // The worktree of a ticket, on its branch, with the target merged in (a conflict is left to the cook); for a review, exactly the pushed delivery.
  async function prepare(issue: number, target: string, forReview = false, branch = branchOf(issue)): Promise<string> {
    const wt = worktreeOf(issue);
    await git(options.clone, ["fetch", "--quiet", "--prune", "origin"]);
    if ((await repairs.ensure(issue, wt, branch, target)) === "handled") throw new Error(`its worktree is broken and both branches moved: parked for the supervisor`);
    if (forReview) await git(wt, ["reset", "--hard", "--quiet", `origin/${branch}`]);
    else await git(wt, ["merge", "--no-edit", `origin/${target}`]).catch(unlessTimedOut(() => ""));
    return wt;
  }

  async function onCookEnd(run: Finished, issue: Issue | undefined) {
    if (issue === undefined || run.issue === null || run.worktree === null) return;
    const wt = run.worktree;
    if ((await repairs.ensure(issue.number, wt, branchOf(issue.number), baseFor(issue), { issue, base: baseFor(issue), report: mask(run.result).trim() })) === "handled") return;
    // A ticket that must wait for others goes back to the backlog and waits on its own: no try, no question.
    const on = parseDepends(run.result);
    if (on.length > 0) {
      await act.appendToBody(issue.number, `Depends on ${on.join(", ")} (noted by its cook).`);
      await act.labels(issue.number, [], [LABELS.taken]);
      return log(`#${issue.number} waits for ${on.join(", ")}`);
    }
    const park = parsePark(run.result);
    if (park !== null) {
      await act.labels(issue.number, [LABELS.parkedChef], [LABELS.taken]);
      await act.comment(issue.number, `Parked for the chef by its cook: ${park}`);
      return;
    }
    const read = await readDelivery(git, wt, issue.number, baseFor(issue), log);
    if (read.kind === "staged") return sendBack(issue, "the work its cook left uncommitted could not be committed: it is still in the worktree, commit it", true);
    // What git cannot read is never "nothing delivered": no try, no cook, the branch and its worktree kept (#5102).
    if (read.kind === "unreadable") {
      await act.labels(issue.number, [LABELS.parked], [LABELS.taken]);
      await act.comment(issue.number, `Parked for the supervisor: git cannot tell what its cook delivered, and its branch and worktree are kept. ${mask(read.reason)}`);
      return log(`#${issue.number} parked for the supervisor — git cannot tell what its cook delivered: ${mask(read.reason)}`);
    }
    const ahead = String(read.ahead);
    // A goal already reached is proved, not delivered: the pass checks the proof, and the ticket closes instead of counting a refusal.
    const done = parseDone(run.result);
    if (ahead === "0" && done !== null) {
      const proof = mask(done).trim(), ticket = await ticketText(gh, repo, issue.number); // read first: once in pass, nothing that can fail is left before its pass (#5154)
      await act.comment(issue.number, `Already done, according to its cook:\n\n${proof}`);
      await act.labels(issue.number, [LABELS.inPass], [LABELS.taken]);
      startRun(runs, { kind: "pass", issue: issue.number, pr: null, worktree: wt }, options.launch("pass", wt, false, JUDGE, text.pass({ issue: issue.number, base: baseFor(issue), pr: 0, ticket, description: proof })));
      return log(`#${issue.number} already done, its proof is in review`);
    }
    // `SKETCHES: <question>` counts only in a `chef` project (spec 8.6).
    const sketches = settings()?.design === "chef" ? parseSketchesQuestion(run.result) : null;
    if (ahead !== "0" && sketches !== null) return sketching(issue, wt, sketches);
    if (ahead === "0") return sendBack(issue, `the cook delivered nothing${run.end.erreur ? ` (${run.end.erreur})` : ""}: ${run.result.slice(-600) || "no last words"}`, true);
    await kept.deliver(issue, wt, baseFor(issue), mask(run.result).trim());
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
    const toCook = (reason: string, counts: boolean) => (epic ? epicChildOfAction(act, issue, reason, log, counts ? tries : undefined) : sendBack(issue, reason, counts));
    if (epic && pr !== undefined) await userChangesInBody(gh, repo, pr.number, inert(run.result)).catch((error: Error) => log(`#${issue.number} user changes not added to PR #${pr.number} — ${error.message}`));
    if (verdict === null || !verdict.merge) return toCook(`${REFUSED}${verdict === null ? "it gave no verdict" : verdict.reason}`, true);
    if (pr === undefined) return;
    // The CI read now, not when the pass started: red goes back to a cook, unfinished waits for the next pass.
    if (pr.checks === "failure" || unjudged(pr)) return;
    // A pass that ended while kitchen.json cannot be read merges nothing: its ticket stays in-pass and is judged again.
    if (settings() === null) return log(`#${issue.number} not merged: kitchen.json cannot be read`);
    // The head the pass judged is the one merged, or the one the chef is asked about; only a failed merge goes back to a cook.
    const judged = (await git(run.worktree as string, ["rev-parse", "HEAD"])).trim();
    if ((await gate(issue, run.worktree as string)) === null) return;
    await mergeOrAsk({ ...chef(issue), merge: (one, n, head) => merge(one, n, head).catch(unlessTemporary((error) => toCook(`the merge failed: ${error.message}`, false))) }, issue, pr.number, judged);
  }

  // The chef's approval (chef-approval.ts): risk zones are judged at the epic's PR, never at its children's.
  const chef = (issue: Issue): ChefKitchen => ({ act, git, clone: options.clone, base: baseFor(issue), branch: issue.labels.includes(LABELS.epic) ? epicBranch(issue.number) : branchOf(issue.number), zones: baseFor(issue) !== base ? [] : (settings()?.risk ?? []), chefRelease: settings()?.release === "chef", design: baseFor(issue) === base && settings()?.design === "chef" ? settings() : null, comments: commentsOf, merge, log });
  async function merge(issue: Issue, pr: number, head: string) {
    await act.merge(pr, head);
    await closeMergedChild(act, issue).catch(unlessTemporary((error) => log(`#${issue.number} not closed — ${error.message}`)));
    await act.labels(issue.number, [], [LABELS.inPass, LABELS.approved]).catch(unlessTemporary(() => ""));
    await git(options.clone, ["worktree", "remove", "--force", worktreeOf(issue.number)]).catch(() => "");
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
      case "send-back": return sendBack(issue as Issue, action.reason, action.counts, red?.checks === "failure" && !red.conflicting ? await ciLogs(red.number) : "");
      case "epic-child": return epicChildOfAction(act, issues.get(action.epic) as Issue, action.reason, log, red?.checks === "failure" && !red.conflicting ? tries : undefined);
      case "requeue":
        await act.labels(action.issue, [], [LABELS.taken, LABELS.inPass]);
        return log(`#${action.issue} back on the rail — ${action.reason}`);
      case "take": {
        // A ticket the chef answered: merged on an approval of this very change, judged again, or cooked with the chef's words.
        const pr = prs.get(action.issue);
        if (pr !== undefined && issue?.labels.includes(LABELS.approved) && (await onChefAnswer(chef(issue), issue, pr, issues))) return;
        // An answer that is not the chef's, for these sketches, has no effect: the ticket waits for the chef again.
        if (settings()?.design === "chef" && sketchesState(await commentsOf(action.issue)).kind === "asked") return act.labels(action.issue, [LABELS.parkedChef]);
        await act.labels(action.issue, [LABELS.taken]);
        const wt = await prepare(action.issue, baseFor(issue));
        const input = text.cook({ issue: action.issue, base: baseFor(issue), worktree: wt, ticket: await ticketText(gh, repo, action.issue), pr: pr?.number ?? 0, previous: pr === undefined ? "" : await previousReport({ gh, repo, mask, log }, action.issue, pr.number) });
        startRun(runs, { kind: "cook", issue: action.issue, pr: null, worktree: wt }, options.launch("cook", wt, true, calibrationOf(issue?.labels ?? [], COOK), input));
        return log(`#${action.issue} taken`);
      }
      case "review": {
        const wt = await prepare(action.issue, baseFor(issue), true, issue?.labels.includes(LABELS.epic) ? epicBranch(action.issue) : undefined);
        const captures = await gate(issue as Issue, wt);
        if (captures === null) return;
        const input = text.pass({ issue: action.issue, base: baseFor(issue), pr: action.pr, ticket: await ticketText(gh, repo, action.issue), description: await act.prBody(action.pr), captures });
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

  const sweepClosedWorktrees = worktreeSweeper({ gh, git, repo, clone: options.clone, worktrees: options.worktrees, runs, now, log });
  const warnNoCi = noCiWatch({ file: join(options.state, "no-ci.json"), act, now, log });
  const publishAllowlist = allowlistPublisher(join(options.state, KITCHEN_ALLOWLIST), base, (args) => git(options.clone, args), log);
  let labelled = false;
  const logWaiting = waitingLog(log);
  const onTemporary = temporaryErrors({ act, log });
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
    openIssues = state.issues;
    if (listed.finished.length > 0) {
      const issues = new Map(state.issues.map((issue) => [issue.number, issue]));
      const prs = new Map(state.prs.map((pr) => [pr.issue, pr]));
      for (const run of listed.finished) {
        const issue = run.issue === null ? undefined : issues.get(run.issue);
        try {
          if (run.kind === "cook" || run.kind === "pass") { if (!(await answers.apply(run, issue, () => (run.kind === "cook" ? onCookEnd(run, issue) : onPassEnd(run, issue, prs.get(run.issue as number) ?? answers.merged(run)))))) continue; } // kept on a temporary GitHub error (#5154)
          else {
            const file = join(run.dir, "applied.json");
            const failed = new Map<number, string>();
            const acted = await applyAgentActions(parseAgentActions(run.result), { act, issues, log, who: run.kind, base, gh, repo, resume: readApplied(file), failed, save: (applied) => writeFileSync(file, JSON.stringify(applied)) });
            const later = await onTemporary(failed, acted);
            // A ticket the manager gave no usable gesture would come back to it every turn: it waits for the chef instead.
            for (const n of (run.given ?? []).filter((one) => !acted.has(one) && !later.has(one) && issues.has(one))) {
              await act.labels(n, [LABELS.parkedChef]);
              await act.comment(n, `Parked for the chef: the manager gave no usable gesture for it. Its last words: ${run.result.slice(-800) || "none"}`);
              log(`#${n} parked for the chef — the manager gave no usable gesture`);
            }
          }
        } catch (error) {
          log(`${run.name} ended, its outcome could not be applied — ${(error as Error).message}`);
          if (timedOut(error)) continue; // read again next turn: a git stopped at its limit decides nothing (#5100)
          if (error instanceof SplitStopped) {
            // A stopped split is finished from what exists at the next turn (#5136), a few times: then its ticket waits for the supervisor and the run is forgotten.
            const file = join(run.dir, "applied.json"), applied = readApplied(file) ?? { done: 0, acted: [], tries: 0 };
            applied.tries += 1; writeFileSync(file, JSON.stringify(applied));
            if (applied.tries < SPLIT_TRIES) continue;
            await act.labels(error.issue, [LABELS.parked]).catch(() => {}); await act.comment(error.issue, `The kitchen's manager: Parked: its split stopped ${SPLIT_TRIES} times (${error.message.slice(0, 300)}).`).catch(() => {});
            log(`#${error.issue} parked — its split stopped ${SPLIT_TRIES} times`);
          }
        }
        if (run.worktree !== null) options.ended?.(run.worktree);
        forget(run);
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
    await backToThePass(state, act, log);
    // A run that ended since the turn began holds its place until the next turn reads its outcome: none is launched over it.
    const running = Object.values(listRuns(runs)).flat(), held = running.filter(answers.held);
    const waiting = settings() === null;
    const actions = decide(state.issues, state.prs, {
      places: options.places(),
      passPlaces: options.passPlaces ?? 2,
      running: {
        cooks: running.filter((run) => run.kind === "cook" && !held.includes(run)).map((run) => run.issue as number),
        passes: running.filter((run) => run.kind === "pass" && !held.includes(run)).map((run) => run.issue as number),
        manager: running.some((run) => run.kind === "manager"),
        supervisor: running.some((run) => run.kind === "supervisor"),
        publishing: [...publishing, ...held.map((run) => run.issue as number)],
        heldReviews: [...reviewFailedAt].flatMap(([n, at]) => (now() - at < REVIEW_RETRY_MS ? [n] : [])).concat(held.map((run) => run.issue as number)),
      },
      now: now(),
      lastSupervisor: lastSupervisor(),
      supervisorEveryMs: options.supervisorEveryMs ?? 15 * 60_000,
    // With kitchen.json unreadable no pass starts and no approved ticket is taken (its answer would merge); a cook still starts.
    }).filter((action) => !waiting || !(action.kind === "review" || (action.kind === "take" && state.issues.find((one) => one.number === action.issue)?.labels.includes(LABELS.approved))));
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

  return { turn };
}
