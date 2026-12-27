import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { readState, writeState, type Git, SKETCHES_OPENING, sketchesState, requestMarker, timedOut, LABELS } from "../shared/index.ts";
import { isParked, type Issue, type Gestures, parkForSupervisor } from "../kitchen/index.ts";

export const PUBLISH_ATTEMPTS_MAX = 3;
const MIN_REPORT = 40;
const COOK_FIXES = /\[(?:remote )?rejected\]|hook declined|non-fast-forward|stale info|fetch first|conflict/i;

export type KeptDelivery = { issue: number; head: string; base: string; report: string; attempts: number; error: string; pushed: boolean; toCook: boolean; parked: boolean; sketches?: { question: string; images: string } };
type Context = { branchFor: (issue: number) => string; dir: string; clone: string; git: Git; act: Gestures; mask: (raw: string) => string; log: (line: string) => void; toCook: (issue: Issue, reason: string) => Promise<void>; comments: (issue: number) => Promise<string[]> };

export function keptDeliveries({ branchFor, dir, clone, git, act, mask, log, toCook, comments }: Context) {
  mkdirSync(dir, { recursive: true });
  const file = (issue: number) => join(dir, `${issue}.json`);
  const save = (kept: KeptDelivery) => writeState(file(kept.issue), kept);
  const read = (issue: number) => readState<KeptDelivery | null>(file(issue), null, log);
  const justTried = new Set<number>();
  const all = () => readdirSync(dir).flatMap((name) => (/^\d+\.json$/.test(name) ? [read(Number(name.slice(0, -5)))] : [])).filter((kept) => kept !== null);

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
      if (!pushed) await git(clone, ["push", "--quiet", "--force-with-lease", "origin", `${kept.head}:refs/heads/${branchFor(issue.number)}`]);
      pushed = true;
      if (kept.sketches !== undefined) return await askSketches(kept, kept.sketches, issue);
      const short = kept.report.length < MIN_REPORT;
      const unreached = await act.openPr(issue.number, kept.base, issue.title, short ? "" : kept.report, branchFor(issue.number));
      const lost = short ? `delivered without a report (${kept.report.length} characters): the PR description stays as it is` : unreached;
      if (lost !== "") {
        log(`#${issue.number} ${lost}`);
        await act.comment(issue.number, `The kitchen: ${lost}.`).catch(() => "");
      }
      await act.labels(issue.number, [LABELS.inPass], [LABELS.taken]);
      rmSync(file(issue.number), { force: true });
      log(`#${issue.number} delivered`);
    } catch (error) {
      const message = mask((error as Error).message);
      const failed = { ...kept, pushed, attempts: kept.attempts + (timedOut(error) ? 0 : 1), error: message, toCook: false };
      save(failed);
      if (failed.attempts >= PUBLISH_ATTEMPTS_MAX) {
        await parkForSupervisor(act, issue.number, `its delivery (commit ${kept.head}) could not be published ${failed.attempts} times in a row. It is kept: once unparked, the ticket publishes it again, with no cook. The error:\n\n\`\`\`\`\n${message.replaceAll("````", "` ` ` `")}\n\`\`\`\``);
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
    deliver: async (issue: Issue, head: string, base: string, report: string, sketches?: { question: string; images: string }) => {
      const old = read(issue.number);
      const same = old !== null && old.head === head;
      const kept = { issue: issue.number, head, base, report: same && report.length < MIN_REPORT ? old.report : report, attempts: same ? old.attempts : 0, error: "", pushed: same && old.pushed, toCook: false, parked: false, ...(sketches === undefined ? {} : { sketches: { question: mask(sketches.question), images: sketches.images } }) };
      save(kept);
      justTried.add(issue.number);
      await publish(kept, issue);
    },
    waiting: () => all().filter((kept) => !kept.toCook).map((kept) => kept.issue),
    retry: async (issues: Map<number, Issue>) => {
      for (const kept of all()) {
        const issue = issues.get(kept.issue);
        if (issue === undefined) rmSync(file(kept.issue), { force: true });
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
