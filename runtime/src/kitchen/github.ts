// The `gh` transport, and the kitchen's two services (`../ticket-store/`, `../code-host/`) put side by side as the one set of gestures an agent's answer is applied with.
import { execFile } from "../shared/sans-invite.ts";
import { githubCodeHost } from "../code-host/github/github.ts";
import type { CodeHost } from "../code-host/host.ts";
import { hostReader } from "../code-host/reader.ts";
import { gitlabCodeHost, type TicketsAt } from "../code-host/gitlab/gitlab.ts";
import { gitlabTicketStore } from "../ticket-store/gitlab/gitlab.ts";
import { githubTicketStore } from "../ticket-store/github/github.ts";
import type { TicketStore } from "../ticket-store/store.ts";
import type { Issue } from "./decide.ts";
import { GITHUB } from "../shared/providers.ts";
import { gitlabApi, type Gl } from "./gitlab.ts";
import { blockedLast } from "../ask-chef.ts";
export type Gh = (args: string[], input?: string) => Promise<string>;
// A `gh` that never answers would stop the whole turn, silently, for every project after it: it is stopped after two minutes
// (`BRIGADE_GH_LIMIT_SECONDS`, a test's) and fails as a temporary error, which decides nothing (#5977).
export const ghCli = (bin: string, env: NodeJS.ProcessEnv): Gh => (args, input) =>
  new Promise((resolve, reject) => {
    const limit = Number(env.BRIGADE_GH_LIMIT_SECONDS || 120) * 1000;
    const child = execFile(bin, args, { env, maxBuffer: 64 * 1024 * 1024, timeout: limit, killSignal: "SIGKILL" }, (error, stdout, stderr) => (error ? reject(new Error(`gh ${args.slice(0, 3).join(" ")}: ${(error as { killed?: boolean }).killed === true ? `timed out after ${limit / 1000} s, its time limit` : stderr.trim() || error.message}`)) : resolve(stdout)));
    child.stdin?.on("error", () => {}); // a `gh` that exits before reading its input fails through the callback, never the kitchen (EPIPE)
    child.stdin?.end(input ?? "");
  });

// What the supervisor sees of the base branch (the last completed run of each workflow, whatever its name and trigger; its last merge) and of each parked ticket (its last comment). A read that fails says why.
export async function mainFacts(act: Pick<Gestures, "comments" | "baseFacts">, base: string, issues: Issue[], mask: (raw: string) => string = (raw) => raw, local?: Parameters<Gestures["baseFacts"]>[2]): Promise<{ main: string; parked: string[] }> {
  // A ticket the supervisor blocked on the chef's card is read too, by its last word, so it goes back on the rail once its cause is gone (#6059).
  const parked = issues.filter((one) => one.labels.includes("parked") || (one.labels.includes("parked:chef") && !one.labels.includes("approved"))).map(async (one) => {
    const last = (await act.comments(one.number).catch(() => [])).at(-1)?.body;
    if (!one.labels.includes("parked") && blockedLast(last) === undefined) return [];
    return [`#${one.number}: ${last?.slice(0, 1500) ?? "(no comment)"}${stuckEpic(one, issues) ? "\nSTUCK: this epic has no open child, so it waits for nothing; open the missing child (split on this epic)." : ""}`];
  });
  return { main: await act.baseFacts(base, mask, local), parked: (await Promise.all(parked)).flat() };
}

// A parked epic with no open child of its own is not waiting for a ticket: the child it names does not exist.
export const stuckEpic = (epic: Issue, issues: Issue[]): boolean => epic.labels.includes("epic") && !issues.some((one) => one.epic === epic.number);

export type Gestures = TicketStore & CodeHost;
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
  declared.ticketStore === declared.codeHost && ticketsRepo === repo ? undefined : declared.ticketStore === "gitlab" ? `https://gitlab.com/${ticketsRepo}/-/issues/` : `https://github.com/${ticketsRepo}/issues/`;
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
