import { homedir } from "node:os";
import { CLAUDE, engineOfSettings, type AppEngine } from "../../app/src/engine/index.ts";
import { refusalOfEngine } from "../../app/src/engine/allowed.ts";
import { hooksOfSecond } from "../../app/src/second/hooks-of-second.ts";
import { passFirstRun } from "../../app/src/second/first-run.ts";
import { settingsOfSecond } from "../../app/src/second/launch.ts";
import { sentenceOfMissing, toolsMissingOf } from "./tools-missing.ts";
import { claudeEnvironment } from "../src/engine/claude/token.ts";
import { spawn } from "../src/shared/no-prompt.ts";
import { projectsOfTheKitchen } from "../src/shared/projects.ts";

export type Start = { stationDir: string; project: string; env: NodeJS.ProcessEnv; home: string; node: string; run?: (command: string, args: string[], folder: string, env: NodeJS.ProcessEnv) => Promise<number>; say?: (line: string) => void };

const runInTerminal = (command: string, args: string[], folder: string, env: NodeJS.ProcessEnv): Promise<number> =>
  new Promise((done) => {
    const child = spawn(command, args, { cwd: folder, env, stdio: "inherit" });
    child.on("error", () => done(1));
    child.on("close", (code) => done(code ?? 1));
  });

const usage = "usage: second.ts <project> — the project as the station's kitchen/projects names it";
const CALLED_WRONG = 2;
const CANNOT_START = 1;

export async function startTheSecond(start: Start): Promise<number> {
  const say = start.say ?? console.error;
  if (start.stationDir === "") {
    say("second: BRIGADE_STATION_DIR is not set — run this as the station's account (user brigade on a Linux station) with the station's environment, so the command finds the projects the station serves and its engine and gh logins");
    return CALLED_WRONG;
  }
  const served = projectsOfTheKitchen(start.stationDir);
  const project = served.find((one) => one.name === start.project);
  if (project === undefined) {
    say(`second: ${start.project} is not a project this station serves${served.length === 0 ? " (it serves none)" : ` — it serves ${served.map((one) => one.name).join(", ")}`}`);
    return CALLED_WRONG;
  }
  const env = claudeEnvironment(start.env, start.env);
  const engine: AppEngine = engineOfSettings(env.BRIGADE_STATION_SETTINGS);
  const refusal = refusalOfEngine(project.clone, engine.id);
  if (refusal !== undefined) {
    say(`second: ${refusal}`);
    return CANNOT_START;
  }
  const gh = env.BRIGADE_GH_BIN || "gh";
  const missing = await toolsMissingOf({ git: env.BRIGADE_GIT_BIN || "git", gh, env, engines: { claude: CLAUDE.engineBinary(env), env, endpointSaved: false, lacks: () => null }, engine: engine.id });
  if (missing.length > 0) {
    say(`second: the second of ${project.name} cannot start on this station:`);
    for (const one of missing) say(`- ${sentenceOfMissing(one)}`);
    return CANNOT_START;
  }
  passFirstRun(env, start.home);
  const hooks = hooksOfSecond({ node: start.node, gh, cible: { nom: project.name, ...(project.repo ? { depot: project.repo } : {}), base: project.base }, station: true });
  const run = start.run ?? runInTerminal;
  const launched = (resumption: boolean) => {
    const launch = engine.launchOfSecond(project.clone, engine.argumentsOfSecond({ reprise: resumption, reglages: settingsOfSecond(hooks) }), env);
    return run(launch.command, launch.args, launch.folder, { ...env, ...launch.env });
  };
  const resumed = await launched(true);
  return resumed === 0 ? 0 : launched(false);
}

if (import.meta.main) {
  const [project, ...extra] = process.argv.slice(2);
  if (project === undefined || extra.length > 0) {
    console.error(usage);
    process.exit(CALLED_WRONG);
  }
  process.exit(await startTheSecond({ stationDir: process.env.BRIGADE_STATION_DIR ?? "", project, env: process.env, home: homedir(), node: process.execPath }));
}
