// Which service holds a project's code, and the host that follows from it; the rest of the app asks here and never names a provider
// (the counterpart of ticket-store/provider.ts). `read` and `write` speak the provider's REST paths.
import { githubHost } from "./github.ts";
import { gitlabHost } from "./gitlab.ts";
import type { CodeHost } from "./host.ts";
import type { Writer } from "../ticket-store/store.ts";
import type { TicketProvider } from "../ticket-store/provider.ts";

export const codeHost = <T>(provider: TicketProvider | undefined, repository: string, read: (path: string) => Promise<T>, write?: Writer): CodeHost<T> => (provider === "gitlab" ? gitlabHost(repository, read, write) : githubHost(repository, read, write));
