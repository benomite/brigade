// How the new kitchen launches an agent: through the engine seam, in `kitchen-sandbox.ts`'s enclosure, or no launcher without one
// (nor with an engine that cannot supply a safeguard).
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ENGINES, binaryOfEngine, engineOf, missingSafeguard, startAgent, type Engine, type EngineSwitch } from "../engine/index.ts";
import { kitchenEnclosure, type EnclosurePlace } from "./kitchen-sandbox.ts";
import { variablesDeRelais } from "../reseau.ts";
import type { KitchenOptions } from "../kitchen/kitchen.ts";
import { agentTemp, endAgentTemp, rootId } from "./agent-temp.ts";
import { PLATEFORME_LOCALE } from "./local.ts";

// The station's gates file, and the project's port in it, read at each launch.
export type LaunchPlace = EnclosurePlace & { project: string; binary: string; engines?: readonly Engine[]; switch?: EngineSwitch; portsFile?: string; portOf: () => number | null; codexVersion?: () => string | null; log?: (line: string) => void };

export function launcherOf(place: LaunchPlace): { launch: KitchenOptions["launch"]; ended: (kind: "cook" | "pass", cwd: string) => void; finished: KitchenOptions["finished"] } | { refused: string } {
  let made: ReturnType<typeof kitchenEnclosure> | undefined;
  const enclosureOf = () => (made ??= kitchenEnclosure(place));
  // Codex is what this station's setup can supply: its CLI's version, its platform, the sandbox it can enter.
  const stationed = (one: Engine): Engine => one.id === "codex" ? engineOf(one, { binary: binaryOfEngine(one, place.env, place.binary), platform: place.probes.plateforme, enclosure: !("refused" in enclosureOf()), ...(place.codexVersion === undefined ? {} : { version: place.codexVersion }) }) : one;
  // Without its safeguards nothing is cooked: an engine that cannot supply one is refused, naming it. With a switch, the engines that can be
  // chosen now are the ones checked (an engine the station does not use never stops the other); at each launch the chosen one is checked again.
  const now = place.switch?.choose();
  const candidates = now === undefined ? (place.engines ?? [ENGINES[0] as Engine]) : "waitUntil" in now ? [] : [now.engine];
  for (const engine of candidates) {
    const missing = missingSafeguard(stationed(engine));
    if (missing !== null) return { refused: `no agent launched: ${missing}` };
  }
  const enclosure = enclosureOf();
  if ("refused" in enclosure) return enclosure;
  // Off macOS, a station that sets no gates file launches nothing: a missing setting never lets an agent run without its gate.
  if (place.probes.plateforme !== PLATEFORME_LOCALE && !place.portsFile) return { refused: `no agent launched: on ${place.probes.plateforme} no agent leaves without its project's network gate, and BRIGADE_STATION_PORTES is not set (a test that spawns the kitchen sets it to a missing file)` };
  // In bwrap, every agent's /tmp is the station's: each gets its own Claude Code root there.
  const temporary = place.probes.plateforme === PLATEFORME_LOCALE ? null : resolve(place.env.TMPDIR || tmpdir());
  return {
    // A run ended: its stream may say its engine ran out of quota.
    finished: (run) => place.switch?.observe(run.engine, existsSync(join(run.dir, "stream.jsonl")) ? readFileSync(join(run.dir, "stream.jsonl"), "utf8") : ""),
    // The agent is over: its Claude Code root goes.
    ended: (kind, cwd) => {
      const kept = temporary === null ? null : endAgentTemp(temporary, kind, cwd);
      if (kept !== null) place.log?.(kept);
    },
    launch: (kind, cwd, write, calibration, input, brigade) => {
      // The station's engine, or its fallback while the quota is used up; with none to run on, nothing starts.
      const chosen = place.switch?.choose() ?? { engine: (place.engines ?? ENGINES)[0] as Engine, fallback: false, until: null };
      if ("waitUntil" in chosen) throw new Error(`no agent launched: the engine's quota is used up until ${new Date(chosen.waitUntil).toISOString()} and no fallback engine is set`);
      const engine = stationed(chosen.engine);
      const missing = missingSafeguard(engine);
      if (missing !== null) throw new Error(`no agent launched: ${missing}`);
      // No BRIGADE_ variable and no GitHub or GitLab token reach an agent: it reads its ticket from its input.
      const { GH_TOKEN: _gh, GITHUB_TOKEN: _github, GITLAB_TOKEN: _gitlab, ...environment } = place.env;
      const port = place.portOf();
      // On a station with gates, an agent never leaves without its project's.
      if (place.portsFile && port === null) throw new Error(`no network gate is open for ${place.project}: no agent leaves without one`);
      const privateTemp = temporary === null ? undefined : agentTemp(temporary, kind, cwd);
      if (privateTemp !== undefined) place.log?.(`${kind} of ${cwd}: Claude Code root ${privateTemp} is dev:ino ${rootId(privateTemp)}`);
      return { ...startAgent(engine, binaryOfEngine(engine, place.env, place.binary), { role: kind, calibration, input, cwd, write, ...(brigade === true ? { brigade } : {}), environment, relay: port === null ? {} : variablesDeRelais(port), sandbox: enclosure.wrap, ...(privateTemp === undefined ? {} : { privateTemp }) }), engine: engine.id };
    },
  };
}
