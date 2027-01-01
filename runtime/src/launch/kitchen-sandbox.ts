import { existsSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { partitionConfig, wrap, under, type Partition } from "./partition.ts";
import { answersOf } from "../tools/index.ts";
import { ciLogPaths } from "../ci/index.ts";
import { projectRules, type HostRule, type Probes, inLocalSandbox, readCaches, checkLocalSandbox, LOCAL_PLATFORM, type LocalSandbox } from "../sandbox/index.ts";
import { LEGACY_NETWORK_FILE, projectNetwork, TOOLS_DECLARATION, type RefusalCode, timedOut } from "../shared/index.ts";
import type { StartRequest } from "../engine/index.ts";
import { cookStart, seatbeltEnvelope } from "../worktree-setup/index.ts";

export const baseReader = (git: (cwd: string, args: string[]) => Promise<string>, clone: string, base: string) => (file: string) =>
  git(clone, ["show", `origin/${base}:${file}`]).catch((error: unknown) => {
    if (timedOut(error)) throw error;
    return null;
  });

export async function projectHosts(git: (cwd: string, args: string[]) => Promise<string>, clone: string, base: string, services?: Parameters<typeof projectRules>[1]): Promise<HostRule[]> {
  const read = baseReader(git, clone, base);
  return projectRules(projectNetwork(await read(TOOLS_DECLARATION), await read(LEGACY_NETWORK_FILE)).hosts, services);
}

export type EnclosurePlace = {
  env: NodeJS.ProcessEnv;
  state: string;
  clone: string;
  worktrees: string;
  hosts: () => HostRule[];
  declared?: Pick<LocalSandbox, "declaration" | "etat" | "avertir">;
  probes: Probes;
};

export type Wrap = StartRequest["sandbox"];

export function kitchenEnclosure(place: EnclosurePlace, temporary: string, ownSandbox: boolean): { wrap: Wrap; door: boolean } | { refused: string; cause?: RefusalCode } {
  const { env } = place;
  let envelope: Pick<Partition, "envelopper"> | null = partitionConfig(env, { repertoireEtat: place.state, clone: place.clone });
  let sandbox: LocalSandbox | null = null;
  if (place.probes.plateforme === LOCAL_PLATFORM) {
    const places = { home: env.HOME, worktrees: place.worktrees, caches: readCaches(env) };
    const verification = checkLocalSandbox(place.probes, places, ownSandbox);
    if (!verification.ok) return { refused: `no agent launched: on macOS every agent runs inside ${ownSandbox ? "Claude Code's sandbox" : "Seatbelt"}, and it is not usable — ${verification.raison}`, cause: "sandbox-unusable" };
    const local = { home: places.home as string, caches: places.caches, hotes: place.hosts, ...place.declared };
    if (ownSandbox) sandbox = local;
    else envelope = seatbeltEnvelope(local, temporary);
  } else if (envelope === null) {
    return { refused: `no agent launched: on ${place.probes.plateforme} every agent runs inside the bwrap partition, and BRIGADE_SANDBOX_BIN is not set` };
  }
  return {
    door: envelope !== null,
    wrap: (command, args, cwd, write, brigade) => {
      const answers = answersOf(cwd), ticket = under(place.worktrees, cwd) && cwd !== place.worktrees, logs = write && ticket ? ciLogPaths(cwd) : [];
      const reads = envelope !== null && ticket && existsSync(dirname(answers)) ? [answers, ...logs] : [];
      if (reads.length > 0 && !existsSync(answers)) writeFileSync(answers, "{}");
      const agent = (exports?: string) => ({ commande: command, args: inLocalSandbox(sandbox, args, cwd, logs, brigade === true, write, exports) });
      return wrap(envelope, write && ticket ? cookStart(cwd, sandbox, agent) : agent(), { cwd, depot: write ? "ecriture" : "lecture", lit: reads });
    },
  };
}
