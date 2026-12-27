import { readState, writeState, LABELS } from "../shared/index.ts";
import type { Issue, PullRequest, Gestures } from "../kitchen/index.ts";

export const NO_CI_GRACE_MS = 10 * 60_000, RECENT_CI_MS = 24 * 60 * 60_000;
export const NO_CI_TITLE = "Pull requests have no CI: their deliveries wait";
const NO_CI_BODY = "The kitchen's pull requests on this project have no check: it can tell no good delivery from a bad one, so it neither reviews nor merges them, and they wait.\n\nFix: a workflow on `pull_request` that plays the project's tests, with `permissions: contents: read` and no secret. This is the chef's decision: it can cost money on a private repository, and it runs the cooks' code.";

type Memory = { heads: Record<string, { head: string; at: number }>; checks: { pr: number; at: number } | null };
type State = { issues: Issue[]; prs: PullRequest[]; viewer?: string };
type Context = { file: string; act: Pick<Gestures, "open" | "close">; now: () => number; log: (line: string) => void };

export function noCiWatch({ file, act, now, log }: Context) {
  const told = new Set<string>();
  return async function warnNoCi({ issues, prs, viewer }: State) {
    const memory = readState<Memory>(file, { heads: {}, checks: null }, log);
    const at = now(), heads: Memory["heads"] = {};
    for (const pr of prs) {
      const head = `${pr.head ?? ""}${pr.conflicting ? " (conflicting)" : ""}`, seen = memory.heads[pr.number];
      heads[pr.number] = seen?.head === head ? seen : { head, at };
    }
    const checked = prs.find((pr) => pr.checks !== "none");
    const checks = checked === undefined ? memory.checks : { pr: checked.number, at };
    writeState(file, { heads, checks });
    const alerts = issues.filter((one) => one.title === NO_CI_TITLE);
    for (const alert of checked === undefined ? [] : alerts.filter((one) => viewer !== undefined && one.author === viewer && one.comments === 0)) {
      await act.close(alert.number, `Closed by the kitchen: PR #${checked?.number} has a check, so this project has a CI and this alert no longer holds.`)
        .then(() => log(`#${alert.number} closed: PR #${checked?.number} has a check, this project has a CI`), (error: Error) => log(`the no-CI issue #${alert.number} could not be closed — ${error.message}`));
    }
    const late = prs.filter((pr) => pr.checks === "none" && !pr.conflicting && at - (heads[pr.number] as { at: number }).at > NO_CI_GRACE_MS);
    if (late.length === 0) return;
    if (checks !== null && at - checks.at < RECENT_CI_MS) {
      for (const pr of late.filter((one) => !told.has(`${one.number} ${heads[one.number]?.head}`))) {
        told.add(`${pr.number} ${heads[pr.number]?.head}`);
        log(`PR #${pr.number} has no check ten minutes after its head was pushed, but PR #${checks.pr} had one: the project has a CI, the chef is not asked`);
      }
      return;
    }
    if (alerts.length > 0) return;
    await act.open(NO_CI_TITLE, NO_CI_BODY, [LABELS.parkedChef]).then((n) => log(`#${n} opened: this project's pull requests have no CI`), (error: Error) => log(`the no-CI issue could not be opened — ${error.message}`));
  };
}
