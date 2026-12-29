import { ticketTokens } from "./index.ts";

const [project, ticket] = process.argv.slice(2);
const station = process.env.BRIGADE_STATION_DIR;
if (station === undefined || project === undefined) process.exit(2);
process.stdout.write(`${ticketTokens(station, project, Number(ticket))}\n`);
