import { githubCodeHost } from "./github/github.ts";
import type { CodeHost } from "./host.ts";
import { hostReader } from "./reader.ts";
import { gitlabCodeHost, type TicketsAt } from "./gitlab/gitlab.ts";
import { gitlabTicketStore, githubTicketStore, type TicketStore } from "../ticket-store/index.ts";
import type { Gestures } from "../kitchen/index.ts";
import { GITHUB } from "../shared/index.ts";
import { gitlabApi, type Gl } from "./gitlab/api.ts";
import { issuesUrlOf } from "./links.ts";
import type { Gh } from "./github/gh.ts";
export type Provider = "github" | "gitlab";
export type Declared = { ticketStore: Provider; codeHost: Provider };
export type Transports = { gh: Gh; gl: Gl };
export type Adapters = { ticketStore: Partial<Record<Provider, (transports: Transports, repo: string, declared: Declared, codeRepo: string) => TicketStore>>; codeHost: Partial<Record<Provider, (transports: Transports, repo: string, ticketsAt: TicketsAt) => CodeHost>> };
export const ADAPTERS: Adapters = { ticketStore: { github: (transports, repo, declared, codeRepo) => githubTicketStore(transports.gh, repo, declared.codeHost === "gitlab" ? hostReader("gitlab", transports, codeRepo) : undefined), gitlab: (transports, repo, declared, codeRepo) => gitlabTicketStore(transports.gl, repo, hostReader(declared.codeHost, transports, codeRepo)) }, codeHost: { github: ({ gh }, repo, ticketsAt) => githubCodeHost(gh, repo, ticketsAt), gitlab: ({ gl }, repo, ticketsAt) => gitlabCodeHost(gl, repo, ticketsAt) } };
export const ticketsAtOf = (declared: Declared, repo: string, ticketsRepo: string): TicketsAt =>
  declared.ticketStore === declared.codeHost && ticketsRepo === repo ? undefined : issuesUrlOf(declared.ticketStore, ticketsRepo);
const SERVICE = { ticketStore: "the ticket store (tickets)", codeHost: "the code host (code, deliveries and CI)" };
function adapterOf<K extends keyof Adapters>(service: K, provider: Provider, adapters: Adapters): NonNullable<Adapters[K][Provider]> {
  const adapter = adapters[service][provider];
  if (adapter === undefined) throw new Error(`${SERVICE[service]} is declared on ${provider === "gitlab" ? "GitLab" : provider}, which Brigade does not serve yet for it (.brigade/kitchen.json "${service}")`);
  return adapter as NonNullable<Adapters[K][Provider]>;
}
export const gestures = (gh: Gh, repo: string, providers: () => Declared = () => GITHUB, gl: Gl = gitlabApi(process.env), adapters: Adapters = ADAPTERS, ticketsRepo: string = repo): Gestures => {
  const current = (): Gestures => {
    const declared = providers();
    return { ...adapterOf("ticketStore", declared.ticketStore, adapters)({ gh, gl }, ticketsRepo, declared, repo), ...adapterOf("codeHost", declared.codeHost, adapters)({ gh, gl }, repo, ticketsAtOf(declared, repo, ticketsRepo)) };
  };
  type Gesture = (...args: unknown[]) => unknown;
  return Object.fromEntries(Object.keys(current()).map((name) => [name, (...args: unknown[]) => (current() as unknown as Record<string, Gesture>)[name]!(...args)])) as unknown as Gestures;
};
