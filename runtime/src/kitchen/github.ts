// The `gh` transport, and the kitchen's two services (`../ticket-store/`, `../code-host/`) put side by side as the one set of gestures an agent's answer is applied with.
import { execFile } from "../shared/sans-invite.ts";
import { baseFacts, githubCodeHost } from "../code-host/github/github.ts";
import type { CodeHost } from "../code-host/host.ts";
import { githubTicketStore } from "../ticket-store/github/github.ts";
import type { TicketStore } from "../ticket-store/store.ts";
import type { Issue } from "./decide.ts";
import { GITHUB, type Providers } from "../shared/providers.ts";
export type Gh = (args: string[], input?: string) => Promise<string>;
export const ghCli = (bin: string, env: NodeJS.ProcessEnv): Gh => (args, input) =>
  new Promise((resolve, reject) => {
    const child = execFile(bin, args, { env, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => (error ? reject(new Error(`gh ${args.slice(0, 3).join(" ")}: ${stderr.trim() || error.message}`)) : resolve(stdout)));
    child.stdin?.on("error", () => {}); // a `gh` that exits before reading its input fails through the callback, never the kitchen (EPIPE)
    child.stdin?.end(input ?? "");
  });

// What the supervisor sees of the base branch (the last completed run of each workflow, whatever its name and trigger; its last merge) and of each parked ticket (its last comment). A read that fails says why.
export async function mainFacts(gh: Gh, repo: string, base: string, issues: Issue[], mask: (raw: string) => string = (raw) => raw): Promise<{ main: string; parked: string[] }> {
  const store = githubTicketStore(gh, repo);
  const parked = issues.filter((one) => one.labels.includes("parked")).map(async (one) => `#${one.number}: ${(await store.comments(one.number).catch(() => [])).at(-1)?.body.slice(0, 1500) ?? "(no comment)"}${stuckEpic(one, issues) ? "\nSTUCK: this epic has no open child, so it waits for nothing; open the missing child (split on this epic)." : ""}`);
  return { main: await baseFacts(gh, repo, base, mask), parked: await Promise.all(parked) };
}

// A parked epic with no open child of its own is not waiting for a ticket: the child it names does not exist.
export const stuckEpic = (epic: Issue, issues: Issue[]): boolean => epic.labels.includes("epic") && !issues.some((one) => one.epic === epic.number);

export type Gestures = TicketStore & CodeHost;
// The adapter each declared service is served by (the project's `.brigade/kitchen.json`, shared/providers.ts): the one place that names the provider.
const TICKET_STORES: Record<Providers["ticketStore"], (gh: Gh, repo: string) => TicketStore> = { github: githubTicketStore };
const CODE_HOSTS: Record<Providers["codeHost"], (gh: Gh, repo: string) => CodeHost> = { github: githubCodeHost };
// The kitchen's gestures on the services the project declares now: read at each gesture, because the declaration is read each turn.
export const gestures = (gh: Gh, repo: string, providers: () => Providers = () => GITHUB): Gestures => {
  const current = (): Gestures => ({ ...TICKET_STORES[providers().ticketStore](gh, repo), ...CODE_HOSTS[providers().codeHost](gh, repo) });
  return Object.fromEntries(Object.keys(current()).map((name) => [name, (...args: unknown[]) => (current() as unknown as Record<string, (...all: unknown[]) => unknown>)[name]!(...args)])) as unknown as Gestures;
};
