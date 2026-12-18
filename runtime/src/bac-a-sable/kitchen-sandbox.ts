// The enclosure of the new kitchen's agents (`kitchen-launch.ts`): the `bwrap`
// partition on Linux (`cloison.ts`), unchanged; on macOS, Claude Code's
// sandbox, where each agent writes only in its worktree (nowhere for a
// read-only launch) and reaches only the hosts of the project's network
// allowlist. A Mac without a usable sandbox, or another station without
// `bwrap` (Windows, a Linux desktop), gets no enclosure: the project's kitchen
// launches no agent, and the reason says why.
import { existsSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { configCloison, envelopper, sous } from "../cloison.ts";
import { answersOf } from "../tools/spool.ts";
import { reglesDuProjet, type Regle } from "../reseau.ts";
import { LEGACY_NETWORK_FILE, projectNetwork } from "../shared/legacy-network-file.ts";
import { TOOLS_DECLARATION } from "../shared/tools-declaration.ts";
import type { RefusalCode } from "../projets/refusal-codes.ts";
import type { Sondes } from "./detection.ts";
import { timedOut } from "../worktree-git.ts";
import { dansLeBacASableLocal, lireCaches, verifier, PLATEFORME_LOCALE, type BacASableLocal } from "./local.ts";

// The project's network allowlist, as its base branch declares it: the hosts of its tools that hold no secret (a file missing or
// unreadable opens nothing, the base hosts remain). A read stopped at its limit is thrown again: the turn fails, and no agent runs
// with the wrong hosts.
export async function projectHosts(git: (cwd: string, args: string[]) => Promise<string>, clone: string, base: string, services?: Parameters<typeof reglesDuProjet>[1]): Promise<Regle[]> {
  const read = (file: string) => git(clone, ["show", `origin/${base}:${file}`]).catch((error: unknown) => {
    if (timedOut(error)) throw error;
    return null;
  });
  return reglesDuProjet(projectNetwork(await read(TOOLS_DECLARATION), await read(LEGACY_NETWORK_FILE)).hosts, services);
}

export type EnclosurePlace = {
  env: NodeJS.ProcessEnv;
  state: string;
  clone: string;
  worktrees: string;
  // Read at each launch: the allowlist changes with the base branch.
  hosts: () => Regle[];
  // What the sandbox detection looks at on this machine.
  probes: Sondes;
};

export type Wrap = (claude: string, args: string[], cwd: string, write: boolean, brigade?: boolean) => { commande: string; args: string[] };

export function kitchenEnclosure(place: EnclosurePlace): { wrap: Wrap } | { refused: string; cause?: RefusalCode } {
  const { env } = place;
  const cloison = configCloison(env, { repertoireEtat: place.state, clone: place.clone });
  let sandbox: BacASableLocal | null = null;
  if (place.probes.plateforme === PLATEFORME_LOCALE) {
    const lieux = { home: env.HOME, worktrees: place.worktrees, caches: lireCaches(env) };
    const verification = verifier(place.probes, lieux);
    if (!verification.ok) return { refused: `no agent launched: on macOS every agent runs inside Claude Code's sandbox, and it is not usable — ${verification.raison}`, cause: "sandbox-unusable" };
    sandbox = { version: verification.version, home: lieux.home as string, caches: lieux.caches, hotes: place.hosts };
  } else if (cloison === null) {
    return { refused: `no agent launched: on ${place.probes.plateforme} every agent runs inside the bwrap partition, and BRIGADE_SANDBOX_BIN is not set` };
  }
  return {
    wrap: (claude, args, cwd, write, brigade) => {
      // The kitchen's answers sit beside the worktree, where the partition shows nothing: the agent gets that very file back, read-only
      // (it exists before the launch, and the kitchen rewrites it in place).
      const answers = answersOf(cwd);
      const lit = cloison !== null && sous(place.worktrees, cwd) && cwd !== place.worktrees && existsSync(dirname(answers)) ? [answers] : [];
      if (lit.length > 0 && !existsSync(answers)) writeFileSync(answers, "{}");
      return envelopper(cloison, { commande: claude, args: dansLeBacASableLocal(sandbox, args, cwd, [], brigade === true, write) }, { cwd, depot: write ? "ecriture" : "lecture", lit });
    },
  };
}
