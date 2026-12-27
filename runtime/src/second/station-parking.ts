import { contextOfParking, EVENT, park, playParking, unpark } from "../shared/index.ts";
import { takeHosting, ticketingOf, ticketsOf, type Hosting } from "./hosting.ts";

const inTickets = (hosting: Hosting, repository: string) => (repository === hosting.ticketsRepo ? undefined : { refus: `nothing was changed: the tickets of this project are in ${hosting.ticketsRepo}, not in ${repository}`, detail: "" });

if (import.meta.main) {
  const { hosting, file, rest } = takeHosting(process.argv.slice(2));
  if (rest[0] === "context") {
    try {
      process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: EVENT, additionalContext: contextOfParking(hosting.ticketsRepo, process.execPath, import.meta.filename, undefined, hosting.providers.ticketStore, ["--hosting", file]) } })}\n`);
    } catch {}
    process.exit(0);
  }
  const tickets = ticketingOf(ticketsOf(hosting), hosting);
  process.exitCode = await playParking(rest, {
    park: async (_gitlab, repository, ticket, input) => inTickets(hosting, repository) ?? park(tickets, ticket, input),
    unpark: async (_gitlab, repository, ticket) => inTickets(hosting, repository) ?? unpark(tickets, ticket),
    today: new Date(),
    tell: (line) => console.log(line),
    retell: (line) => console.error(line),
  });
}
