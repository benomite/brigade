// How the new kitchen launches an agent: `claude` in `kitchen-sandbox.ts`'s enclosure, or no launcher without one.
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { argumentsClaude, cookEnvironment } from "../claude-launch.ts";
import { kitchenEnclosure, type EnclosurePlace } from "./kitchen-sandbox.ts";
import { environnementClaude } from "../jeton-claude.ts";
import { variablesDeRelais } from "../reseau.ts";
import type { KitchenOptions } from "../kitchen/kitchen.ts";
import { agentTemp, endAgentTemp, rootId } from "./agent-temp.ts";
import { PLATEFORME_LOCALE } from "./local.ts";

// The station's gates file, and the project's port in it, read at each launch.
export type LaunchPlace = EnclosurePlace & { project: string; claude: string; portsFile?: string; portOf: () => number | null; log?: (line: string) => void };

export function launcherOf(place: LaunchPlace): { launch: KitchenOptions["launch"]; ended: (kind: "cook" | "pass", cwd: string) => void } | { refused: string } {
  const enclosure = kitchenEnclosure(place);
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
      const { GH_TOKEN: _gh, GITHUB_TOKEN: _github, ...base } = cookEnvironment(place.env);
      const port = place.portOf();
      // On a station with gates, an agent never leaves without its project's.
      if (place.portsFile && port === null) throw new Error(`no network gate is open for ${place.project}: no agent leaves without one`);
      const own = temporary === null ? {} : { CLAUDE_CODE_TMPDIR: agentTemp(temporary, kind, cwd) };
      // Where its root was made, to compare with what a later refusal finds (#5455).
      if (own.CLAUDE_CODE_TMPDIR !== undefined) place.log?.(`${kind} of ${cwd}: Claude Code root ${own.CLAUDE_CODE_TMPDIR} is dev:ino ${rootId(own.CLAUDE_CODE_TMPDIR)}`);
      const env = environnementClaude({ ...base, ...own, ...(port === null ? {} : variablesDeRelais(port)) }, place.env);
      const launch = enclosure.wrap(place.claude, argumentsClaude(calibration), cwd, write);
      return { command: launch.commande, args: launch.args, input, cwd, env, secrets: {} };
    },
  };
}
