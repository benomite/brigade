// One turn of a project's kitchen: read what the finished agents left, read
// GitHub, decide, act. The agents judge; this file only does the few
// gestures that stay locked in code: merge, the try count, places, risk zones.
import { readState, writeState } from "../read-json.ts";
import { mkdirSync, statfsSync } from "node:fs";
import { join } from "node:path";
import { decide, LABELS, redReason, silent, triesOf, TRIES_MAX, unjudged, type Action, type Issue, type PullRequest } from "./decide.ts";
import { answeredBlock, parkForSupervisor } from "../ask-chef.ts";
import { branchOf } from "../code-host/host.ts";
import { mainFacts } from "./gestures.ts"; import { gestures } from "../code-host/registry.ts"; import { type Gh } from "../code-host/github/gh.ts"; import { baseWorkflowFiles } from "./base-workflows.ts";
import { brigadeRail, kitchenDefects, watchReviewImages } from "../ticket-store/github/kitchen-defect.ts";
import { SplitStopped } from "../split.ts"; import { isTemporary, temporaryErrors } from "../host-temporary.ts"; import { takeFailures } from "../take-failure.ts";
import { droppedRun } from "../stale-pass.ts"; import { keptAnswers, unlessTemporary } from "../kept-answers.ts"; import { applyAgentActions, DEFAULT_DIR, prompts } from "./agents.ts";
import { filesMarker, parseDepends, parseDone, parsePark, parseStuck, parseSketchesQuestion, parseVerdict } from "../final-answer.ts";
import { keepEpicBranchesGreen } from "../epic-ci.ts"; import { syncEpicBranches } from "../epic-sync.ts";
import { takeStuck } from "../take-stuck.ts"; import { stationSteady } from "../station-steady.ts"; import { diskGuard, isDiskFull } from "../station-disk.ts";
import { backToThePass, baseOf, closeFinishedEpics, closeMergedChild, epicBranch, epicChildOfAction, epicTries, keepEpicLabels, openFinishedEpics, userChangesInBody } from "../epics.ts";
import { inert, mergeOrAsk, onChefAnswer, REFUSED, type ChefKitchen } from "../chef-approval.ts";
import { allowlistPublisher, KITCHEN_ALLOWLIST } from "../porte-journal.ts"; import { masquerIdentifiants } from "../identifiants.ts";
import { masqueDesSecrets } from "../masque.ts"; import { worktreeSweeper } from "../worktree-sweep.ts"; import { closedTicketPrs } from "../closed-ticket-prs.ts"; import { mergedTicketSweep } from "../merged-ticket-sweep.ts";
import type { SecondTurn } from "../second/station-second.ts";
import { forget, listRuns, startRun, type Finished, type Kind, type Launch, type Run } from "./runs.ts";
import { keptDeliveries } from "../kept-deliveries.ts"; import { ticketCooks, type TicketSandbox } from "../ticket-cook.ts";
import { closeDelivered } from "../delivery-closing.ts";
import { toolsGate, toolsHelp, type StationTools } from "../ticket-tools.ts"; import type { Tool } from "../shared/tools-declaration.ts";
import { GITHUB } from "../shared/providers.ts";
import { proofAgain as failedProofsAgain, proofMaker, type ProofRun } from "../design/proof.ts"; import { decided, type KitchenSettings } from "../shared/design/review-file.ts"; import { capturesGate, sketchesDelivery, proofRefusals } from "../design/captures.ts"; import { sketchesState } from "../shared/design/decisions.ts"; import { unnamedRemovedAgents } from "../removed-agents.ts";
import { redAgainstBase } from "../red-against-base.ts"; import { reviewRepos } from "../review-repo.ts";
import { diskWatch, stationDisk, type DiskProbe } from "../disk-watch.ts"; import { noCiWatch } from "../no-ci.ts"; import { stuckCiWatch } from "../stuck-ci.ts"; import { ciTries } from "../ci-tries.ts"; import { mainRerun } from "../main-rerun.ts";
import { recordCost } from "../run-cost.ts"; import { managerRetries } from "../manager-retries.ts"; import { cookPlans } from "../cook-plan.ts";
import { lostShells, sessionOf, shellLost } from "../lost-shell.ts";
import { heldNotice, idleLog, readyReasons, waitingLog } from "../waiting-log.ts"; import { ciLogFiles, ciLogsOf } from "../ci-logs.ts"; import { refreshClone } from "../refresh-clone.ts";
import { applyManagerEnd, replayStoppedSplit } from "../split-replay.ts"; import { moveAtStart } from "../ticket-move.ts";
import { changesSettings, saySettingsHold } from "../design/settings-of-base.ts"; import { authorizesBrigade } from "../bac-a-sable/brigade-ticket.ts"; import { gitCli, timedOut, type Git } from "../worktree-git.ts"; import { closerOf } from "../closer.ts"; import { bounded } from "../bounded.ts"; import { failingSteps } from "../failing-steps.ts";

export { gitCli, type Git };
export type KitchenOptions = {
  repo: string; ticketsRepo?: string; base: string; clone: string; worktrees: string; state: string;
  gh: Gh; git: Git; disk?: DiskProbe; // the station's disk (disk-watch.ts); a test's own
  tools?: { station: () => StationTools; declared: () => Promise<readonly Tool[]> }; // Which tickets this station cannot take for want of a tool's secret or capability (ticket-tools.ts)
  gl?: Parameters<typeof gestures>[3]; // the GitLab transport (the kitchen's own token by default)
  sandbox: TicketSandbox; // the agents' sandbox, in which every git step of a ticket's own repository runs
  // Builds the launch of one agent: `claude` with its calibration, wrapped in the sandbox.
  launch: (kind: Kind, cwd: string, write: boolean, calibration: { model: string; effort: string }, input: string, brigade?: boolean, resume?: string, second?: SecondTurn) => Launch; // resume: a conversation to continue, forked; second: the role and hooks of the second's turn
  finished?: (run: Finished) => void; // each run that ended, before its outcome is applied: the engine reads its stream for a used-up quota
  freeMb?: () => number; // free MB of the state volume (the disk's own by default): under 500 no agent starts, whatever it would write
  quotaWait?: () => number | null; // when the engine's quota ends while no engine can start an agent, else null: no agent is launched, no try is counted
  moveTickets?: boolean; // on the first turn, tickets in worktrees move, every git step of theirs in `sandbox`
  places: () => number; passPlaces?: number;
  // The base branch's settings (risk zones, who merges an epic's PR, design); null: kitchen.json cannot be read, so nothing is judged or merged.
  settings?: () => KitchenSettings | null;
  proof?: ProofRun; // runs a review's tool in a folder, in the agents' sandbox: how the pass makes the proof of a delivery (design/proof.ts)
  secrets?: Record<string, string>; // the kitchen's own secrets, masked by value in the CI logs it posts, as the relay masks an agent's
  supervisorEveryMs?: number; stepLimitMs?: number; now?: () => number; resumed?: () => number; log: (line: string) => void; // resumed: when the station last came back from a sleep or a lost network (station-pause.ts)
};
const calibrationOf = (labels: readonly string[], fallback: { model: string; effort: string }) => ({
  model: labels.find((label) => label.startsWith("model:"))?.slice(6) ?? fallback.model,
  effort: labels.find((label) => label.startsWith("effort:"))?.slice(7) ?? fallback.effort,
});
const COOK = { model: "sonnet", effort: "medium" }, JUDGE = { model: "opus", effort: "medium" };
const REVIEW_RETRY_MS = 5 * 60_000;

export function openKitchen(options: KitchenOptions) {
  const { repo, base, gh, git, log } = options;
  const answers = keptAnswers({ act: gestures(gh, repo, () => options.settings?.()?.providers ?? GITHUB, options.gl, undefined, options.ticketsRepo), log }), act = answers.act;
  const runs = join(options.state, "runs");
  const lastSupervisorFile = join(options.state, "supervisor.last"), now = options.now ?? Date.now, steady = stationSteady(options);
  const settings = options.settings ?? (() => ({ reviews: [] }));
  const text = prompts({ dir: DEFAULT_DIR, design: () => decided(settings()).design ? "chef" : "auto" });
  const tickets = ticketCooks({ clone: options.clone, worktrees: options.worktrees, git, sandbox: options.sandbox, log, base });
  mkdirSync(runs, { recursive: true });
  const maskSecrets = masqueDesSecrets(options.secrets ?? {}), mask = (raw: string) => masquerIdentifiants(maskSecrets(raw)).texte;
  const lastSupervisor = () => readState(lastSupervisorFile, 0, log) || 0;
  const failing = ciLogsOf(act, mask), ciFiles = ciLogFiles(act, mask), takeFailed = takeFailures({ act, mask, log }), disk = diskWatch(join(options.state, "..", "disk-alert.json"), options.disk ?? stationDisk(join(options.state, "..", ".."), options.clone), act, log);
  // A red CI goes back to a cook on the same branch, its commits kept: the cook reads the failing checks and their output.
  const IN_PLACE = "\n\nThe CI was red and is being fixed in place: the cook takes the same branch, its earlier commits kept, and fixes the failed jobs below, from their whole logs.";
  async function sendBack(issue: Issue, reason: string, counts: boolean, details = "", inPlace = false) {
    const tries = triesOf(issue.labels) + (counts ? 1 : 0), old = issue.labels.filter((label) => /^try:\d+$/.test(label));
    // The reason first, then the labels and the try: a cook never starts on a refused ticket without it.
    if (counts && tries >= TRIES_MAX) {
      await parkForSupervisor(act, issue.number, `refused ${tries} times. Last reason: ${reason}${details}`);
      return log(`#${issue.number} parked for the supervisor after ${tries} tries — ${reason}`);
    }
    const waiting = issue.labels.includes(LABELS.approved) ? [LABELS.parkedChef, LABELS.approved] : [];
    await act.comment(issue.number, `Sent back to a cook${counts ? ` (try ${tries}/${TRIES_MAX})` : ""}: ${reason}${inPlace ? IN_PLACE : ""}${details}`);
    await act.labels(issue.number, counts ? [`try:${tries}`] : [], [LABELS.inPass, LABELS.taken, ...waiting, ...(counts ? old : [])]);
    log(`#${issue.number} sent back — ${reason}`);
  }
  const redTry = ciTries({ file: join(options.state, "ci-tries.json"), act, log }), lostShell = lostShells({ file: join(options.state, "lost-shell.json"), act, log }), resumed: (() => unknown)[] = [];
  const managerRetry = managerRetries({ file: join(options.state, "manager-retries.json"), act, log });
  const commentsOf = async (n: number) => (await act.comments(n)).map((one) => one.body);
  const kept = keptDeliveries({ branchFor: (n) => branchFor(n), dir: join(options.state, "kept"), clone: options.clone, git, act, mask, log, toCook: (issue, reason) => sendBack(issue, reason, false), comments: commentsOf });
  const tries = epicTries(git, options.clone, commentsOf);
  // A child goes to its epic's branch once it exists; an older epic without one still goes to the base.
  let epicBranches: number[] = [];
  const proofAgain = proofRefusals();
  const gate = capturesGate({ git, clone: options.clone, base, settings, epicBranches: () => epicBranches, comments: commentsOf, sendBack });
  const baseFor = (issue: Issue | undefined) => (issue?.epic !== undefined && epicBranches.includes(issue.epic) ? baseOf(issue, base) : base);
  const sketching = sketchesDelivery({ git, clone: options.clone, baseFor, epicBranches: () => epicBranches, comments: commentsOf, sendBack, deliver: (issue, head, target, sketches) => kept.deliver(issue, head, target, "", sketches) });
  const reviews = reviewRepos({ git, clone: options.clone, worktrees: options.worktrees, headOf: tickets.headOf }); const repairsSettings = (pr: { head?: string } | undefined) => pr?.head === undefined ? Promise.resolve(false) : changesSettings(git, options.clone, base, pr.head); // the delivery that can repair an unreadable kitchen.json is judged and merged anyway (#6188)
  const proving = proofMaker({ git, clone: options.clone, base: baseFor, settings, ...(options.tools === undefined ? {} : { tools: options.tools }), ...(options.proof === undefined ? {} : { run: options.proof }), baseFolder: (_issue, branch) => reviews.kitchenFolder(branch), sendBack: (issue, reason) => sendBack(issue, reason, true), comments: commentsOf, comment: act.comment, tickets: act, brigade: brigadeRail(gh, repo) });
  const againstBase = redAgainstBase({ act, state: options.state, base, now, baseFor, mergeIn: tickets.mergeIn, log });
  let openPrs: PullRequest[] = []; const seen = <T extends { prs: PullRequest[] }>(read: T): T => ((openPrs = read.prs), read); const branchFor = (n: number) => openPrs.find((pr) => pr.issue === n)?.branch ?? branchOf(n); // a ticket's branch: its open PR's (older ones differ), else the code host's name
  async function onCookEnd(run: Finished, issue: Issue | undefined) {
    if (issue === undefined || run.issue === null || run.worktree === null) return;
    const wt = run.worktree;
    // A cook that could run no command delivered nothing it checked: its answer is not used, and its cook starts again in place,
    // in its folder as it left it and on its own conversation, once its run is put away (with no conversation, its ticket is requeued).
    const stream = join(run.dir, "stream.jsonl"), session = sessionOf(stream);
    if (shellLost(stream)) {
      const brigade = authorizesBrigade(await act.text(issue.number));
      if ((await lostShell.lostCook(issue)) && session !== undefined) resumed.push(() => startRun(runs, { kind: "cook", issue: issue.number, pr: null, worktree: wt }, options.launch("cook", wt, true, calibrationOf(issue.labels, COOK), text.resumed(), brigade, session)));
      return;
    }
    lostShell.cookRan(issue.number);
    // A ticket that must wait for others goes back to the backlog and waits on its own: no try, no question.
    const on = parseDepends(run.result).filter((n) => n !== `#${issue.epic}`);
    if (on.length > 0) {
      await act.appendToBody(issue.number, `Depends on ${on.join(", ")} (noted by its cook).`);
      await act.labels(issue.number, [], [LABELS.taken]);
      return log(`#${issue.number} waits for ${on.join(", ")}`);
    }
    // Only a product or design question (`PARK:`) reaches the chef; any other (`STUCK:`) goes to the supervisor, unless its cook left uncommitted work: that is delivered, or sent back to a cook when the kitchen could not commit it.
    const park = parsePark(run.result), stuck = park === null ? parseStuck(run.result) : null;
    const read = await tickets.finish(issue.number, branchFor(issue.number), baseFor(issue));
    if (park === null && read.kind === "staged") return sendBack(issue, "the work its cook left uncommitted could not be committed: it is still in the worktree, commit it", true);
    if (park !== null && read.kind === "read") await tickets.publish(read.head, branchFor(issue.number));
    if ((park !== null || stuck !== null) && (park !== null || !(read.kind === "read" && read.left && read.ahead > 0))) {
      await act.labels(issue.number, park !== null ? [LABELS.parkedChef] : [LABELS.parked], [LABELS.taken]);
      return act.comment(issue.number, `Parked for the ${park !== null ? "chef" : "supervisor"} by its cook: ${park ?? stuck}`, park !== null ? mask(filesMarker(branchFor(issue.number), run.result)) : undefined);
    }
    // What git cannot read is never "nothing delivered": no try, no cook, the branch and its worktree kept.
    if (read.kind === "staged") throw new Error("unreachable: a staged read returned above");
    if (read.kind === "unreadable") {
      await parkForSupervisor(act, issue.number, `git cannot tell what its cook delivered, and its branch and worktree are kept. ${mask(read.reason)}`, [LABELS.taken]);
      return log(`#${issue.number} parked for the supervisor — git cannot tell what its cook delivered: ${mask(read.reason)}`);
    }
    // A goal already reached is proved, not delivered: the pass checks the proof, and the ticket closes instead of counting a refusal.
    const done = parseDone(run.result);
    if (read.ahead === 0 && done !== null) {
      if (options.quotaWait?.() != null) return (waited.add(run.name), "wait"); // its pass starts once an engine can
      const proof = mask(done).trim(), ticket = await act.text(issue.number); // read first: once in pass, nothing that can fail is left before its pass
      await act.comment(issue.number, `Already done, according to its cook:\n\n${proof}`);
      await act.labels(issue.number, [LABELS.inPass], [LABELS.taken]);
      startRun(runs, { kind: "pass", issue: issue.number, pr: null, worktree: wt }, options.launch("pass", wt, false, JUDGE, text.pass({ issue: issue.number, base: baseFor(issue), pr: 0, ticket, description: proof })));
      return log(`#${issue.number} already done, its proof is in review`);
    }
    // `SKETCHES: <question>` counts only in a `chef` project (spec 8.6); while kitchen.json cannot be read, the run waits for it.
    const sketches = parseSketchesQuestion(run.result);
    if (read.ahead > 0 && sketches !== null && settings() === null) {
      if (!waited.has(run.name)) log(`#${issue.number} sketches wait: kitchen.json cannot be read`);
      return (waited.add(run.name), "wait");
    }
    if (read.ahead > 0 && sketches !== null && decided(settings()).design) return sketching(issue, read.head, sketches);
    if (read.ahead === 0) return sendBack(issue, `the cook delivered nothing${run.end.erreur ? ` (${run.end.erreur})` : ""}: ${run.result.slice(-600) || "no last words"}`, true);
    await kept.deliver(issue, read.head, baseFor(issue), mask(run.result).trim());
  }
  async function onPassEnd(run: Finished, issue: Issue | undefined, pr: PullRequest | undefined) {
    if (issue === undefined || !issue.labels.includes(LABELS.inPass)) return;
    // A pass that could run no command judged nothing: its answer is not used.
    if (shellLost(join(run.dir, "stream.jsonl"))) return lostShell.lost(issue);
    lostShell.ran(issue.number);
    const verdict = parseVerdict(run.result);
    if (run.pr === null) {
      if (verdict === null || !verdict.merge) return sendBack(issue, `${REFUSED}the proof that it is already done was refused: ${verdict === null ? "the pass gave no verdict" : verdict.reason}`, true);
      await act.close(issue.number, "Already done: the pass accepted the proof above.", "completed");
      await act.labels(issue.number, [], [LABELS.inPass]).catch(() => "");
      return log(`#${issue.number} closed, already done`);
    }
    const epic = issue.labels.includes(LABELS.epic);
    const toCook = (reason: string, counts: boolean) => (epic ? epicChildOfAction(act, issue, reason, log, counts ? tries : undefined) : sendBack(issue, reason, counts));
    if (epic && pr !== undefined) await upkeep(() => userChangesInBody(act, pr.number, inert(run.result)), `#${issue.number} user changes not added to PR #${pr.number}`);
    if (verdict !== null && !verdict.merge && pr !== undefined && typeof run.worktree === "string" && proofAgain.again(issue.number, await reviews.head(run.worktree), verdict.reason)) return log(`#${issue.number} refused only for the kitchen's missing proof: judged again, no try counted`);
    if (verdict === null || !verdict.merge) return toCook(`${REFUSED}${verdict === null ? "it gave no verdict" : verdict.reason}`, true);
    if (pr === undefined) return;
    // The CI read now: red goes back to a cook, unfinished waits. A pass that ended while kitchen.json cannot be read merges nothing: its ticket stays in-pass.
    if (pr.checks === "failure" || unjudged(pr)) return;
    if (settings() === null && !(await repairsSettings(pr))) return log(`#${issue.number} not merged: kitchen.json cannot be read`);
    // The head the pass judged is the one merged or put to the chef (a CI read for another commit says nothing about it); only a failed merge goes back to a cook.
    const judged = await reviews.head(run.worktree as string);
    if ((await gate(issue, judged)) === null) return;
    if (pr.head !== undefined && pr.head !== judged) return log(`#${issue.number} not merged: the CI read is for ${pr.head.slice(0, 7)}, the pass judged ${judged.slice(0, 7)}`);
    // A closing ticket only removes code: its pull request that adds as many lines as it removes, or more, is not merged.
    const size = issue.closing === true ? await act.prSize(pr.number) : null; if (size !== null && size.additions >= size.deletions) return toCook(`a closing ticket only removes code, and this pull request adds ${size.additions} lines and removes ${size.deletions}: remove more than it adds (dead code, duplicated passages factored into one place)`, true);
    const unnamed = await unnamedRemovedAgents(git, options.clone, `origin/${baseFor(issue)}`, judged, () => act.prBody(pr.number)); if (unnamed.length > 0) return toCook(`${REFUSED}this change removes the kitchen agent${unnamed.length > 1 ? "s" : ""} ${unnamed.join(", ")} and the PR description does not name ${unnamed.length > 1 ? "them" : "it"}: name ${unnamed.length > 1 ? "each" : "it"} in the description, or keep ${unnamed.length > 1 ? "them" : "it"}`, true);
    await mergeOrAsk({ ...chef(issue), merge: (one, n, head) => merge(one, n, head).then(() => true, unlessTemporary(async (error) => (await toCook(`the merge failed: ${error.message}`, false), false))) }, issue, pr.number, judged);
  }
  // The chef's approval (chef-approval.ts): risk zones are judged at the epic's PR, never at its children's.
  const chef = (issue: Issue): ChefKitchen => ({ act, git, clone: options.clone, base: baseFor(issue), branch: issue.labels.includes(LABELS.epic) ? epicBranch(issue.number) : branchFor(issue.number), zones: baseFor(issue) !== base ? [] : decided(settings()).zones, chefRelease: decided(settings()).release, judges: decided(settings()).judges, design: baseFor(issue) === base && decided(settings()).design ? settings() : null, comments: (n) => act.comments(n), merge, log, imageLink: act.imageLink });
  async function merge(issue: Issue, pr: number, head: string) {
    await act.merge(pr, head);
    const notClosed = unlessTemporary((error) => log(`#${issue.number} not closed — ${error.message}`));
    await closeMergedChild(act, issue).catch(notClosed);
    await closeDelivered(act, issue, pr, options.settings?.()?.providers ?? GITHUB).catch(notClosed);
    await act.labels(issue.number, [], [LABELS.inPass, LABELS.approved]).catch(unlessTemporary(() => ""));
    await tickets.remove(issue.number).catch(() => "");
    log(`#${issue.number} merged (PR #${pr})`);
  }
  async function execute(action: Action, issues: Map<number, Issue>, prs: Map<number, PullRequest>) {
    const issue = "issue" in action ? issues.get(action.issue) : undefined;
    const red = action.kind === "send-back" || action.kind === "epic-child" ? prs.get("issue" in action ? action.issue : action.epic) : undefined;
    if (red?.checks === "failure" && !red.conflicting && !silent(issues.get(red.issue) as Issue, red, now())) {
      const only = await againstBase(issues.get(red.issue) as Issue, red); if (only === null) return;
      if (only.length > 0 && (action.kind === "send-back" || action.kind === "epic-child")) action = { ...action, reason: redReason({ failing: only }) };
      if (action.kind === "send-back") { const { reason } = action; return redTry(issue as Issue, red, reason, () => failing(red.number), (details) => sendBack(issue as Issue, reason, true, details, true)); }
    }
    switch (action.kind) {
      case "send-back": return sendBack(issue as Issue, action.reason, action.counts, red?.checks === "failure" ? await failing(red.number) : "", red?.checks === "failure" && !red.conflicting);
      case "epic-child": {
        const isRed = red?.checks === "failure" && !red.conflicting;
        return epicChildOfAction(act, issues.get(action.epic) as Issue, action.reason, log, isRed ? tries : undefined, red?.checks === "failure" ? `\n\nThe failing checks on the head ${red.head}:${await failing(red.number)}` : "");
      }
      case "requeue":
        await act.labels(action.issue, [], [LABELS.taken, LABELS.inPass]);
        return log(`#${action.issue} back on the rail — ${action.reason}`);
      case "take": {
        // A ticket the chef answered: merged on an approval of this very change, judged again, or cooked with the chef's words.
        const pr = prs.get(action.issue);
        if (pr !== undefined && issue?.labels.includes(LABELS.approved) && (await onChefAnswer(chef(issue), issue, pr, issues))) return;
        // A blocked ticket the chef answered in words: the kitchen says the answer cannot lift its cause, and no cook takes it (ask-chef.ts, #6059).
        if (await answeredBlock(act, action.issue)) return log(`#${action.issue} not taken: the chef's answer cannot lift what blocks it`);
        // An answer that is not the chef's, for these sketches, has no effect: the ticket waits for the chef again.
        if (decided(settings()).design && sketchesState(await commentsOf(action.issue)).kind === "asked") return act.labels(action.issue, [LABELS.parkedChef]);
        // `taken` only once its cook starts; a take that fails says why on the ticket and counts a try (take-failure.ts).
        let step = "prepare the ticket's repository"; openNow = new Set(issues.keys());
        try {
          const wt = await onDisk(() => tickets.prepare(action.issue, branchFor(action.issue), baseFor(issue)));
          step = "read the ticket and its pull requests on the code host";
          const ticket = await act.text(action.issue);
          const input = text.cook({ issue: action.issue, base: baseFor(issue), worktree: wt, aside: tickets.aside(action.issue), ticket, pr: pr?.number ?? 0, ci: await ciFiles(wt, pr, issue?.epic), tools: toolsHelp(issue?.tools), remote: await act.pullsText([branchFor(action.issue), baseFor(issue), epicBranch(issue?.epic ?? action.issue)]), previous: pr === undefined ? "" : await act.previousReport(action.issue, pr.number, mask, log) });
          step = "start its cook";
          await act.labels(action.issue, [LABELS.taken]);
          startRun(runs, { kind: "cook", issue: action.issue, pr: null, worktree: wt }, options.launch("cook", wt, true, calibrationOf(issue?.labels ?? [], COOK), input, authorizesBrigade(ticket)));
        } catch (error) { if (timedOut(error) || isTemporary(error) || issue === undefined) throw error; if (isDiskFull(error)) { await disk([...issues.values()], true); throw error; } return takeFailed(issue, step, error as Error); } // a temporary error or a full disk decides nothing (station-disk.ts, disk-watch.ts)
        return log(`#${action.issue} taken`);
      }
      case "review": {
        const turnOf = generation, wt = await reviews.open(action.issue, issue?.labels.includes(LABELS.epic) ? epicBranch(action.issue) : branchFor(action.issue));
        const judged = await reviews.head(wt);
        // A proof that fails for a cause that is not GitHub's passing error, (its repair ticket cannot be opened, a ref cannot be pushed), or that fails on it three times in a row, holds nothing: it would fail again at every retry, the pass never launched (#6173). Only GitHub's passing error, twice, holds the pass; any other failure launches it with an unseen proof (#6179). A proof whose tool still runs holds this review only (#6153).
        const unseen = <T>(what: string, fallback: T) => (error: Error): T => { if (isTemporary(error) && (proofTemporary.set(action.issue, (proofTemporary.get(action.issue) ?? 0) + 1).get(action.issue) as number) <= 2) throw error; log(`#${action.issue} its proof could not be ${what}, the pass is launched with an unseen proof — ${error.message}`); return fallback; };
        const made = baseFor(issue) !== base || (await proving(issue as Issue, judged, wt).catch(unseen("made", true))); // a proof queued or drawing for over half an hour no longer holds its pass: it is launched unseen (#6293)
        if (made === false || (made === "making" && fresh(action.issue))) return log(`#${action.issue} review held back (PR #${action.pr}): ${made === false ? "the pass cannot make its proof" : "its proof tool still runs, the other tickets go on"}`);
        const captures = await gate(issue as Issue, judged).catch(unseen("read", "")); proofTemporary.delete(action.issue), delete since[action.issue];
        if (captures === null) return log(`#${action.issue} review held back (PR #${action.pr}): its proof is not valid`);
        const input = text.pass({ issue: action.issue, base: baseFor(issue), pr: action.pr, ticket: await act.text(action.issue), description: await act.prBody(action.pr), captures: proofAgain.told(action.issue, judged, captures) }); if (turnOf !== generation) return; // a review left behind at its limit (#6231) launches nothing once a newer turn runs
        startRun(runs, { kind: "pass", issue: action.issue, pr: action.pr, worktree: wt }, options.launch("pass", wt, false, JUDGE, input));
        return reviewFailures.delete(action.issue), log(`#${action.issue} in review (PR #${action.pr})`);
      }
      case "manager": {
        const tickets = await Promise.all(action.issues.map((n) => act.text(n)));
        startRun(runs, { kind: "manager", issue: null, pr: null, worktree: null, given: action.issues }, options.launch("manager", options.clone, false, JUDGE, text.manager({ tickets })));
        return log(`manager called on ${action.issues.map((n) => `#${n}`).join(", ")}`);
      }
      case "supervisor": {
        writeState(lastSupervisorFile, now());
        const { running } = listRuns(runs, log); await refreshClone((args) => git(options.clone, args), base, log);
        startRun(runs, { kind: "supervisor", issue: null, pr: null, worktree: null }, options.launch("supervisor", options.clone, false, JUDGE, text.supervisor({ issues: [...issues.values()], prs: [...prs.values()], running, now: now(), notTaken, proofs: proving.making(), ...(await mainFacts(act, base, [...issues.values()], mask, baseWorkflowFiles(git, options.clone, base))), defects: await kitchenDefects(gh), pulls: await act.pullsText(null), failing: steps.tell() })));
        return log("supervisor called");
      }
    }
  }
  let openNow = new Set<number>();
  const onDisk = diskGuard(options.worktrees, () => sweepClosedWorktrees(openNow, true), (args) => git(options.clone, args), log);
  const closeOrphanPrs = closedTicketPrs({ act, log }), closeMergedTickets = mergedTicketSweep({ act, base, log }), sweepClosedWorktrees = worktreeSweeper({ act, git, clone: options.clone, worktrees: options.worktrees, runs, now, log });
  const warnNoCi = noCiWatch({ file: join(options.state, "no-ci.json"), act, now, log }), unstickCi = stuckCiWatch({ file: join(options.state, "stuck-ci.json"), act, now, log });
  const publishAllowlist = allowlistPublisher(join(options.state, KITCHEN_ALLOWLIST), base, (args) => git(options.clone, args), log, () => options.settings?.()?.providers); const publishPlans = cookPlans({ act, mask, log });
  const rerunMain = mainRerun({ file: join(options.state, "main-reruns.json"), head: () => act.headOf(base), act, log });
  const closer = closerOf({ act, git, clone: options.clone, base, now, log });
  const logWaiting = waitingLog(log), logIdle = idleLog(log), noteHeld = heldNotice({ comments: commentsOf, comment: act.comment, log }), onTemporary = temporaryErrors({ act, log }), stuckTakes = takeStuck({ comments: commentsOf, comment: act.comment, mask, log });
  const toolsHeld = options.tools === undefined ? undefined : toolsGate({ ...options.tools, settings, comments: commentsOf, comment: act.comment });
  const upkeepHeld = async (actions: Action[], issues: readonly Issue[]) => toolsHeld === undefined ? actions : toolsHeld.hold(actions, issues).catch((error: Error) => { log(`the tickets lacking a tool could not be told — ${error.message}`); return actions; });
  const sinceFile = join(options.state, "proof-since.json"); let since: Record<number, number> = readState(sinceFile, {}, log), fresh = (n: number) => now() - (since[n] ?? now()) < 18e5, reviewFailedAt = new Map<number, number>(), proofTemporary = new Map<number, number>(), reviewFailures = new Map<number, number>(); // reviews that failed to start, and when; the turns in a row a proof failed on a passing error, the third launches the pass (#6175)
  let labelled = false, ticketsMoved = options.moveTickets === undefined;
  let stuckReasons: ReadonlyMap<number, string> = new Map(); // the takes that failed turn after turn, kept across turns for the supervisor (#5961)
  let notTaken: ReadonlyMap<number, string> = new Map(); // why the ready tickets are not taken, as of the last decision: the supervisor reads it (#5919)
  const waited = new Set<string>(); // cooks' sketches waiting for kitchen.json, said once
  let diskFull = false; // the full disk, said once
  let waitedQuota = false; // the quota wait, said once
  // A step before the decision that fails (an epic's upkeep, a state file) is logged and the turn goes on to its decision: it never leaves the ready tickets idle (#5911).
  const steps = failingSteps(join(options.state, "failing-steps.json"), now, log); // the steps that fail, and since when: one that fails the same way for an hour is told to the supervisor, once (#6402)
  const stepLimit = options.stepLimitMs ?? 5 * 60_000, upkeep = (step: () => Promise<unknown>, what: string) => bounded(step, what, stepLimit).then(steps.ok(what), steps.failed(what)); // a step stopped at its time limit too: upkeep decides nothing, so it never keeps the takes from running (#6023)
  const epicDeps = { act, git, clone: options.clone, worktrees: options.worktrees, base, log }; let generation = 0;
  async function turn() { const mine = ++generation, superseded = () => generation !== mine; // a turn left behind (#6213) still runs when its blocked call returns: it must apply no run and launch nothing beside the newer turn
    await upkeep(publishAllowlist, "the allowlist could not be published");
    if (!labelled) await act.ensureLabels([LABELS.ready, LABELS.taken, LABELS.inPass, LABELS.parkedChef, LABELS.parked, LABELS.approved, LABELS.epic, "try:1", "try:2"]), (labelled = true);
    const listed = listRuns(runs, log); await upkeep(() => publishPlans([...listed.running, ...listed.finished]), "the cooks' plans could not be published"); // a cook's plan, on its ticket (#4052)
    let state = seen(await keepEpicLabels(await act.queue(), act, log));
    ({ epicBranches } = state);
    if (listed.finished.length > 0) {
      // The runs' verdict of a stuck suite is read before the passes that ended are applied: a pass's merge reads it.
      await upkeep(() => unstickCi(state), "a pending CI could not be started again");
      const issues = new Map(state.issues.map((issue) => [issue.number, issue])), prs = new Map(state.prs.map((pr) => [pr.issue, pr]));
      for (const run of listed.finished) { if (superseded()) return;
        const issue = run.issue === null ? undefined : issues.get(run.issue);
        try { options.finished?.(run); } catch (error) { log(`${run.name} ended, its quota could not be read — ${(error as Error).message}`); }
        try {
          const dropped = await droppedRun(run, issue, prs.has(run.issue as number), answers.held, now()); if (dropped !== null) log(`${run.name} ${dropped}`); else if (run.kind === "cook" || run.kind === "pass") { let waiting = false; if (!(await answers.apply(run, issue, async () => { if (run.kind === "cook") waiting = (await onCookEnd(run, issue)) === "wait"; else await onPassEnd(run, issue, prs.get(run.issue as number) ?? answers.merged(run)); })) || waiting) continue; } // kept on a temporary GitHub error
          else await applyManagerEnd(run, { apply: (actions, resume, failed, save) => applyAgentActions(steady.unless(run.kind, actions), { act, issues, log, who: run.kind, base, gh, repo, resume, failed, save, proofs: proving.making() }), onTemporary, managerRetry, issues, log });
        } catch (error) {
          log(`${run.name} ended, its outcome could not be applied — ${(error as Error).message}`);
          if (timedOut(error)) continue; // read again next turn: a git stopped at its limit decides nothing
          if (error instanceof SplitStopped && (await replayStoppedSplit(run.dir, error, { act, log }))) continue;
        }
        // Clearing a finished run never throws out of the turn: a run that cannot be cleared would stop every decision, every turn (#5923).
        await upkeep(async () => {
          if (run.worktree !== null) reviews.close(run.worktree);
          await recordCost(run, issue?.labels, act, log);
        }, `${run.name} ended, it could not be cleared up`);
        await upkeep(async () => forget(run), `${run.name} ended, it could not be put away`);
      }
      for (const start of resumed.splice(0)) await upkeep(async () => start(), "a cook could not start again in place");
      state = seen(await keepEpicLabels(await act.queue(), act, log));
    }
    const busy = listRuns(runs, log).running.flatMap((run) => (run.issue === null ? [] : [run.issue]));
    if (!ticketsMoved && options.moveTickets !== undefined) ticketsMoved = await moveAtStart({ worktrees: options.worktrees, clone: options.clone, git, sandbox: options.sandbox, log, busy }, state.issues, act, mask);
    // A run still on disk (running, or ended with its answer kept for GitHub) holds its ticket from the merged-ticket sweep.
    // The kept deliveries are retried before the decision, which holds them as they were: none is taken or requeued this turn.
    const publishing = kept.waiting(), issues = new Map(state.issues.map((issue) => [issue.number, issue]));
    await upkeep(() => kept.retry(issues), "the kept deliveries could not be retried");
    await upkeep(rerunMain, "a red main could not be run again");
    await upkeep(() => disk(state.issues), "the station's disk could not be watched"); await upkeep(() => warnNoCi(state), "the pull requests without a CI could not be watched"); await watchReviewImages(options); await upkeep(() => unstickCi(state), "a pending CI could not be started again");
    await upkeep(() => closeMergedTickets(state.issues, state.prs, new Set([...Object.values(listRuns(runs, log)).flat().flatMap((run) => (run.issue === null ? [] : [run.issue])), ...publishing])), "the tickets of merged pull requests could not be closed");
    await upkeep(() => closeOrphanPrs(new Set(issues.keys()), state.prs, new Set(busy)), "the pull requests of closed tickets could not be closed");
    await upkeep(async () => logWaiting(state.issues, state.prs), "the waiting tickets could not be logged");
    await upkeep(() => closeFinishedEpics(state.issues, (n) => act.comments(n), act, log, state.epicBranches), "the finished epics could not be closed");
    await upkeep(() => keepEpicBranchesGreen(state, { ...epicDeps, mask }), "the epic branches could not be kept green");
    await upkeep(() => syncEpicBranches(state, { ...epicDeps, state: options.state, now }), "the epic branches could not be synced");
    await upkeep(() => openFinishedEpics(state, epicDeps), "the finished epics could not be opened");
    await upkeep(() => backToThePass(state, act, log), "the epics could not go back to the pass"); await upkeep(() => failedProofsAgain({ git, clone: options.clone, act, log, comments: (n) => act.comments(n), base: baseFor, branch: (one) => branchFor(one.number), settings }, state.issues), "the proofs failed on the base could not be made again");
    // A run that ended since the turn began holds its place until the next turn reads its outcome: none is launched over it.
    const going = (kind: string) => (r: Run) => r.kind === kind && !answers.held(r), live = () => Object.values(listRuns(runs, log)).flat();
    if (superseded()) return; const running = live(), held = running.filter(answers.held), heldIssues = held.map((run) => run.issue as number), waiting = settings() === null;
    const making = proving.making(); for (const n of making) since[n] ??= now(); for (const { number: n, labels } of state.issues) if (!labels.includes(LABELS.inPass)) delete since[n]; writeState(sinceFile, since); // the half hour a proof has waited is kept on disk until its pass is launched: the proof queue is in memory and every merge restarts the kitchen, each restart held the pass for another 30 minutes for ever (#6293, #6311)
    if (!waiting) for (const key of waited) if (/^(review|take) /.test(key)) waited.delete(key);
    const context = {
      places: options.places(),
      running: {
        cooks: running.filter(going("cook")).map((run) => run.issue as number),
        passes: running.filter(going("pass")).map((run) => run.issue as number),
        manager: running.some((run) => run.kind === "manager"),
        supervisor: running.some((run) => run.kind === "supervisor") || steady.held(), // none is launched while the station just woke or has no network
        publishing: [...publishing, ...heldIssues],
        heldReviews: [...reviewFailedAt].flatMap(([n, at]) => (now() - at < REVIEW_RETRY_MS ? [n] : [])).concat(heldIssues, making.filter(fresh)),
      },
      now: now(),
      lastSupervisor: lastSupervisor(),
      supervisorEveryMs: options.supervisorEveryMs ?? 15 * 60_000,
    };
    const decided = await upkeepHeld(decide(state.issues, state.prs, context), state.issues);
    const takeFailed = new Set<number>(); // the takes that threw this turn: named after a few turns in a row, a take that fails is not a silent wait (#5961)
    await upkeep(async () => { notTaken = new Map([...readyReasons(state.issues, state.prs, context, decided.filter((action) => action.kind === "take").length)].filter(([n]) => !decided.some((action) => action.kind === "take" && action.issue === n)).concat([...stuckReasons].filter(([n]) => decided.some((action) => action.kind === "take" && action.issue === n)))); logIdle(state.issues, state.prs, decided, context); await noteHeld(notTaken, context, decided); }, "the idle kitchen could not be explained");
    // With kitchen.json unreadable no pass starts and no approved ticket is taken (its answer would merge); a cook still starts.
    const { bavail, bsize } = statfsSync(options.state), mb = options.freeMb?.() ?? (bavail * bsize) / 1e6;
    if (mb < 500 && !diskFull) log(`the station's disk is full: ${Math.floor(mb)} MB free, 500 needed`);
    diskFull = mb < 500; const repairing = new Set<number>(); if (waiting) for (const action of decided) if (action.kind === "review" && await repairsSettings(state.prs.find((pr) => pr.issue === action.issue))) repairing.add(action.issue);
    const actions = decided.filter((action) => {
      if (diskFull && ["take", "review", "manager", "supervisor"].includes(action.kind)) return false; // no try is counted, no ticket parked
      // While no engine can start an agent, nothing that starts one is taken: no run, no try, and the supervisor keeps its turn.
      const quota = options.quotaWait?.();
      if (quota != null && ["take", "review", "manager", "supervisor"].includes(action.kind)) { if (!waitedQuota) log(`no agent starts until ${new Date(quota).toISOString()}: the engine's quota is used up and no fallback engine is set`); waitedQuota = true; return false; }
      const skipped = waiting && !(action.kind === "review" && repairing.has(action.issue)) && (action.kind === "review" || (action.kind === "take" && state.issues.find((one) => one.number === action.issue)?.labels.includes(LABELS.approved))), n = (action as { issue: number }).issue, id = `${action.kind} ${n}`;
      if (skipped && !waited.has(id)) { waited.add(id); log(`#${n} ${action.kind} skipped: kitchen.json cannot be read`); if (action.kind === "review") void saySettingsHold(commentsOf, act.comment, n).catch(() => undefined); }
      return !skipped;
    });
    if (options.quotaWait?.() == null) waitedQuota = false;
    // The tickets as they are now: an upkeep above may have opened one (an epic's repair) that the take below must read with its epic (#6361).
    for (const issue of state.issues) issues.set(issue.number, issue);
    const prs = new Map(state.prs.map((pr) => [pr.issue, pr]));
    for (const action of actions) { if (superseded()) return; if (action.kind === "review" && live().filter(going("pass")).length >= (options.passPlaces ?? 2)) continue;
      try {
        await (action.kind === "review" ? bounded(() => execute(action, issues, prs), `the pass of #${action.issue}`, stepLimit) : execute(action, issues, prs));
      } catch (error) {
        // A review that fails three turns in a row holds the pass for ever (nothing lifts the 5-minute retry): its ticket goes back to a cook, who counts a try; a passing GitHub error gets six turns and counts no try (#6180, #6183).
        if (action.kind === "review") { reviewFailedAt.set(action.issue, now()); const failures = (reviewFailures.get(action.issue) ?? 0) + 1; reviewFailures.set(action.issue, failures); const passing = isTemporary(error); if (failures >= (passing ? 6 : 3) && issues.has(action.issue)) { reviewFailures.delete(action.issue); await sendBack(issues.get(action.issue) as Issue, `its pass could not be started ${passing ? "six" : "three"} turns in a row: ${(error as Error).message}`, !passing).catch(() => ""); } }
        if (action.kind === "take") { takeFailed.add(action.issue); stuckTakes.failed(action.issue, error as Error); }
        log(`${action.kind}${"issue" in action ? ` #${action.issue}` : ""} failed — ${(error as Error).message}`);
      }
    }
    await upkeep(async () => { stuckReasons = await stuckTakes.stuck(decided, takeFailed); notTaken = new Map([...notTaken, ...stuckReasons]); }, "the takes that fail could not be explained");
    await upkeep(() => sweepClosedWorktrees(new Set(issues.keys())), "the worktrees of closed tickets could not be swept");
    await closer.run();
  }

  // `closer`: why no closing issue is open now, or null (published by the station, `en-service`).
  return { turn, closer: closer.reason };
}
