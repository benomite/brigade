// The `gh` transport, and the kitchen's two services (`../ticket-store/`, `../code-host/`) put side by side as the one set of gestures an agent's answer is applied with.
import { execFile } from "../sans-invite.ts";
import { githubCodeHost } from "../code-host/github/github.ts";
import type { CodeHost } from "../code-host/host.ts";
import { hostReader } from "../code-host/reader.ts";
import { gitlabCodeHost } from "../code-host/gitlab.ts";
import { gitlabTicketStore } from "../ticket-store/gitlab/gitlab.ts";
import { githubTicketStore } from "../ticket-store/github/github.ts";
import type { TicketStore } from "../ticket-store/store.ts";
import type { Issue } from "./decide.ts";
import { GITHUB } from "../shared/providers.ts";
import { gitlabApi, type Gl } from "./gitlab.ts";
export type Gh = (args: string[], input?: string) => Promise<string>;
export const ghCli = (bin: string, env: NodeJS.ProcessEnv): Gh => (args, input) =>
  new Promise((resolve, reject) => {
    const child = execFile(bin, args, { env, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => (error ? reject(new Error(`gh ${args.slice(0, 3).join(" ")}: ${stderr.trim() || error.message}`)) : resolve(stdout)));
    child.stdin?.on("error", () => {}); // a `gh` that exits before reading its input fails through the callback, never the kitchen (EPIPE)
    child.stdin?.end(input ?? "");
  });

// What the supervisor sees of the base branch (the last completed run of each workflow, whatever its name and trigger; its last merge) and of each parked ticket (its last comment). A read that fails says why.
export async function mainFacts(act: Pick<Gestures, "comments" | "baseFacts">, base: string, issues: Issue[], mask: (raw: string) => string = (raw) => raw): Promise<{ main: string; parked: string[] }> {
  const parked = issues.filter((one) => one.labels.includes("parked")).map(async (one) => `#${one.number}: ${(await act.comments(one.number).catch(() => [])).at(-1)?.body.slice(0, 1500) ?? "(no comment)"}`);
  return { main: await act.baseFacts(base, mask), parked: await Promise.all(parked) };
}

export type Gestures = TicketStore & CodeHost;
// The services a project may declare, GitLab included: the adapters of GitLab are other tickets of the epic (#5759), so naming it fails with the service it leaves unserved.
export type Provider = "github" | "gitlab";
export type Declared = { ticketStore: Provider; codeHost: Provider };
export type Transports = { gh: Gh; gl: Gl };
export type Adapters = { ticketStore: Partial<Record<Provider, (transports: Transports, repo: string, declared: Declared) => TicketStore>>; codeHost: Partial<Record<Provider, (transports: Transports, repo: string) => CodeHost>> };
// The adapter each declared service is served by (the project's `.brigade/kitchen.json`, shared/providers.ts): the one place that names the provider.
export const ADAPTERS: Adapters = { ticketStore: { github: (transports, repo, declared) => githubTicketStore(transports.gh, repo, declared.codeHost === "gitlab" ? hostReader("gitlab", transports, repo) : undefined), gitlab: (transports, repo, declared) => gitlabTicketStore(transports.gl, repo, hostReader(declared.codeHost, transports, repo)) }, codeHost: { github: ({ gh }, repo) => githubCodeHost(gh, repo), gitlab: ({ gl }, repo) => gitlabCodeHost(gl, repo) } };
const SERVICE = { ticketStore: "the ticket store (tickets)", codeHost: "the code host (code, deliveries and CI)" };
function adapterOf<K extends keyof Adapters>(service: K, provider: Provider, adapters: Adapters): NonNullable<Adapters[K][Provider]> {
  const adapter = adapters[service][provider];
  if (adapter === undefined) throw new Error(`${SERVICE[service]} is declared on ${provider === "gitlab" ? "GitLab" : provider}, which Brigade does not serve yet for it (.brigade/kitchen.json "${service}")`);
  return adapter as NonNullable<Adapters[K][Provider]>;
}
// The kitchen's gestures on the services the project declares now: read at each gesture, because the declaration is read each turn. A declaration of a service not served yet fails here, at start.
export const gestures = (gh: Gh, repo: string, providers: () => Declared = () => GITHUB, gl: Gl = gitlabApi(process.env), adapters: Adapters = ADAPTERS): Gestures => {
  const current = (): Gestures => {
    const declared = providers();
    return { ...adapterOf("ticketStore", declared.ticketStore, adapters)({ gh, gl }, repo, declared), ...adapterOf("codeHost", declared.codeHost, adapters)({ gh, gl }, repo) };
  };
  type Gesture = (...args: unknown[]) => unknown;
  return Object.fromEntries(Object.keys(current()).map((name) => [name, (...args: unknown[]) => (current() as unknown as Record<string, Gesture>)[name]!(...args)])) as unknown as Gestures;
};
