import { existsSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { partitionConfig, wrap, under } from "./partition.ts";
import { answersOf } from "../tools/index.ts";
import { ciLogPaths } from "../ci/index.ts";
import { projectRules, type HostRule, type Probes, inLocalSandbox, projectDeclaration, PROJECT_DECLARATION_FILES, readCaches, checkLocalSandbox, LOCAL_PLATFORM, type LocalSandbox } from "../sandbox/index.ts";
import { LEGACY_NETWORK_FILE, projectNetwork, TOOLS_DECLARATION, type RefusalCode, timedOut } from "../shared/index.ts";
import type { StartRequest } from "../engine/index.ts";

type Git = (cwd: string, args: string[]) => Promise<string>;

const baseReader = (git: Git, clone: string, base: string) => (file: string) => git(clone, ["show", `origin/${base}:${file}`]).catch((error: unknown) => {
  if (timedOut(error)) throw error;
  return null;
});

export async function projectSandboxDeclaration(git: Git, clone: string, base: string): Promise<string | null> {
  const read = baseReader(git, clone, base);
  const files = new Map(await Promise.all(PROJECT_DECLARATION_FILES.map(async (file) => [file, await read(file)] as const)));
  return projectDeclaration((file) => files.get(file) ?? null);
}

export async function projectHosts(git: Git, clone: string, base: string, services?: Parameters<typeof projectRules>[1]): Promise<HostRule[]> {
  const read = baseReader(git, clone, base);
  return projectRules(projectNetwork(await read(TOOLS_DECLARATION), await read(LEGACY_NETWORK_FILE)).hosts, services);
}

export type EnclosurePlace = {
  env: NodeJS.ProcessEnv;
  state: string;
  clone: string;
  worktrees: string;
  hosts: () => HostRule[];
  declaration?: () => string | null;
  avertir?: (message: string) => void;
  probes: Probes;
};

export type Wrap = StartRequest["sandbox"];

export function kitchenEnclosure(place: EnclosurePlace): { wrap: Wrap } | { refused: string; cause?: RefusalCode } {
  const { env } = place;
  const partition = partitionConfig(env, { repertoireEtat: place.state, clone: place.clone });
  let sandbox: LocalSandbox | null = null;
  if (place.probes.plateforme === LOCAL_PLATFORM) {
    const places = { home: env.HOME, worktrees: place.worktrees, caches: readCaches(env) };
    const verification = checkLocalSandbox(place.probes, places);
    if (!verification.ok) return { refused: `no agent launched: on macOS every agent runs inside Claude Code's sandbox, and it is not usable — ${verification.raison}`, cause: "sandbox-unusable" };
    sandbox = { version: verification.version, home: places.home as string, caches: places.caches, hotes: place.hosts };
  } else if (partition === null) {
    return { refused: `no agent launched: on ${place.probes.plateforme} every agent runs inside the bwrap partition, and BRIGADE_SANDBOX_BIN is not set` };
  }
  return {
    wrap: (claude, args, cwd, write, brigade) => {
      const answers = answersOf(cwd), ticket = under(place.worktrees, cwd) && cwd !== place.worktrees, logs = write && ticket ? ciLogPaths(cwd) : [];
      const reads = partition !== null && ticket && existsSync(dirname(answers)) ? [answers, ...logs] : [];
      if (reads.length > 0 && !existsSync(answers)) writeFileSync(answers, "{}");
      return wrap(partition, { commande: claude, args: inLocalSandbox(sandbox && { ...sandbox, declaration: place.declaration ?? (() => null), etat: place.state, avertir: place.avertir ?? console.error }, args, cwd, logs, brigade === true, write) }, { cwd, depot: write ? "ecriture" : "lecture", lit: reads });
    },
  };
}
