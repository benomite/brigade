import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { attempt } from "./read-json.ts";

export type KitchenProject = { name: string; repo: string; base: string; places: number; clone: string; ticketsRepo?: string };

export function readProjects(text: string, stationDir: string): KitchenProject[] {
  return text.split("\n").map((line) => line.trim()).filter((line) => line !== "" && !line.startsWith("#")).flatMap((line) => {
      const [name, repo, base, ...settings] = line.split(/\s+/);
      if (name === undefined || repo === undefined) return [];
      const setting = (key: string) => settings.find((one) => one.startsWith(`${key}=`))?.slice(key.length + 1);
      return [{ name, repo, base: base ?? "main", places: Number(setting("PLACES") ?? 4), clone: setting("CLONE") ?? join(stationDir, name, "depot"), ...(setting("TICKETS") === undefined ? {} : { ticketsRepo: setting("TICKETS") }) }];
    });
}

export const worktreesOf = (project: KitchenProject) => join(dirname(project.clone), ".brigade-worktrees", project.name);
export const projectsFile = (stationDir: string) => join(stationDir, "kitchen", "projects");
export const projectsOfTheKitchen = (stationDir: string): KitchenProject[] => attempt(() => readProjects(readFileSync(projectsFile(stationDir), "utf8"), stationDir), []);
