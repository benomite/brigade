import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { readText } from "../shared/index.ts";
import { ENGINES, binaryOfEngine, engineOf, missingSafeguard, runsOnCodexCli, startAgent, type Engine, type EngineSwitch } from "../engine/index.ts";
import { kitchenEnclosure, type EnclosurePlace } from "./kitchen-sandbox.ts";
import { proxyVariables, LOCAL_PLATFORM } from "../sandbox/index.ts";
import type { KitchenOptions } from "../kitchen/index.ts";
import { agentTemp } from "./agent-temp.ts";

export type LaunchPlace = EnclosurePlace & { project: string; binary: string; engines?: readonly Engine[]; switch?: EngineSwitch; allowed?: () => Parameters<EngineSwitch["choose"]>[0]; portsFile?: string; portOf: () => number | null; codexVersion?: () => string | null; denied?: () => readonly string[] };

export function launcherOf(place: LaunchPlace): { launch: KitchenOptions["launch"]; finished: KitchenOptions["finished"] } | { refused: string } {
  let made: ReturnType<typeof kitchenEnclosure> | undefined;
  const enclosureOf = () => (made ??= kitchenEnclosure(place));
  const stationed = (one: Engine): Engine => runsOnCodexCli(one) ? engineOf(one, { binary: binaryOfEngine(one, place.env, place.binary), platform: place.probes.plateforme, enclosure: !("refused" in enclosureOf()), version: place.codexVersion }) : one;
  const now = place.switch?.choose();
  const candidates = now !== undefined && "engine" in now ? [now.engine] : (place.engines ?? [ENGINES[0] as Engine]);
  for (const engine of candidates) {
    const missing = missingSafeguard(stationed(engine));
    if (missing !== null) return { refused: `no agent launched: ${missing}` };
  }
  const enclosure = enclosureOf();
  if ("refused" in enclosure) return enclosure;
  if (place.probes.plateforme !== LOCAL_PLATFORM && !place.portsFile) return { refused: `no agent launched: on ${place.probes.plateforme} no agent leaves without its project's network gate, and BRIGADE_STATION_PORTES is not set (a test that spawns the kitchen sets it to a missing file)` };
  const temporary = place.probes.plateforme === LOCAL_PLATFORM ? null : resolve(place.env.TMPDIR || tmpdir());
  return {
    finished: (run) => place.switch?.observe(run.engine, readText(join(run.dir, "stream.jsonl"))),
    launch: (asked, cwd, write, calibration, input, brigade, resume) => {
      const kind = asked === "scenarios" ? "pass" : asked;
      const chosen = place.switch?.choose(place.allowed?.()) ?? { engine: (place.engines ?? ENGINES)[0] as Engine, fallback: false, until: null };
      if ("blocked" in chosen) throw new Error(`no agent launched: ${chosen.blocked}`);
      if ("waitUntil" in chosen) throw new Error(`no agent launched: the engine's quota is used up until ${new Date(chosen.waitUntil).toISOString()} and no fallback engine is set`);
      const engine = stationed(chosen.engine);
      const missing = missingSafeguard(engine);
      if (missing !== null) throw new Error(`no agent launched: ${missing}`);
      const { GH_TOKEN: _gh, GITHUB_TOKEN: _github, GITLAB_TOKEN: _gitlab, ...environment } = place.env;
      const port = place.portOf();
      if (place.portsFile && port === null) throw new Error(`no network gate is open for ${place.project}: no agent leaves without one`);
      const privateTemp = temporary === null ? undefined : agentTemp(temporary, kind, cwd);
      return { ...startAgent(engine, binaryOfEngine(engine, place.env, place.binary), { role: kind, calibration, input, cwd, write, ...(brigade === true ? { brigade } : {}), environment, relay: port === null ? {} : proxyVariables(port), sandbox: enclosure.wrap, denied: place.denied?.(), ...(privateTemp === undefined ? {} : { privateTemp }), ...(resume === undefined ? {} : { resume }) }), engine: engine.id };
    },
  };
}
