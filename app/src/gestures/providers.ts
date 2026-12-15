// The adapters of the app's two services, by the name a project declares (runtime/src/shared/providers.ts, `.brigade/kitchen.json`).
// The command of gestures (gestures.ts) takes them from the environment of the session that runs it — `BRIGADE_TICKET_STORE`,
// `BRIGADE_CODE_HOST` — and a project that declares nothing is GitHub's on both. GitLab (gitlab.com) is served on both services.
import { githubHost } from "../code-host/github.ts";
import { gitlabHost } from "../code-host/gitlab.ts";
import type { CodeHost } from "../code-host/host.ts";
import { githubTickets } from "../ticket-store/github.ts";
import { gitlabTickets } from "../ticket-store/gitlab.ts";
import type { TicketStore, Writer } from "../ticket-store/store.ts";
import { GITHUB_ON_BOTH, type Provider, type Services } from "../projects/services.ts";
type Read<T> = (path: string) => Promise<T>;
const TICKET_STORE: Record<Provider, <T>(repository: string, read: Read<T>, write?: Writer) => TicketStore<T>> = { github: githubTickets, gitlab: gitlabTickets };
const CODE_HOST: Record<Provider, <T>(repository: string, read: Read<T>, write?: Writer) => CodeHost<T>> = { github: githubHost, gitlab: (repository, read, write) => gitlabHost(repository, read, write) };
export const ticketStoreOf = <T>(provider: Provider, repository: string, read: Read<T>, write?: Writer): TicketStore<T> => TICKET_STORE[provider](repository, read, write);
export const codeHostOf = <T>(provider: Provider, repository: string, read: Read<T>, write?: Writer): CodeHost<T> => CODE_HOST[provider](repository, read, write);

export function providersFromEnvironment(env: Record<string, string | undefined>): Services | { refus: string } {
  const ticketStore = env.BRIGADE_TICKET_STORE ?? GITHUB_ON_BOTH.ticketStore, codeHost = env.BRIGADE_CODE_HOST ?? GITHUB_ON_BOTH.codeHost;
  if (!(ticketStore in TICKET_STORE)) return { refus: `no ticket store "${ticketStore}": Brigade serves ${Object.keys(TICKET_STORE).join(", ")}` };
  if (!(codeHost in CODE_HOST)) return { refus: `no code host "${codeHost}": Brigade serves ${Object.keys(CODE_HOST).join(", ")}` };
  return { ticketStore: ticketStore as Provider, codeHost: codeHost as Provider };
}
