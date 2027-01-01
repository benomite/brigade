import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { readText } from "../shared/index.ts";
import { ENGINES, binaryOfEngine, engineOf, missingSafeguard, runsOnCodexCli, startAgent, type Engine, type EngineSwitch } from "../engine/index.ts";
import { kitchenEnclosure, type EnclosurePlace } from "./kitchen-sandbox.ts";
import { proxyVariables } from "../sandbox/index.ts";
import type { KitchenOptions } from "../kitchen/index.ts";
import { agentTemp } from "./agent-temp.ts";

export type LaunchPlace = EnclosurePlace & { project: string; binary: string; engines?: readonly Engine[]; switch?: EngineSwitch; allowed?: () => Parameters<EngineSwitch["choose"]>[0]; portOf: () => number | null; codexVersion?: () => string | null; denied?: () => readonly string[] };

export function launcherOf(place: LaunchPlace): { launch: KitchenOptions["launch"]; finished: KitchenOptions["finished"] } | { refused: string } {
  const temporary = resolve(place.env.TMPDIR || tmpdir()), made: Record<string, ReturnType<typeof kitchenEnclosure>> = {};
  const enclosureOf = (one: Engine) => (made[String(runsOnCodexCli(one))] ??= kitchenEnclosure(place, temporary, !runsOnCodexCli(one)));
  const stationed = (one: Engine): Engine => runsOnCodexCli(one) ? engineOf(one, { binary: binaryOfEngine(one, place.env, place.binary), enclosure: !("refused" in enclosureOf(one)), version: place.codexVersion }) : one;
  const now = place.switch?.choose();
  const candidates = now !== undefined && "engine" in now ? [now.engine] : (place.engines ?? [ENGINES[0] as Engine]);
  for (const engine of candidates) {
    const missing = missingSafeguard(stationed(engine));
    if (missing !== null) return { refused: `no agent launched: ${missing}` };
    const enclosure = enclosureOf(engine);
    if ("refused" in enclosure) return enclosure;
  }
  return {
    finished: (run) => place.switch?.observe(run.engine, readText(join(run.dir, "stream.jsonl"))),
    launch: (kind, cwd, write, calibration, input, brigade, resume) => {
      const chosen = place.switch?.choose(place.allowed?.()) ?? { engine: (place.engines ?? ENGINES)[0] as Engine, fallback: false, until: null };
      if ("blocked" in chosen) throw new Error(`no agent launched: ${chosen.blocked}`);
      if ("waitUntil" in chosen) throw new Error(`no agent launched: the engine's quota is used up until ${new Date(chosen.waitUntil).toISOString()} and no fallback engine is set`);
      const engine = stationed(chosen.engine), enclosure = enclosureOf(engine);
      const missing = missingSafeguard(engine);
      if (missing !== null) throw new Error(`no agent launched: ${missing}`);
      if ("refused" in enclosure) throw new Error(enclosure.refused);
      const { GH_TOKEN: _gh, GITHUB_TOKEN: _github, GITLAB_TOKEN: _gitlab, ...environment } = place.env;
      const port = enclosure.door ? place.portOf() : null;
      if (enclosure.door && port === null) throw new Error(`no network gate is open for ${place.project}: no agent leaves without one`);
      return { ...startAgent(engine, binaryOfEngine(engine, place.env, place.binary), { role: kind, calibration, input, cwd, write, ...(brigade === true ? { brigade } : {}), environment, relay: port === null ? {} : proxyVariables(port), sandbox: enclosure.wrap, denied: place.denied?.(), ...(enclosure.door ? { privateTemp: agentTemp(temporary, kind, cwd) } : {}), ...(resume === undefined ? {} : { resume }) }), engine: engine.id };
    },
  };
}
