export const TRUSTED = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
export const ACCEPTED = "accepted";
const PUBLICATION_ALERT = /^publier-app: (\S+ was not published\b|the app was not published, a build failed or got no runner$)/;
const isPublicationAlert = (title: string, login: string | undefined, bot: boolean) => bot && login?.replace(/\[bot\]$/, "") === "github-actions" && PUBLICATION_ALERT.test(title);
export const trustedIssue = ({ association, labels, title, login, bot }: { association: string; labels: readonly string[]; title: string; login?: string; bot: boolean }) =>
  TRUSTED.has(association) || labels.includes(ACCEPTED) || isPublicationAlert(title, login, bot);
