// How the new kitchen launches an agent: through the engine seam, in `kitchen-sandbox.ts`'s enclosure, or no launcher without one
// (nor with an engine that cannot supply a safeguard).
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { engine as theEngine, engineOf, missingSafeguard, startAgent, type Engine } from "../engine/index.ts";
import { kitchenEnclosure, type EnclosurePlace } from "./kitchen-sandbox.ts";
import { variablesDeRelais } from "../reseau.ts";
import type { KitchenOptions } from "../kitchen/kitchen.ts";
import { agentTemp, endAgentTemp, rootId } from "./agent-temp.ts";
import { PLATEFORME_LOCALE } from "./local.ts";

// The station's gates file, and the project's port in it, read at each launch.
export type LaunchPlace = EnclosurePlace & { project: string; binary: string; engine?: Engine; portsFile?: string; portOf: () => number | null; codexVersion?: () => string | null; log?: (line: string) => void };

export function launcherOf(place: LaunchPlace): { launch: KitchenOptions["launch"]; ended: (kind: "cook" | "pass", cwd: string) => void } | { refused: string } {
  const chosen = place.engine ?? theEngine;
  // Codex is what this station's setup can supply, the sandbox it can enter included.
  let enclosure = chosen.id === "codex" ? kitchenEnclosure(place) : null;
  const engine = enclosure === null ? chosen : engineOf(chosen, { binary: place.binary, platform: place.probes.plateforme, enclosure: !("refused" in enclosure), ...(place.codexVersion === undefined ? {} : { version: place.codexVersion }) });
  // Without its safeguards nothing is cooked: the engine that cannot supply one is refused, naming it.
  const missing = missingSafeguard(engine);
  if (missing !== null) return { refused: `no agent launched: ${missing}` };
  enclosure ??= kitchenEnclosure(place);
  if ("refused" in enclosure) return enclosure;
  // Off macOS, a station that sets no gates file launches nothing: a missing setting never lets an agent run without its gate.
  if (place.probes.plateforme !== PLATEFORME_LOCALE && !place.portsFile) return { refused: `no agent launched: on ${place.probes.plateforme} no agent leaves without its project's network gate, and BRIGADE_STATION_PORTES is not set (a test that spawns the kitchen sets it to a missing file)` };
  // In bwrap, every agent's /tmp is the station's: each gets its own Claude Code root there.
  const temporary = place.probes.plateforme === PLATEFORME_LOCALE ? null : resolve(place.env.TMPDIR || tmpdir());
  return {
    // The agent is over: its Claude Code root goes.
    ended: (kind, cwd) => {
      const kept = temporary === null ? null : endAgentTemp(temporary, kind, cwd);
      if (kept !== null) place.log?.(kept);
    },
    launch: (kind, cwd, write, calibration, input) => {
      // No BRIGADE_ variable and no GitHub token reach an agent: it reads its ticket from its input.
      const { GH_TOKEN: _gh, GITHUB_TOKEN: _github, ...environment } = place.env;
      const port = place.portOf();
      // On a station with gates, an agent never leaves without its project's.
      if (place.portsFile && port === null) throw new Error(`no network gate is open for ${place.project}: no agent leaves without one`);
      const privateTemp = temporary === null ? undefined : agentTemp(temporary, kind, cwd);
      if (privateTemp !== undefined) place.log?.(`${kind} of ${cwd}: Claude Code root ${privateTemp} is dev:ino ${rootId(privateTemp)}`);
      return startAgent(engine, place.binary, { role: kind, calibration, input, cwd, write, environment, relay: port === null ? {} : variablesDeRelais(port), sandbox: enclosure.wrap, ...(privateTemp === undefined ? {} : { privateTemp }) });
    },
  };
}
