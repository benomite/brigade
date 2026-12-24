// The adapter each declared service is served by: the one place that names the providers, and builds the kitchen's gestures from them.
import { githubCodeHost } from "./github/github.ts";
import type { CodeHost } from "./host.ts";
import { hostReader } from "./reader.ts";
import { gitlabCodeHost, type TicketsAt } from "./gitlab/gitlab.ts";
import { gitlabTicketStore } from "../ticket-store/gitlab/gitlab.ts";
import { githubTicketStore } from "../ticket-store/github/github.ts";
import type { TicketStore } from "../ticket-store/store.ts";
import type { Gestures } from "../kitchen/gestures.ts";
import { GITHUB } from "../shared/providers.ts";
import { gitlabApi, type Gl } from "./gitlab/api.ts";
import { issuesUrlOf } from "./links.ts";
import type { Gh } from "./github/gh.ts";
// The services a project may declare, GitLab included: the adapters of GitLab are other tickets of the epic (#5759), so naming it fails with the service it leaves unserved.
export type Provider = "github" | "gitlab";
export type Declared = { ticketStore: Provider; codeHost: Provider };
export type Transports = { gh: Gh; gl: Gl };
// `repo`: the project the service is built on (the tickets' for the ticket store, the code's for the code host); `codeRepo`, the code's, for the ticket store that reads it. `ticketsAt`: where a delivery's ticket lives when it is not the code host's own project.
export type Adapters = { ticketStore: Partial<Record<Provider, (transports: Transports, repo: string, declared: Declared, codeRepo: string) => TicketStore>>; codeHost: Partial<Record<Provider, (transports: Transports, repo: string, ticketsAt: TicketsAt) => CodeHost>> };
// The adapter each declared service is served by (the project's `.brigade/kitchen.json`, shared/providers.ts): the one place that names the provider.
export const ADAPTERS: Adapters = { ticketStore: { github: (transports, repo, declared, codeRepo) => githubTicketStore(transports.gh, repo, declared.codeHost === "gitlab" ? hostReader("gitlab", transports, codeRepo) : undefined), gitlab: (transports, repo, declared, codeRepo) => gitlabTicketStore(transports.gl, repo, hostReader(declared.codeHost, transports, codeRepo)) }, codeHost: { github: ({ gh }, repo, ticketsAt) => githubCodeHost(gh, repo, ticketsAt), gitlab: ({ gl }, repo, ticketsAt) => gitlabCodeHost(gl, repo, ticketsAt) } };
// Where the number of a ticket is appended to name it in full, when the tickets are not on the code host's own project (another provider, or another repository); undefined when `#N` is the code host's own link.
export const ticketsAtOf = (declared: Declared, repo: string, ticketsRepo: string): TicketsAt =>
  declared.ticketStore === declared.codeHost && ticketsRepo === repo ? undefined : issuesUrlOf(declared.ticketStore, ticketsRepo);
const SERVICE = { ticketStore: "the ticket store (tickets)", codeHost: "the code host (code, deliveries and CI)" };
function adapterOf<K extends keyof Adapters>(service: K, provider: Provider, adapters: Adapters): NonNullable<Adapters[K][Provider]> {
  const adapter = adapters[service][provider];
  if (adapter === undefined) throw new Error(`${SERVICE[service]} is declared on ${provider === "gitlab" ? "GitLab" : provider}, which Brigade does not serve yet for it (.brigade/kitchen.json "${service}")`);
  return adapter as NonNullable<Adapters[K][Provider]>;
}
// `ticketsRepo`: the project of the tickets when they are not in `repo` (a mixed project).
// The kitchen's gestures on the services the project declares now: read at each gesture, because the declaration is read each turn. A declaration of a service not served yet fails here, at start.
export const gestures = (gh: Gh, repo: string, providers: () => Declared = () => GITHUB, gl: Gl = gitlabApi(process.env), adapters: Adapters = ADAPTERS, ticketsRepo: string = repo): Gestures => {
  const current = (): Gestures => {
    const declared = providers();
    return { ...adapterOf("ticketStore", declared.ticketStore, adapters)({ gh, gl }, ticketsRepo, declared, repo), ...adapterOf("codeHost", declared.codeHost, adapters)({ gh, gl }, repo, ticketsAtOf(declared, repo, ticketsRepo)) };
  };
  type Gesture = (...args: unknown[]) => unknown;
  return Object.fromEntries(Object.keys(current()).map((name) => [name, (...args: unknown[]) => (current() as unknown as Record<string, Gesture>)[name]!(...args)])) as unknown as Gestures;
};
