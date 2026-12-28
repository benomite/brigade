import { isAbsolute, posix } from "node:path";
import { BASE_RULES, type HostRule } from "./network.ts";
import { sandboxArguments, InvalidSandbox, configure, type SandboxConfig, type Cook } from "./configuration.ts";
import { readSandboxDeclaration } from "./declaration.ts";
import { detect, type Probes } from "./detection.ts";
import type { ServiceLocal } from "./local-services.ts";

export const CACHES_VARIABLE = "BRIGADE_SANDBOX_CACHES";

export const LOCAL_PLATFORM = "darwin";

export type Verification = { ok: true; version: string } | { ok: false; raison: string };

export type LocalSandbox = { version: string; home: string; caches: string[]; hotes: () => HostRule[]; services?: () => ServiceLocal[] } & Partial<Declared>;

export type Declared = { declaration: () => string | null; etat: string; avertir: (message: string) => void };

export type Places = { home: string | undefined; worktrees: string; caches: string[] };

export function readCaches(env: Record<string, string | undefined>): string[] {
  return (env[CACHES_VARIABLE] ?? "").split(":").filter(Boolean);
}

export function checkLocalSandbox(sondes: Probes, places: Places, hosts: HostRule[] = BASE_RULES): Verification {
  const detection = detect(sondes);
  if (!detection.disponible) return { ok: false, raison: detection.raison };
  const { home, worktrees, caches } = places;
  if (home === undefined || !isAbsolute(home)) return { ok: false, raison: "HOME n'est pas un chemin absolu : le bac à sable ne sait pas quel compte protéger" };
  const relative = caches.find((cache) => !isAbsolute(cache));
  if (relative !== undefined) return { ok: false, raison: `${CACHES_VARIABLE} nomme « ${relative} » : un cache du projet se donne en chemin absolu` };
  const attempt = posix.join(worktrees, "essai");
  try {
    configure({ worktree: attempt, caches, hotes: hosts, home, lit: [`${attempt}.ticket.md`] });
  } catch (error) {
    if (!(error instanceof InvalidSandbox)) throw error;
    return { ok: false, raison: `la configuration du bac à sable ne tient pas sur ce Mac — ${error.message}` };
  }
  try {
    configure({ worktree: sondes.temporaire(), caches, hotes: hosts, home });
  } catch (error) {
    return { ok: false, raison: `la configuration du bac à sable ne tient pas sur ce Mac pour les jugements du manager — ${error instanceof Error ? error.message : String(error)}` };
  }
  const output = sondes.echappement?.((worktree) => configure({ worktree, caches, hotes: hosts, home }));
  if (output !== undefined && output.verdict !== "tenu") return { ok: false, raison: output.raison };
  return { ok: true, version: detection.version };
}

export function setUpSandbox(args: readonly string[], given: SandboxConfig): string[] {
  const own = args.indexOf("--settings");
  const mine = own !== -1 && own + 1 < args.length ? (JSON.parse(args[own + 1] as string) as { hooks?: Record<string, unknown[]> }) : null;
  if (own !== -1 && mine === null) throw new Error("arguments de `claude` avec un `--settings` sans valeur");
  const hooks: Record<string, unknown[]> = { ...(given.reglages.hooks as Record<string, unknown[]>) };
  for (const [event, more] of Object.entries(mine?.hooks ?? {})) hooks[event] = [...(hooks[event] ?? []), ...more];
  const config: SandboxConfig = mine === null ? given : { ...given, reglages: { ...given.reglages, hooks: hooks as unknown as typeof given.reglages.hooks } };
  const rest = mine === null ? args : [...args.slice(0, own), ...args.slice(own + 2)];
  const mode = rest.indexOf("--permission-mode");
  if (mode !== -1 && mode + 1 < rest.length) return [...rest.slice(0, mode), ...sandboxArguments(config), ...rest.slice(mode + 2)];
  const sources = rest.indexOf("--setting-sources");
  if (sources === -1) throw new Error("arguments de `claude` sans `--permission-mode` ni `--setting-sources` : le bac à sable ne s'y pose pas");
  return [...rest.slice(0, sources), ...sandboxArguments(config), ...rest.slice(sources)];
}

function localConfig(sandbox: LocalSandbox, or: string, reads: string[], brigade: boolean, written: boolean, exports?: string): SandboxConfig {
  const cook: Cook = { worktree: or, caches: sandbox.caches, hotes: sandbox.hotes(), home: sandbox.home, lit: reads, brigade, services: sandbox.services?.(), ...(sandbox.etat === undefined ? {} : { etat: sandbox.etat }), ...(written ? {} : { lecture: true }), ...(exports === undefined ? {} : { exports }) };
  if (sandbox.declaration !== undefined) {
    try {
      const declaration = readSandboxDeclaration(sandbox.declaration());
      if (declaration !== null) return configure({ ...cook, declaration });
    } catch (error) {
      sandbox.avertir?.(`brigade : la déclaration de bac à sable du projet ne s'applique pas, ce lancement part sans elle — ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return configure(cook);
}

export function inLocalSandbox(sandbox: LocalSandbox | null | undefined, args: string[], or: string, reads: string[] = [], brigade = false, written = true, exports?: string): string[] {
  return sandbox ? setUpSandbox(args, localConfig(sandbox, or, reads, brigade, written, exports)) : args;
}

export const localFilesystem = (sandbox: LocalSandbox, or: string) => localConfig(sandbox, or, [], false, true).reglages.sandbox.filesystem;
