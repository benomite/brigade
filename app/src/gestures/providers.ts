// The adapters of the app's two services, by the name a project declares (runtime/src/shared/providers.ts, `.brigade/kitchen.json`).
// The command of gestures (gestures.ts) takes them from the environment of the session that runs it — `BRIGADE_TICKET_STORE`,
// `BRIGADE_CODE_HOST` — and a project that declares nothing is GitHub's on both. GitLab (gitlab.com) is served on both services.
import { codeHost as codeHostFor } from "../code-host/provider.ts";
import type { CodeHost } from "../code-host/host.ts";
import { ticketStore as ticketStoreFor } from "../ticket-store/provider.ts";
import type { TicketStore, Writer } from "../ticket-store/store.ts";
import { GITHUB_ON_BOTH, type Provider, type Services } from "../projects/services.ts";
type Read<T> = (path: string) => Promise<T>;
const SERVED = ["github", "gitlab"] as const satisfies readonly Provider[];
export const ticketStoreOf = <T>(provider: Provider, repository: string, read: Read<T>, write?: Writer): TicketStore<T> => ticketStoreFor(provider, repository, read, write);
export const codeHostOf = <T>(provider: Provider, repository: string, read: Read<T>, write?: Writer): CodeHost<T> => codeHostFor(provider, repository, read, write);

export function providersFromEnvironment(env: Record<string, string | undefined>): Services | { refus: string } {
  const ticketStore = env.BRIGADE_TICKET_STORE ?? GITHUB_ON_BOTH.ticketStore, codeHost = env.BRIGADE_CODE_HOST ?? GITHUB_ON_BOTH.codeHost;
  if (!(SERVED as readonly string[]).includes(ticketStore)) return { refus: `no ticket store "${ticketStore}": Brigade serves ${SERVED.join(", ")}` };
  if (!(SERVED as readonly string[]).includes(codeHost)) return { refus: `no code host "${codeHost}": Brigade serves ${SERVED.join(", ")}` };
  return { ticketStore: ticketStore as Provider, codeHost: codeHost as Provider };
}
