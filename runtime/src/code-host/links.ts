// Where a person reads an issue, a delivery, a commit or a branch, or loads an image of a commit of a project: the one place that writes a code host's URLs (`docs/seams.md`).
export type HostName = "github" | "gitlab";
export type Links = { issue: (n: number) => string; delivery: (n: number) => string; commit: (sha: string) => string; branch: (name: string) => string; image: (sha: string, path: string) => string };
const BASES: Record<HostName, { site: string; issue: string; delivery: string; commit: string; branch: string; image: string }> = {
  github: { site: "https://github.com", issue: "issues", delivery: "pull", commit: "commit", branch: "tree", image: "blob" },
  gitlab: { site: "https://gitlab.com", issue: "-/issues", delivery: "-/merge_requests", commit: "-/commit", branch: "-/tree", image: "-/raw" },
};
export const linksOf = (host: HostName, repo: string): Links => {
  const one = BASES[host], at = (kind: string, rest: string | number) => `${one.site}/${repo}/${kind}/${rest}`;
  return { issue: (n) => at(one.issue, n), delivery: (n) => at(one.delivery, n), commit: (sha) => at(one.commit, sha), branch: (name) => at(one.branch, name.split("/").map(encodeURIComponent).join("/")), image: (sha, path) => `${at(one.image, `${sha}/${path}`)}${host === "github" ? "?raw=true" : ""}` };
};
// The issues of a project, as the prefix a ticket's number is appended to.
export const issuesUrlOf = (host: HostName, repo: string): string => linksOf(host, repo).issue(0).replace(/0$/, "");
// Brigade's own repository (its rail, its defects and their fixes) is served by this host.
export const brigadeLinks = (repo: string): Links => linksOf("github", repo);
