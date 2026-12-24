// Whose ticket the kitchen takes, read by the kitchen (code-host/registry.ts) and by the app's board (a skipped `fire` card says why).
export const TRUSTED = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
export const ACCEPTED = "accepted";
// The repository's own publication alert (`.github/workflows/publier-app.yml`, job `alerter`, or its watcher
// `publier-app-surveillant.yml` when the alerter never ran): only a workflow of the repository writes as GitHub Actions on
// it. GraphQL names the bot `github-actions`, REST `github-actions[bot]`.
const PUBLICATION_ALERT = /^publier-app: (\S+ was not published\b|the app was not published, a build failed or got no runner$)/;
const isPublicationAlert = (title: string, login: string | undefined, bot: boolean) => bot && login?.replace(/\[bot\]$/, "") === "github-actions" && PUBLICATION_ALERT.test(title);
// Its author writes to the repository, a writer labelled it `accepted`, or it is the publication alert.
export const trustedIssue = ({ association, labels, title, login, bot }: { association: string; labels: readonly string[]; title: string; login?: string; bot: boolean }) =>
  TRUSTED.has(association) || labels.includes(ACCEPTED) || isPublicationAlert(title, login, bot);
