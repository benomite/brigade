// The two services a project added from the app runs on (docs/seams.md): where its tickets live and where its code lives, GitHub or
// GitLab each. Tickets follow the code unless the chef asks for the mix; a project that says nothing is GitHub's on both.
// The main process's side: the local copy, the setup, the gestures and the request read the project through it. The view has its own
// (vue/addition-project/services.js): the view does not import the main process.
export type Provider = "github" | "gitlab";
export type Services = { ticketStore: Provider; codeHost: Provider };
export const GITHUB_ON_BOTH: Services = { ticketStore: "github", codeHost: "github" };
export const providerNamed = (value: unknown): Provider => (value === "gitlab" ? "gitlab" : "github");
export const servicesOf = (value: { ticketStore?: unknown; codeHost?: unknown } | undefined): Services => ({ ticketStore: providerNamed(value?.ticketStore), codeHost: providerNamed(value?.codeHost) });
export const usesGitLab = (services: Services): boolean => services.ticketStore === "gitlab" || services.codeHost === "gitlab";
export const NAMES_OF_PROVIDERS: Record<Provider, string> = { github: "GitHub", gitlab: "GitLab" };

// A GitHub repository is `<owner>/<name>`; a gitlab.com project is its path, `<group>[/<subgroup>…]/<project>`.
const GITHUB_REPOSITORY = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9_.-]{1,100}$/;
const GITLAB_SEGMENT = /^[A-Za-z0-9_](?:[A-Za-z0-9_.-]{0,254})$/;
const dotted = (segment: string) => segment === "." || segment === ".." || segment.endsWith(".git") || segment.endsWith(".atom");
export const isGitHubRepository = (repository: string): boolean => GITHUB_REPOSITORY.test(repository) && !dotted(repository.split("/")[1] ?? "");
export function isGitLabProject(path: string): boolean {
  const segments = path.split("/");
  return segments.length >= 2 && segments.length <= 20 && segments.every((segment) => GITLAB_SEGMENT.test(segment) && !dotted(segment));
}
export const isRepositoryOf = (provider: Provider, repository: string): boolean => (provider === "gitlab" ? isGitLabProject(repository) : isGitHubRepository(repository));

// The address a copy is cloned from, and where a project is read in a browser.
export const cloneAddressOf = (provider: Provider, repository: string): string => `https://${provider}.com/${repository}.git`;
export const pageOf = (provider: Provider, repository: string): string => `https://${provider}.com/${repository}`;
