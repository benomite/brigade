// A PR with no check once its CI had time to start: the project has none. One issue says so, in the project, while it is open.
import { LABELS, type Issue, type PullRequest } from "./kitchen/decide.ts";
import type { Gestures } from "./kitchen/github.ts";

const NO_CI_GRACE_MS = 10 * 60_000, NO_CI_TITLE = "Pull requests have no CI: their deliveries wait";
const NO_CI_BODY = "The kitchen's pull requests on this project have no check: it can tell no good delivery from a bad one, so it neither reviews nor merges them, and they wait.\n\nFix: a workflow on `pull_request` that plays the project's tests, with `permissions: contents: read` and no secret. This is the chef's decision: it can cost money on a private repository, and it runs the cooks' code.";

export async function warnNoCi(state: { issues: Issue[]; prs: PullRequest[] }, k: { act: Pick<Gestures, "open">; now: () => number; log: (line: string) => void }) {
  if (!state.prs.some((pr) => pr.checks === "none" && k.now() - (pr.since ?? k.now()) > NO_CI_GRACE_MS) || state.issues.some((one) => one.title === NO_CI_TITLE && one.labels.includes(LABELS.parkedChef))) return;
  await k.act.open(NO_CI_TITLE, NO_CI_BODY, [LABELS.parkedChef]).then((n) => k.log(`#${n} opened: this project's pull requests have no CI`), (error: Error) => k.log(`the no-CI issue could not be opened — ${error.message}`));
}
