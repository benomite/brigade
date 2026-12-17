// Which service holds a project's tickets, and the store, the link and the client that follow from it; the rest of the app asks here and never names a provider.
import { githubTickets } from "./github.ts";
import { gitlabTickets, gitlabIssueUrl } from "./gitlab.ts";
import type { TicketStore, Writer } from "./store.ts";

export type TicketProvider = "github" | "gitlab";
export const providerOf = (value: unknown): TicketProvider => (value === "gitlab" ? "gitlab" : "github");

// The project's ticket store; `read` and `write` speak the provider's REST paths (`/repos/…` on GitHub, `/projects/…` on GitLab).
export function ticketStore<T>(provider: TicketProvider | undefined, repository: string, read: (path: string) => Promise<T>, write?: Writer): TicketStore<T> {
  return provider === "gitlab" ? gitlabTickets(repository, read, write) : githubTickets(repository, read, write);
}

// Where a ticket opens: github.com/<repository>/issues/<n>, gitlab.com/<project>/-/issues/<n>.
export const ticketUrl = (provider: TicketProvider | undefined, repository: string, ticket: number): string => (provider === "gitlab" ? gitlabIssueUrl(repository, ticket) : `https://github.com/${repository}/issues/${ticket}`);
