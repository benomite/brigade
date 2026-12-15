// The desktop's project list follows the shared gist: what it read last (shown as is when GitHub cannot be reached), the names
// this device's own access gives to the IDs, and the writes (an ID, or `removed`; never a name).
import type { sharedList } from "./gist.ts";
import type { Repositories } from "../account/shared-list/repositories-gh.ts";

// `nom`: `<owner>/<name>` as this device reads it; `illisible`: GitHub answers 404 to this device.
export type Shared = { id: string; nom: string; illisible?: string; sigle: string };
export type Followed = { partages: Shared[]; listePasAJour?: { lueLe: number | null } };
type Local = { nom: string; depot?: string };

// Before any project is added here, the bar shows nothing the newcomer has not added: the shared ones wait for a first project.
export function withoutSharedBeforeFirst(followed: Followed, localCount: number): Followed {
  return localCount === 0 ? { ...followed, partages: [] } : followed;
}

const UNREADABLE = "GitHub answers 404: this account cannot read this repository";

export function followTheList(settings: { list: ReturnType<typeof sharedList>; repositories: Repositories; now: () => number }) {
  const { list, repositories } = settings;
  const names = new Map<string, string | null>();
  let ids: string[] = [];
  let readAt: number | null = null;
  let stale = false;
  // Added here, not yet written: tried again at each reading.
  const pending = new Set<string>();

  async function nameOf(id: string): Promise<string | null> {
    if (!names.has(id)) names.set(id, await repositories.nameOf(id));
    return names.get(id) ?? null;
  }

  return {
    // Reads the gist (at most once a minute, never during a quota pause: `list.read` decides). Rend true when what is shown changed.
    async refresh(): Promise<boolean> {
      const before = JSON.stringify([ids, stale, readAt]);
      try {
        for (const id of pending) {
          await list.writeProject(id, { removed: false });
          pending.delete(id);
        }
        const { status, content } = await list.read();
        // A throttled or paused reading is the last real one (the bar's colors read the same list): its content is used as is.
        if (content !== null) {
          const wanted = [...content.projects].filter(([, project]) => !project.removed).map(([id]) => id);
          for (const id of wanted) await nameOf(id);
          ids = wanted;
          if (status === "fresh" || status === "unchanged" || readAt === null) readAt = settings.now();
          stale = false;
        }
      } catch {
        stale = true;
      }
      return JSON.stringify([ids, stale, readAt]) !== before;
    },

    // The projects of the gist that have no folder here, and the "not up to date" sign.
    view(locals: Local[]): Followed {
      const has = (name: string) => locals.some((local) => (local.depot ?? local.nom).toLowerCase() === name.toLowerCase() || (local.depot === undefined && local.nom.toLowerCase() === name.split("/").at(-1)?.toLowerCase()));
      const partages: Shared[] = [];
      for (const id of ids) {
        const name = names.get(id) ?? null;
        if (name !== null && has(name)) continue;
        partages.push(name === null ? { id, nom: `Repository ${id}`, illisible: UNREADABLE, sigle: "?" } : { id, nom: name, sigle: name.split("/").at(-1)!.slice(0, 3).toUpperCase() });
      }
      return { partages, ...(stale ? { listePasAJour: { lueLe: readAt } } : {}) };
    },

    // A project added here: its ID goes to the gist, which is created on an account with none.
    async add(repository: string): Promise<void> {
      const id = await repositories.idOf(repository);
      if (id === null) return;
      pending.add(id);
      await this.refresh();
    },

    // A project removed here: `removed` is written; a file is never deleted. Rend la raison, si le partage n'a pas pu être mis à jour.
    async remove(repository: string): Promise<string | undefined> {
      try {
        const id = await repositories.idOf(repository);
        pending.delete(id ?? "");
        if (id === null || !ids.includes(id)) return undefined;
        await list.removeProject(id);
        ids = ids.filter((one) => one !== id);
        return undefined;
      } catch (error) {
        return `the shared list could not be updated (${error instanceof Error ? error.message : String(error)})`;
      }
    },
  };
}
