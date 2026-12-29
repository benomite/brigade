import { gestures, ghCli } from "../code-host/index.ts";
import { watchSettings } from "../design/index.ts";
import { GITHUB, gitCli, projectsOfTheKitchen } from "../shared/index.ts";
import { periodTokens } from "./index.ts";

const [project] = process.argv.slice(2);
const station = process.env.BRIGADE_STATION_DIR;
const found = station === undefined ? undefined : projectsOfTheKitchen(station).find((one) => one.name === project);
if (station === undefined || found === undefined) process.exit(2);
const watched = watchSettings(gitCli(process.env, found.clone), found.clone, found.base, () => {});
await watched.read();
const host = gestures(ghCli(process.env.BRIGADE_GH_BIN || "gh", process.env), found.repo, () => watched.settings()?.providers ?? GITHUB, undefined, undefined, found.ticketsRepo);
process.stdout.write(`${await periodTokens(station, found.name, found.base, host, new Date())}\n`);
