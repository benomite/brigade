import { readState, writeState, type Tool, GITHUB, decided, type KitchenSettings, sketchesState, timedOut, type Git, REFUSED, endpointHosts } from "../shared/index.ts";
import { mkdirSync, statfsSync } from "node:fs";
import { join } from "node:path";
import { decide, LABELS, lastReviewRound, redReason, silent, triesOf, TRIES_MAX, unjudged, type Action, type Issue, type PullRequest } from "./decide.ts";
import { answeredBlock, parkForSupervisor } from "./ask-chef.ts";
import { branchOf, gestures, type Gh } from "../code-host/index.ts";
import { mainFacts } from "./gestures.ts"; import { baseWorkflowFiles } from "./base-workflows.ts";
import { brigadeRail, kitchenDefects, watchReviewImages } from "../ticket-store/index.ts";
import { SplitStopped, proofOfConceptRead, keepEpicBranchesGreen, syncEpicBranches, backToThePass, baseOf, closeFinishedEpics, closeMergedChild, epicBranch, epicChildOfAction, epicTries, keepEpicLabels, openFinishedEpics, userChangesInBody, applyManagerEnd, replayStoppedSplit } from "../epics/index.ts"; import { isTemporary, temporaryErrors } from "./host-temporary.ts"; import { takeFailures, takeStuck, stationSteady, diskGuard, isDiskFull, diskWatch, stationDisk, type DiskProbe, failingSteps } from "../supervision/index.ts";
import { droppedRun } from "./stale-pass.ts"; import { keptAnswers, unlessTemporary } from "./kept-answers.ts"; import { applyAgentActions, DEFAULT_DIR, prompts } from "./agents.ts";
import { filesMarker, parseDepends, parseDone, parsePark, parseStuck, parseSketchesQuestion, parseTrifecta, parseVerdict } from "./final-answer.ts";
import { inert, mergeOrAsk, onChefAnswer, type ChefKitchen, proofAgain as failedProofsAgain, proofMaker, type ProofRun, capturesGate, sketchesDelivery, proofRefusals, changesSettings, saySettingsHold } from "../design/index.ts";
import { allowlistPublisher, KITCHEN_ALLOWLIST } from "../station/index.ts"; import { maskCredentials, secretsMask } from "../relay/index.ts";
 import { worktreeSweeper, mergedTicketSweep, keptDeliveries, ticketCooks, type TicketSandbox, closeDelivered, servedTickets, unnamedRemovedAgents, reviewRepos, refreshClone, moveAtStart } from "../repositories/index.ts";
import { forget, listRuns, startRun, type Finished, type Kind, type Launch, type Run } from "./runs.ts";
import { toolsGate, toolsHelp, type StationTools } from "../tools/index.ts";
import { redAgainstBase, noCiWatch, stuckCiWatch, ciTries, mainRerun, ciLogFiles, ciLogsOf } from "../ci/index.ts";
import { mainRunnerWait } from "../main-runner-wait/index.ts";
import { sentBackLedger } from "../tokens/index.ts"; import { recordCost } from "./run-cost.ts"; import { managerRetries } from "./manager-retries.ts"; import { cookPlans } from "./cook-plan.ts";
import { lostShells, sessionOf, shellLost } from "./lost-shell.ts";
import { heldNotice, idleLog, readyReasons, waitingLog } from "./waiting-log.ts";
 import { authorizesBrigade } from "../sandbox/index.ts"; import { closerOf } from "../closing/index.ts"; import { bounded } from "./bounded.ts";

export type KitchenOptions = {
  repo: string; ticketsRepo?: string; base: string; clone: string; worktrees: string; state: string;
  gh: Gh; git: Git; disk?: DiskProbe;
  tools?: { station: () => StationTools; declared: () => Promise<readonly Tool[]> };
  gl?: Parameters<typeof gestures>[3];
  sandbox: TicketSandbox;
  launch: (kind: Kind, cwd: string, write: boolean, calibration: { model: string; effort: string }, input: string, brigade?: boolean, resume?: string) => Launch;
  finished?: (run: Finished) => void;
  freeMb?: () => number;
  quotaWait?: () => number | string | null;
  moveTickets?: boolean;
  places: () => number; passPlaces?: number;
  settings?: () => KitchenSettings | null;
  proof?: ProofRun;
  secrets?: Record<string, string>;
  supervisorEveryMs?: number; stepLimitMs?: number; now?: () => number; resumed?: () => number; log: (line: string) => void;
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
  const maskSecrets = secretsMask(options.secrets ?? {}), mask = (raw: string) => maskCredentials(maskSecrets(raw)).texte;
  const lastSupervisor = () => readState(lastSupervisorFile, 0, log) || 0;
  const failing = ciLogsOf(act, mask), ciFiles = ciLogFiles(act, mask), takeFailed = takeFailures({ act, mask, log }), disk = diskWatch(join(options.state, "..", "disk-alert.json"), options.disk ?? stationDisk(join(options.state, "..", ".."), options.clone), act, log);
  const IN_PLACE = "\n\nThe CI was red and is being fixed in place: the cook takes the same branch, its earlier commits kept, and fixes the failed jobs below, from their whole logs.";
  async function sendBack(issue: Issue, reason: string, counts: boolean, details = "", inPlace = false) {
    const tries = triesOf(issue.labels) + (counts ? 1 : 0), old = issue.labels.filter((label) => /^try:\d+$/.test(label));
    if (counts && tries >= TRIES_MAX) {
      await parkForSupervisor(act, issue.number, `refused ${tries} times. Last reason: ${reason}${details}`);
      return log(`#${issue.number} parked for the supervisor after ${tries} tries — ${reason}`);
    }
    const waiting = issue.labels.includes(LABELS.approved) ? [LABELS.parkedChef, LABELS.approved] : []; sentBackLedger.record(options.state, issue.number);
    await act.comment(issue.number, `Sent back to a cook${counts ? ` (try ${tries}/${TRIES_MAX})` : ""}: ${reason}${inPlace ? IN_PLACE : ""}${details}`);
    await act.labels(issue.number, counts ? [`try:${tries}`] : [], [LABELS.inPass, LABELS.taken, ...waiting, ...(counts ? old : [])]);
    log(`#${issue.number} sent back — ${reason}`);
  }
  const redTry = ciTries({ file: join(options.state, "ci-tries.json"), waitFile: join(options.state, "runner-waits.json"), act, now, log }), lostShell = lostShells({ file: join(options.state, "lost-shell.json"), act, log }), resumed: (() => unknown)[] = [];
  const managerRetry = managerRetries({ file: join(options.state, "manager-retries.json"), act, log });
  const commentsOf = async (n: number) => (await act.comments(n)).map((one) => one.body);
  const kept = keptDeliveries({ branchFor: (n) => branchFor(n), dir: join(options.state, "kept"), clone: options.clone, git, act, mask, log, toCook: (issue, reason) => sendBack(issue, reason, false), comments: commentsOf });
  const tries = epicTries(git, options.clone, commentsOf);
  let epicBranches: number[] = [];
  const proofAgain = proofRefusals();
  const gate = capturesGate({ git, clone: options.clone, base, settings, epicBranches: () => epicBranches, comments: commentsOf, sendBack });
  const baseFor = (issue: Issue | undefined) => (issue?.epic !== undefined && epicBranches.includes(issue.epic) ? baseOf(issue, base) : base);
  const sketching = sketchesDelivery({ git, clone: options.clone, baseFor, epicBranches: () => epicBranches, comments: commentsOf, sendBack, deliver: (issue, head, target, sketches) => kept.deliver(issue, head, target, "", sketches) });
  const reviews = reviewRepos({ git, clone: options.clone, worktrees: options.worktrees, headOf: tickets.headOf }); const repairsSettings = (pr: { head?: string } | undefined) => pr?.head === undefined ? Promise.resolve(false) : changesSettings(git, options.clone, base, pr.head);
  const proving = proofMaker({ git, clone: options.clone, base: baseFor, settings, ...(options.tools === undefined ? {} : { tools: options.tools }), ...(options.proof === undefined ? {} : { run: options.proof }), baseFolder: (_issue, branch) => reviews.kitchenFolder(branch), sendBack: (issue, reason) => sendBack(issue, reason, true), comments: commentsOf, comment: act.comment, tickets: act, brigade: brigadeRail(gh, repo) });
  const againstBase = redAgainstBase({ act, state: options.state, base, now, baseFor, mergeIn: tickets.mergeIn, log });
  let openPrs: PullRequest[] = []; const seen = <T extends { prs: PullRequest[] }>(read: T): T => ((openPrs = read.prs), read); const branchFor = (n: number) => openPrs.find((pr) => pr.issue === n)?.branch ?? branchOf(n);
  async function onCookEnd(run: Finished, issue: Issue | undefined) {
    if (issue === undefined || run.issue === null || run.worktree === null) return;
    const wt = run.worktree;
    const stream = join(run.dir, "stream.jsonl"), session = sessionOf(stream);
    if (shellLost(stream)) {
      const brigade = authorizesBrigade(await act.text(issue.number));
      if ((await lostShell.lostCook(issue)) && session !== undefined) resumed.push(() => startRun(runs, { kind: "cook", issue: issue.number, pr: null, worktree: wt }, options.launch("cook", wt, true, calibrationOf(issue.labels, COOK), text.resumed(), brigade, session)));
      return;
    }
    lostShell.cookRan(issue.number);
    const on = parseDepends(run.result).filter((n) => n !== `#${issue.epic}`);
    if (on.length > 0) {
      await act.appendToBody(issue.number, `Depends on ${on.join(", ")} (noted by its cook).`);
      await act.labels(issue.number, [], [LABELS.taken]);
      return log(`#${issue.number} waits for ${on.join(", ")}`);
    }
    const park = parsePark(run.result), stuck = park === null ? parseStuck(run.result) : null;
    const read = await tickets.finish(issue.number, branchFor(issue.number), baseFor(issue));
    if (park === null && read.kind === "staged") return sendBack(issue, "the work its cook left uncommitted could not be committed: it is still in the worktree, commit it", true);
    if (park !== null && read.kind === "read") await tickets.publish(read.head, branchFor(issue.number));
    if ((park !== null || stuck !== null) && (park !== null || !(read.kind === "read" && read.left && read.ahead > 0))) {
      await act.labels(issue.number, park !== null ? [LABELS.parkedChef] : [LABELS.parked], [LABELS.taken]);
      return act.comment(issue.number, `Parked for the ${park !== null ? "chef" : "supervisor"} by its cook: ${park ?? stuck}`, park !== null ? mask(filesMarker(branchFor(issue.number), run.result)) : undefined);
    }
    if (read.kind === "staged") throw new Error("unreachable: a staged read returned above");
    if (read.kind === "unreadable") {
      await parkForSupervisor(act, issue.number, `git cannot tell what its cook delivered, and its branch and worktree are kept. ${mask(read.reason)}`, [LABELS.taken]);
      return log(`#${issue.number} parked for the supervisor — git cannot tell what its cook delivered: ${mask(read.reason)}`);
    }
    const done = parseDone(run.result);
    if (read.ahead === 0 && done !== null) {
      if (options.quotaWait?.() != null) return (waited.add(run.name), "wait");
      const proof = mask(done).trim(), ticket = await act.text(issue.number);
      await act.comment(issue.number, `Already done, according to its cook:\n\n${proof}`);
      await act.labels(issue.number, [LABELS.inPass], [LABELS.taken]);
      startRun(runs, { kind: "pass", issue: issue.number, pr: null, worktree: wt }, options.launch("pass", wt, false, JUDGE, text.pass({ issue: issue.number, base: baseFor(issue), pr: 0, ticket, description: proof })));
      return log(`#${issue.number} already done, its proof is in review`);
    }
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
    const remarks = verdict !== null && !verdict.merge && lastReviewRound(issue) && parseTrifecta(run.result) === null ? verdict.reason : null;
    if (verdict === null || (!verdict.merge && remarks === null)) return toCook(`${REFUSED}${verdict === null ? "it gave no verdict" : verdict.reason}`, true);
    if (pr === undefined) return;
    if (pr.checks === "failure" || unjudged(pr)) return;
    if (settings() === null && !(await repairsSettings(pr))) return log(`#${issue.number} not merged: kitchen.json cannot be read`);
    const judged = await reviews.head(run.worktree as string);
    if ((await gate(issue, judged)) === null) return;
    if (pr.head !== undefined && pr.head !== judged) return log(`#${issue.number} not merged: the CI read is for ${pr.head.slice(0, 7)}, the pass judged ${judged.slice(0, 7)}`);
    const size = issue.closing === true ? await act.prSize(pr.number) : null; if (size !== null && size.additions >= size.deletions) return toCook(`a closing ticket only removes code, and this pull request adds ${size.additions} lines and removes ${size.deletions}: remove more than it adds (dead code, duplicated passages factored into one place)`, true);
    const unnamed = await unnamedRemovedAgents(git, options.clone, `origin/${baseFor(issue)}`, judged, () => act.prBody(pr.number)); if (unnamed.length > 0) return toCook(`${REFUSED}this change removes the kitchen agent${unnamed.length > 1 ? "s" : ""} ${unnamed.join(", ")} and the PR description does not name ${unnamed.length > 1 ? "them" : "it"}: name ${unnamed.length > 1 ? "each" : "it"} in the description, or keep ${unnamed.length > 1 ? "them" : "it"}`, true);
    if (remarks !== null) await act.comment(issue.number, `The pass refused this delivery at its last try (${TRIES_MAX}/${TRIES_MAX}): it goes back to no cook and goes on to its merge, its gates and CI green. The pass's remaining remarks, kept here for a later ticket:\n\n${remarks}`);
    await mergeOrAsk({ ...chef(issue), merge: (one, n, head) => merge(one, n, head).catch(unlessTemporary((error) => toCook(`the merge failed: ${error.message}`, false).then(() => false))) }, issue, pr.number, judged, parseTrifecta(run.result), run.result);
  }
  const chef = (issue: Issue): ChefKitchen => ({ act, git, clone: options.clone, base: baseFor(issue), branch: issue.labels.includes(LABELS.epic) ? epicBranch(issue.number) : branchFor(issue.number), zones: baseFor(issue) !== base ? [] : decided(settings()).zones, chefRelease: decided(settings()).release, judges: decided(settings()).judges, design: baseFor(issue) === base && decided(settings()).design ? settings() : null, comments: (n) => act.comments(n), merge, log, imageLink: act.imageLink });
  async function merge(issue: Issue, pr: number, head: string) {
    if (await served.closedAsDuplicate(issue.number, pr)) return false;
    await act.merge(pr, head);
    const notClosed = unlessTemporary((error) => log(`#${issue.number} not closed — ${error.message}`));
    await served.merged(issue.number, pr).catch(notClosed);
    await closeMergedChild(act, issue).catch(notClosed);
    await closeDelivered(act, issue, pr, options.settings?.()?.providers ?? GITHUB).catch(notClosed);
    await act.labels(issue.number, [], [LABELS.inPass, LABELS.approved]).catch(unlessTemporary(() => ""));
    await tickets.remove(issue.number).catch(() => "");
    log(`#${issue.number} merged (PR #${pr})`);
    return true;
  }
  async function execute(action: Action, issues: Map<number, Issue>, prs: Map<number, PullRequest>) {
    const issue = "issue" in action ? issues.get(action.issue) : undefined;
    const red = action.kind === "send-back" || action.kind === "epic-child" ? prs.get("issue" in action ? action.issue : action.epic) : undefined;
    if (red?.checks === "failure" && !red.conflicting && !silent(issues.get(red.issue) as Issue, red, now())) {
      const only = await againstBase(issues.get(red.issue) as Issue, red); if (only === null) return;
      if (only.length > 0 && (action.kind === "send-back" || action.kind === "epic-child")) action = { ...action, reason: redReason({ failing: only }) };
      if (action.kind === "send-back") { const { reason } = action; return redTry(issue as Issue, red, reason, () => failing(red.number), (details, counts) => sendBack(issue as Issue, reason, counts, details, true)); }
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
        const pr = prs.get(action.issue);
        if (pr !== undefined && issue?.labels.includes(LABELS.approved) && (await onChefAnswer(chef(issue), issue, pr, issues))) return;
        if (await answeredBlock(act, action.issue)) return log(`#${action.issue} not taken: the chef's answer cannot lift what blocks it`);
        if (decided(settings()).design && sketchesState(await commentsOf(action.issue)).kind === "asked") return act.labels(action.issue, [LABELS.parkedChef]);
        let step = "prepare the ticket's repository"; openNow = new Set(issues.keys());
        try {
          const wt = await onDisk(() => tickets.prepare(action.issue, branchFor(action.issue), baseFor(issue)));
          step = "read the ticket and its pull requests on the code host";
          const ticket = await act.text(action.issue);
          const input = text.cook({ issue: action.issue, base: baseFor(issue), worktree: wt, aside: tickets.aside(action.issue), ticket, pr: pr?.number ?? 0, ci: await ciFiles(wt, pr, issue?.epic), tools: toolsHelp(issue?.tools), remote: await act.pullsText([branchFor(action.issue), baseFor(issue), epicBranch(issue?.epic ?? action.issue)]), previous: pr === undefined ? "" : await act.previousReport(action.issue, pr.number, mask, log) });
          step = "start its cook";
          await act.labels(action.issue, [LABELS.taken]);
          startRun(runs, { kind: "cook", issue: action.issue, pr: null, worktree: wt }, options.launch("cook", wt, true, calibrationOf(issue?.labels ?? [], COOK), input, authorizesBrigade(ticket)));
        } catch (error) { if (timedOut(error) || isTemporary(error) || issue === undefined) throw error; if (isDiskFull(error)) { await disk([...issues.values()], true); throw error; } return takeFailed(issue, step, error as Error); }
        return log(`#${action.issue} taken`);
      }
      case "review": {
        const turnOf = generation, wt = await reviews.open(action.issue, issue?.labels.includes(LABELS.epic) ? epicBranch(action.issue) : branchFor(action.issue));
        const judged = await reviews.head(wt);
        const unseen = <T>(what: string, fallback: T) => (error: Error): T => { if (isTemporary(error) && (proofTemporary.set(action.issue, (proofTemporary.get(action.issue) ?? 0) + 1).get(action.issue) as number) <= 2) throw error; log(`#${action.issue} its proof could not be ${what}, the pass is launched with an unseen proof — ${error.message}`); return fallback; };
        const made = baseFor(issue) !== base || (await proving(issue as Issue, judged, wt).catch(unseen("made", true)));
        if (made === false || (made === "making" && fresh(action.issue))) return log(`#${action.issue} review held back (PR #${action.pr}): ${made === false ? "the pass cannot make its proof" : "its proof tool still runs, the other tickets go on"}`);
        const captures = await gate(issue as Issue, judged).catch(unseen("read", "")); proofTemporary.delete(action.issue), delete since[action.issue];
        if (captures === null) return log(`#${action.issue} review held back (PR #${action.pr}): its proof is not valid`);
        const input = text.pass({ issue: action.issue, base: baseFor(issue), pr: action.pr, ticket: await act.text(action.issue), description: await act.prBody(action.pr), captures: proofAgain.told(action.issue, judged, captures) }); if (turnOf !== generation) return;
        startRun(runs, { kind: "pass", issue: action.issue, pr: action.pr, worktree: wt }, options.launch("pass", wt, false, JUDGE, input));
        return reviewFailures.delete(action.issue), log(`#${action.issue} in review (PR #${action.pr})`);
      }
      case "manager": {
        const tickets = await Promise.all(action.issues.map((n) => act.text(n)));
        tickets.push(...await proofOfConceptRead(git, options.clone, base));
        startRun(runs, { kind: "manager", issue: null, pr: null, worktree: null, given: action.issues }, options.launch("manager", options.clone, false, JUDGE, text.manager({ tickets })));
        return log(`manager called on ${action.issues.map((n) => `#${n}`).join(", ")}`);
      }
      case "supervisor": {
        writeState(lastSupervisorFile, now());
        const { running } = listRuns(runs, log); await refreshClone((args) => git(options.clone, args), base, log);
        startRun(runs, { kind: "supervisor", issue: null, pr: null, worktree: null }, options.launch("supervisor", options.clone, false, JUDGE, text.supervisor({ issues: [...issues.values()], prs: [...prs.values()], running, now: now(), notTaken, proofs: proving.making(), passWaits: [...passWaits], ...(await mainFacts(act, base, [...issues.values()], mask, baseWorkflowFiles(git, options.clone, base))), defects: await kitchenDefects(gh), pulls: await act.pullsText(null), failing: steps.tell(), refusedDefects: refusedDefects.splice(0) })));
        return log("supervisor called");
      }
    }
  }
  let openNow = new Set<number>();
  const onDisk = diskGuard(options.worktrees, () => sweepClosedWorktrees(openNow, true), (args) => git(options.clone, args), log);
  const closeMergedTickets = mergedTicketSweep({ act, base, log }), served = servedTickets({ state: options.state, act, log }), sweepClosedWorktrees = worktreeSweeper({ act, git, clone: options.clone, worktrees: options.worktrees, runs, now, log });
  const warnNoCi = noCiWatch({ file: join(options.state, "no-ci.json"), act, now, log }), unstickCi = stuckCiWatch({ file: join(options.state, "stuck-ci.json"), act, now, log });
  const publishAllowlist = allowlistPublisher(join(options.state, KITCHEN_ALLOWLIST), base, (args) => git(options.clone, args), log, () => options.settings?.()?.providers, () => endpointHosts(process.env.BRIGADE_STATION_SETTINGS)); const publishPlans = cookPlans({ act, mask, log });
  const rerunMain = mainRerun({ file: join(options.state, "main-reruns.json"), head: () => act.headOf(base), waitedFor: mainRunnerWait({ state: options.state, act, now, log }), act, log });
  const closer = closerOf({ act, git, clone: options.clone, base, now, log });
  const logWaiting = waitingLog(log), logIdle = idleLog(log), noteHeld = heldNotice({ comments: commentsOf, comment: act.comment, log }), onTemporary = temporaryErrors({ act, log }), stuckTakes = takeStuck({ comments: commentsOf, comment: act.comment, mask, log });
  const toolsHeld = options.tools === undefined ? undefined : toolsGate({ ...options.tools, settings, comments: commentsOf, comment: act.comment });
  const upkeepHeld = async (actions: Action[], issues: readonly Issue[]) => toolsHeld === undefined ? actions : toolsHeld.hold(actions, issues).catch((error: Error) => { log(`the tickets lacking a tool could not be told — ${error.message}`); return actions; });
  const sinceFile = join(options.state, "proof-since.json"); let since: Record<number, number> = readState(sinceFile, {}, log), fresh = (n: number) => now() - (since[n] ?? now()) < 18e5, reviewFailedAt = new Map<number, number>(), proofTemporary = new Map<number, number>(), reviewFailures = new Map<number, number>();
  let labelled = false, ticketsMoved = options.moveTickets === undefined;
  let stuckReasons: ReadonlyMap<number, string> = new Map();
  let notTaken: ReadonlyMap<number, string> = new Map(); const passWaits = new Set<number>(); const refusedDefects: string[] = [];
  const waited = new Set<string>();
  let diskFull = false;
  let waitedQuota = false;
  const steps = failingSteps(join(options.state, "failing-steps.json"), now, log);
  const stepLimit = options.stepLimitMs ?? 5 * 60_000, upkeep = (step: () => Promise<unknown>, what: string) => bounded(step, what, stepLimit).then(steps.ok(what), steps.failed(what));
  const epicDeps = { act, git, clone: options.clone, worktrees: options.worktrees, base, log }; let generation = 0;
  async function turn() { const mine = ++generation, superseded = () => generation !== mine;
    await upkeep(publishAllowlist, "the allowlist could not be published");
    if (!labelled) await act.ensureLabels([LABELS.ready, LABELS.taken, LABELS.inPass, LABELS.parkedChef, LABELS.parked, LABELS.approved, LABELS.epic, "try:1", "try:2"]), (labelled = true);
    const listed = listRuns(runs, log); await upkeep(() => publishPlans([...listed.running, ...listed.finished]), "the cooks' plans could not be published");
    let state = seen(await keepEpicLabels(await act.queue(), act, log));
    ({ epicBranches } = state);
    if (listed.finished.length > 0) {
      await upkeep(() => unstickCi(state), "a pending CI could not be started again");
      const issues = new Map(state.issues.map((issue) => [issue.number, issue])), prs = new Map(state.prs.map((pr) => [pr.issue, pr]));
      for (const run of listed.finished) { if (superseded()) return;
        const issue = run.issue === null ? undefined : issues.get(run.issue);
        try { options.finished?.(run); } catch (error) { log(`${run.name} ended, its quota could not be read — ${(error as Error).message}`); }
        try {
          const dropped = await droppedRun(run, issue, prs.has(run.issue as number), answers.held, now()); if (dropped !== null) log(`${run.name} ${dropped}`); else if (run.kind === "cook" || run.kind === "pass") { let waiting = false; if (!(await answers.apply(run, issue, async () => { if (run.kind === "cook") waiting = (await onCookEnd(run, issue)) === "wait"; else await onPassEnd(run, issue, prs.get(run.issue as number) ?? answers.merged(run)); })) || waiting) continue; }
          else await applyManagerEnd(run, { apply: (actions, resume, failed, save) => applyAgentActions(steady.unless(run.kind, actions), { act, issues, log, who: run.kind, base, gh, repo, resume, failed, save, proofs: [...proving.making(), ...passWaits], refuseDefect: (why) => refusedDefects.push(why) }), onTemporary, managerRetry, issues, log });
        } catch (error) {
          log(`${run.name} ended, its outcome could not be applied — ${(error as Error).message}`);
          if (timedOut(error)) continue;
          if (error instanceof SplitStopped && (await replayStoppedSplit(run.dir, error, { act, log }))) continue;
        }
        await upkeep(async () => {
          if (run.worktree !== null) reviews.close(run.worktree);
          await recordCost(run, issue, act, options.state, log);
        }, `${run.name} ended, it could not be cleared up`);
        await upkeep(async () => forget(run), `${run.name} ended, it could not be put away`);
      }
      for (const start of resumed.splice(0)) await upkeep(async () => start(), "a cook could not start again in place");
      state = seen(await keepEpicLabels(await act.queue(), act, log));
    }
    const busy = listRuns(runs, log).running.flatMap((run) => (run.issue === null ? [] : [run.issue]));
    if (!ticketsMoved && options.moveTickets !== undefined) ticketsMoved = await moveAtStart({ worktrees: options.worktrees, clone: options.clone, git, sandbox: options.sandbox, log, busy }, state.issues, act, mask);
    const publishing = kept.waiting(), issues = new Map(state.issues.map((issue) => [issue.number, issue]));
    await upkeep(() => kept.retry(issues), "the kept deliveries could not be retried");
    await upkeep(rerunMain, "a red main could not be run again");
    await upkeep(() => disk(state.issues), "the station's disk could not be watched"); await upkeep(() => warnNoCi(state), "the pull requests without a CI could not be watched"); await watchReviewImages(options); await upkeep(() => unstickCi(state), "a pending CI could not be started again");
    await upkeep(() => closeMergedTickets(state.issues, state.prs, new Set([...Object.values(listRuns(runs, log)).flat().flatMap((run) => (run.issue === null ? [] : [run.issue])), ...publishing])), "the tickets of merged pull requests could not be closed");
    await upkeep(() => served.sweep(state.issues, state.prs, new Set(busy)), "the pull requests of closed or served tickets could not be closed");
    await upkeep(async () => logWaiting(state.issues, state.prs), "the waiting tickets could not be logged");
    await upkeep(() => closeFinishedEpics(state.issues, (n) => act.comments(n), act, log, state.epicBranches), "the finished epics could not be closed");
    await upkeep(() => keepEpicBranchesGreen(state, { ...epicDeps, mask }), "the epic branches could not be kept green");
    await upkeep(() => syncEpicBranches(state, { ...epicDeps, state: options.state, now }), "the epic branches could not be synced");
    await upkeep(() => openFinishedEpics(state, epicDeps), "the finished epics could not be opened");
    await upkeep(() => backToThePass(state, act, log), "the epics could not go back to the pass"); await upkeep(() => failedProofsAgain({ git, clone: options.clone, act, log, comments: (n) => act.comments(n), base: baseFor, branch: (one) => branchFor(one.number), settings }, state.issues), "the proofs failed on the base could not be made again");
    const going = (kind: string) => (r: Run) => r.kind === kind && !answers.held(r), live = () => Object.values(listRuns(runs, log)).flat();
    if (superseded()) return; const running = live(), held = running.filter(answers.held), heldIssues = held.map((run) => run.issue as number), waiting = settings() === null;
    const making = proving.making(); for (const n of making) since[n] ??= now(); for (const { number: n, labels } of state.issues) if (!labels.includes(LABELS.inPass)) delete since[n]; writeState(sinceFile, since);
    if (!waiting) for (const key of waited) if (/^(review|take) /.test(key)) waited.delete(key);
    const context = {
      places: options.places(),
      running: {
        cooks: running.filter(going("cook")).map((run) => run.issue as number),
        passes: running.filter(going("pass")).map((run) => run.issue as number),
        manager: running.some((run) => run.kind === "manager"),
        supervisor: running.some((run) => run.kind === "supervisor") || steady.held(),
        publishing: [...publishing, ...heldIssues],
        heldReviews: [...reviewFailedAt].flatMap(([n, at]) => (now() - at < REVIEW_RETRY_MS ? [n] : [])).concat(heldIssues, making.filter(fresh)),
      },
      now: now(),
      lastSupervisor: lastSupervisor(),
      supervisorEveryMs: options.supervisorEveryMs ?? 15 * 60_000,
      served: served.tickets(),
    };
    passWaits.clear(); const decided = await upkeepHeld(decide(state.issues, state.prs, context), state.issues);
    const takeFailed = new Set<number>();
    await upkeep(async () => { notTaken = new Map([...readyReasons(state.issues, state.prs, context, decided.filter((action) => action.kind === "take").length)].filter(([n]) => !decided.some((action) => action.kind === "take" && action.issue === n)).concat([...stuckReasons].filter(([n]) => decided.some((action) => action.kind === "take" && action.issue === n)))); logIdle(state.issues, state.prs, decided, context); await noteHeld(notTaken, context, decided); }, "the idle kitchen could not be explained");
    const { bavail, bsize } = statfsSync(options.state), mb = options.freeMb?.() ?? (bavail * bsize) / 1e6;
    if (mb < 500 && !diskFull) log(`the station's disk is full: ${Math.floor(mb)} MB free, 500 needed`);
    diskFull = mb < 500; const repairing = new Set<number>(); if (waiting) for (const action of decided) if (action.kind === "review" && await repairsSettings(state.prs.find((pr) => pr.issue === action.issue))) repairing.add(action.issue);
    const actions = decided.filter((action) => {
      if (diskFull && ["take", "review", "manager", "supervisor"].includes(action.kind)) return false;
      const quota = options.quotaWait?.();
      if (quota != null && ["take", "review", "manager", "supervisor"].includes(action.kind)) { if (!waitedQuota) log(typeof quota === "string" ? quota : `no agent starts until ${new Date(quota).toISOString()}: the engine's quota is used up and no fallback engine is set`); waitedQuota = true; return false; }
      const skipped = waiting && !(action.kind === "review" && repairing.has(action.issue)) && (action.kind === "review" || (action.kind === "take" && state.issues.find((one) => one.number === action.issue)?.labels.includes(LABELS.approved))), n = (action as { issue: number }).issue, id = `${action.kind} ${n}`;
      if (skipped && !waited.has(id)) { waited.add(id); log(`#${n} ${action.kind} skipped: kitchen.json cannot be read`); if (action.kind === "review") void saySettingsHold(commentsOf, act.comment, n).catch(() => undefined); }
      return !skipped;
    });
    if (options.quotaWait?.() == null) waitedQuota = false;
    for (const issue of state.issues) issues.set(issue.number, issue);
    const prs = new Map(state.prs.map((pr) => [pr.issue, pr]));
    for (const action of actions) { if (superseded()) return; if (action.kind === "review" && live().filter(going("pass")).length >= (options.passPlaces ?? 2)) { passWaits.add(action.issue); continue; }
      try {
        await (action.kind === "review" ? bounded(() => execute(action, issues, prs), `the pass of #${action.issue}`, stepLimit) : execute(action, issues, prs));
      } catch (error) {
        if (action.kind === "review") { reviewFailedAt.set(action.issue, now()); const failures = (reviewFailures.get(action.issue) ?? 0) + 1; reviewFailures.set(action.issue, failures); const passing = isTemporary(error); if (failures >= (passing ? 6 : 3) && issues.has(action.issue)) { reviewFailures.delete(action.issue); await sendBack(issues.get(action.issue) as Issue, `its pass could not be started ${passing ? "six" : "three"} turns in a row: ${(error as Error).message}`, !passing).catch(() => ""); } }
        if (action.kind === "take") { takeFailed.add(action.issue); stuckTakes.failed(action.issue, error as Error); }
        log(`${action.kind}${"issue" in action ? ` #${action.issue}` : ""} failed — ${(error as Error).message}`);
      }
    }
    await upkeep(async () => { stuckReasons = await stuckTakes.stuck(decided, takeFailed); notTaken = new Map([...notTaken, ...stuckReasons]); }, "the takes that fail could not be explained");
    await upkeep(() => sweepClosedWorktrees(new Set(issues.keys())), "the worktrees of closed tickets could not be swept");
    await closer.run();
  }

  return { turn, closer: closer.reason };
}
