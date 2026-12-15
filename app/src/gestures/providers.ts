// The adapters of the app's two services, by the name a project declares (runtime/src/shared/providers.ts, `.brigade/kitchen.json`).
// The command of gestures (gestures.ts) takes them from the environment of the session that runs it — `BRIGADE_TICKET_STORE`,
// `BRIGADE_CODE_HOST` — and a project that declares nothing is GitHub's on both.
import { CODE_HOSTS, GITHUB, TICKET_STORES, type Providers } from "../../../runtime/src/shared/providers.ts";
import { githubHost } from "../code-host/github.ts";
import { gitlabHost } from "../code-host/gitlab.ts";
import type { CodeHost } from "../code-host/host.ts";
import { githubTickets } from "../ticket-store/github.ts";
import type { TicketStore, Writer } from "../ticket-store/store.ts";

type Read<T> = (path: string) => Promise<T>;
const TICKET_STORE = { github: githubTickets } satisfies Record<Providers["ticketStore"], unknown>;
// The app serves GitLab as a code host before the runtime's list (`CODE_HOSTS`) names it: the app reads and writes it with its own client.
export type CodeHostOfTheApp = Providers["codeHost"] | "gitlab";
const CODE_HOST = { github: githubHost, gitlab: gitlabHost } satisfies Record<CodeHostOfTheApp, unknown>;
export const ticketStoreOf = <T>(provider: Providers["ticketStore"], repository: string, read: Read<T>, write?: Writer): TicketStore<T> => TICKET_STORE[provider](repository, read, write);
export const codeHostOf = <T>(provider: CodeHostOfTheApp, repository: string, read: Read<T>, write?: Writer): CodeHost<T> => CODE_HOST[provider](repository, read, write);

export function providersFromEnvironment(env: Record<string, string | undefined>): Providers | { refus: string } {
  const ticketStore = env.BRIGADE_TICKET_STORE ?? GITHUB.ticketStore, codeHost = env.BRIGADE_CODE_HOST ?? GITHUB.codeHost;
  if (!(TICKET_STORES as readonly string[]).includes(ticketStore)) return { refus: `no ticket store "${ticketStore}": Brigade serves ${TICKET_STORES.join(", ")}` };
  if (!(CODE_HOSTS as readonly string[]).includes(codeHost)) return { refus: `no code host "${codeHost}": Brigade serves ${CODE_HOSTS.join(", ")}` };
  return { ticketStore: ticketStore as Providers["ticketStore"], codeHost: codeHost as Providers["codeHost"] };
}
