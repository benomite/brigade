// A delivery the kitchen could not publish (its push or its pull request failed) is kept on disk and never cooked
// again: at each turn, and after a restart, the kitchen retries only the step that failed. Only a failure a
// cook can change goes back to a cook; three failures in a row on the same commit park the ticket for the supervisor.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isParked, LABELS, type Issue } from "./kitchen/decide.ts";
import { branchOf } from "./code-host/github/github.ts";
import { type Gestures } from "./kitchen/github.ts";
import type { Git } from "./kitchen/kitchen.ts";
import { SKETCHES_OPENING, sketchesState } from "./shared/design/decisions.ts";
import { requestMarker } from "./shared/design/review-file.ts";
import { timedOut } from "./worktree-git.ts";

export const PUBLISH_ATTEMPTS_MAX = 3;
const MIN_REPORT = 40; // under this many characters, a cook's last message is not a report
// A push the remote refuses for what the branch holds (a hook, a rule, a branch that moved): only a cook changes it.
const COOK_FIXES = /\[(?:remote )?rejected\]|hook declined|non-fast-forward|stale info|fetch first|conflict/i;

// `pushed`: `head` is on the remote, only the pull request is left. `toCook`: a cook was sent to change the failure.
// `sketches`: a round of sketches (spec 8.6): no pull request, a request to the chef and `parked:chef` instead.
export type KeptDelivery = { issue: number; head: string; base: string; report: string; attempts: number; error: string; pushed: boolean; toCook: boolean; parked: boolean; sketches?: { question: string; images: string } };
type Context = { dir: string; clone: string; git: Git; act: Gestures; mask: (raw: string) => string; log: (line: string) => void; toCook: (issue: Issue, reason: string) => Promise<void>; comments: (issue: number) => Promise<string[]> };

export function keptDeliveries({ dir, clone, git, act, mask, log, toCook, comments }: Context) {
  mkdirSync(dir, { recursive: true });
  const file = (issue: number) => join(dir, `${issue}.json`);
  const save = (kept: KeptDelivery) => writeFileSync(file(kept.issue), JSON.stringify(kept));
  const read = (issue: number): KeptDelivery | null => {
    try { return JSON.parse(readFileSync(file(issue), "utf8")) as KeptDelivery; } catch { return null; }
  };
  // Delivered during this turn's cook ends: not retried in the same turn.
  const justTried = new Set<number>();
  const all = () => readdirSync(dir).flatMap((name) => (/^\d+\.json$/.test(name) ? [read(Number(name.slice(0, -5)))] : [])).filter((kept) => kept !== null);

  // The request first, then `parked:chef`, then `taken` off: a kitchen stopped between two steps finds the request standing and does the rest.
  async function askSketches(kept: KeptDelivery, sketches: { question: string; images: string }, issue: Issue) {
    const state = sketchesState(await comments(issue.number));
    if (!(state.kind === "asked" && state.head === kept.head && state.images === sketches.images)) await act.comment(issue.number, `${SKETCHES_OPENING}${sketches.question}`, `\n\n${requestMarker({ kind: "sketches", head: kept.head, images: sketches.images })}`);
    await act.labels(issue.number, [LABELS.parkedChef]);
    await act.labels(issue.number, [], [LABELS.taken]);
    rmSync(file(issue.number), { force: true });
    log(`#${issue.number} sketches published, waiting for the chef`);
  }

  async function publish(kept: KeptDelivery, issue: Issue) {
    let pushed = kept.pushed;
    try {
      if (!pushed) await git(clone, ["push", "--quiet", "--force-with-lease", "origin", `${kept.head}:refs/heads/${branchOf(issue.number)}`]);
      pushed = true;
      if (kept.sketches !== undefined) return await askSketches(kept, kept.sketches, issue);
      const unreached = await act.openPr(issue.number, kept.base, issue.title, kept.report.length < MIN_REPORT ? "" : kept.report);
      // A report that does not reach the description is said on the ticket, never left as a silent `Closes #N`.
      const lost = kept.report.length < MIN_REPORT ? `delivered without a report (${kept.report.length} characters): the PR description stays as it is` : unreached;
      if (lost !== "") {
        log(`#${issue.number} ${lost}`);
        await act.comment(issue.number, `The kitchen: ${lost}.`).catch(() => "");
      }
      await act.labels(issue.number, [LABELS.inPass], [LABELS.taken]);
      rmSync(file(issue.number), { force: true });
      log(`#${issue.number} delivered`);
    } catch (error) {
      const message = mask((error as Error).message);
      // A push stopped at its time limit is no attempt: it is retried, with no count.
      const failed = { ...kept, pushed, attempts: kept.attempts + (timedOut(error) ? 0 : 1), error: message, toCook: false };
      save(failed);
      if (failed.attempts >= PUBLISH_ATTEMPTS_MAX) {
        await act.labels(issue.number, [LABELS.parked], [LABELS.taken, LABELS.inPass]);
        await act.comment(issue.number, `Parked for the supervisor: its delivery (commit ${kept.head}) could not be published ${failed.attempts} times in a row. It is kept: once unparked, the ticket publishes it again, with no cook. The error:\n\n\`\`\`\`\n${message.replaceAll("````", "` ` ` `")}\n\`\`\`\``);
        save({ ...failed, parked: true });
        return log(`#${issue.number} parked for the supervisor: its delivery could not be published ${failed.attempts} times — ${message}`);
      }
      if (!pushed && !timedOut(error) && COOK_FIXES.test(message)) {
        save({ ...failed, toCook: true });
        return toCook(issue, `its delivery could not be pushed, and only a cook can change that (attempt ${failed.attempts}/${PUBLISH_ATTEMPTS_MAX}): ${message}`);
      }
      log(`#${issue.number} not published (attempt ${failed.attempts}/${PUBLISH_ATTEMPTS_MAX}), retried without a cook — ${message}`);
    }
  }

  return {
    // A cook's committed work, fetched into the clone as `head`: kept first, then pushed from the clone. The same commit again keeps its count of failures.
    deliver: async (issue: Issue, head: string, base: string, report: string, sketches?: { question: string; images: string }) => {
      const old = read(issue.number);
      const same = old !== null && old.head === head;
      const kept = { issue: issue.number, head, base, report: same && report.length < MIN_REPORT ? old.report : report, attempts: same ? old.attempts : 0, error: "", pushed: same && old.pushed, toCook: false, parked: false, ...(sketches === undefined ? {} : { sketches: { question: mask(sketches.question), images: sketches.images } }) };
      save(kept);
      justTried.add(issue.number);
      await publish(kept, issue);
    },
    // The tickets whose delivery waits to be published: no cook is launched for them.
    waiting: () => all().filter((kept) => !kept.toCook).map((kept) => kept.issue),
    // At each turn: published again, unless its ticket is closed (forgotten), parked, or waits for a cook.
    retry: async (issues: Map<number, Issue>) => {
      for (const kept of all()) {
        const issue = issues.get(kept.issue);
        if (issue === undefined) rmSync(file(kept.issue), { force: true });
        // Sketches whose request and `parked:chef` are there are published: only the `taken` label may be left.
        if (issue !== undefined && kept.sketches !== undefined && issue.labels.includes(LABELS.parkedChef) && !justTried.has(kept.issue)) {
          await act.labels(issue.number, [], [LABELS.taken]).then(() => rmSync(file(kept.issue), { force: true }), (error: Error) => log(`#${issue.number} kept sketches not finished — ${error.message}`));
          continue;
        }
        if (issue === undefined || kept.toCook || isParked(issue) || justTried.has(kept.issue)) continue;
        if (kept.parked) log(`#${issue.number} unparked: its kept delivery is published again, with no cook`);
        await publish(kept.parked ? { ...kept, attempts: 0, parked: false } : kept, issue).catch((error: Error) => log(`#${issue.number} kept delivery not retried — ${error.message}`));
      }
      justTried.clear();
    },
  };
}
