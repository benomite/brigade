// Depuis quand une station tourne sur sa version : l'app le déduit de ce qu'elle voit, la station ne le publie pas. Chaque
// lecture compare la version publiée à la dernière vue et note l'instant du changement (le « depuis » de la ligne de mise à
// jour). À la première lecture rien n'est dit plutôt qu'une durée fausse ; une station mise à jour app fermée est datée de
// sa première lecture après.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export type VersionVue = { version: string; depuisLe: string | null };
export type VersionsViews = { lire(): Record<string, VersionVue>; ecrire(views: Record<string, VersionVue>): void };

// Le tout dans un fichier. Absent ou illisible, il ne retient rien : au pire, un « depuis » n'est plus dit.
export function versionsInFile(path: string, tell: (line: string) => void = (line) => console.error(line)): VersionsViews {
  return {
    lire() {
      try {
        const readOne: unknown = JSON.parse(readFileSync(path, "utf8"));
        if (typeof readOne !== "object" || readOne === null) return {};
        return Object.fromEntries(
          Object.entries(readOne).flatMap(([id, vue]) => {
            const { version, depuisLe: sinceThe } = (vue ?? {}) as Partial<Record<keyof VersionVue, unknown>>;
            return typeof version === "string" ? [[id, { version, depuisLe: typeof sinceThe === "string" && !Number.isNaN(Date.parse(sinceThe)) ? sinceThe : null }]] : [];
          }),
        );
      } catch {
        return {};
      }
    },
    ecrire(views) {
      try {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(`${path}.neuf`, `${JSON.stringify(views, null, 2)}\n`);
        renameSync(`${path}.neuf`, path);
      } catch (error) {
        tell(`brigade: the versions seen on your stations could not be remembered — ${(error as Error).message}`);
      }
    },
  };
}

export function followTheVersions(memory: VersionsViews | undefined) {
  const views = memory?.lire() ?? {};
  return {
    vue(id: string, version: string, instant: number): string | null {
      const before = views[id];
      if (before?.version === version) return before.depuisLe;
      views[id] = { version, depuisLe: before === undefined ? null : new Date(instant).toISOString() };
      memory?.ecrire(views);
      return views[id].depuisLe;
    },
  };
}
