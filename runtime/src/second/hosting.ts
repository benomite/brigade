import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ghCli, gestures, linksOf, type Declared } from "../code-host/index.ts";
import type { TicketStore } from "../ticket-store/index.ts";
import type { Ticketing } from "../shared/index.ts";

export type Hosting = { providers: Declared; repo: string; ticketsRepo: string; gh: string };

export const hostingFileOf = (views: string): string => join(views, "hosting.json");

export function depositHosting(views: string, hosting: Hosting): void {
  mkdirSync(views, { recursive: true });
  writeFileSync(hostingFileOf(views), JSON.stringify(hosting));
}

export function takeHosting(args: readonly string[]): { hosting: Hosting; file: string; rest: string[] } {
  const at = args.indexOf("--hosting");
  if (at < 0 || args[at + 1] === undefined) throw new Error("the station's hook is given no --hosting file");
  const file = args[at + 1] as string;
  return { hosting: JSON.parse(readFileSync(file, "utf8")) as Hosting, file, rest: args.filter((_, rank) => rank !== at && rank !== at + 1) };
}

export const ticketsOf = (hosting: Hosting, env: NodeJS.ProcessEnv = process.env) => gestures(ghCli(hosting.gh, env), hosting.repo, () => hosting.providers, undefined, undefined, hosting.ticketsRepo);

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
const MISSING_LABEL = /not exist|not find|could not resolve|404/i;

export const ticketingOf = (store: Pick<TicketStore, "comment" | "labels">, hosting: Hosting): Ticketing => {
  const service = hosting.providers.ticketStore === "gitlab" ? "GitLab" : "GitHub";
  return {
    service,
    address: (ticket) => linksOf(hosting.providers.ticketStore, hosting.ticketsRepo).issue(ticket),
    comment: async (ticket, body) => {
      await store.comment(ticket, "", body);
      return undefined;
    },
    label: (ticket, name) => store.labels(ticket, [name]),
    unlabel: async (ticket, name) => {
      try {
        await store.labels(ticket, [], [name]);
        return true;
      } catch (error) {
        if (MISSING_LABEL.test(reason(error))) return false;
        throw error;
      }
    },
  };
};
