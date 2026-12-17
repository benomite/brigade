// Where a project keeps its tickets, read from its `.brigade/kitchen.json` (`ticketStore`): GitLab when it says so, GitHub otherwise.
import { readFileSync } from "node:fs";
import { join } from "node:path";

export function ticketStoreOfFolder(folder: string): "github" | "gitlab" {
  try {
    const file = JSON.parse(readFileSync(join(folder, ".brigade", "kitchen.json"), "utf8")) as { ticketStore?: unknown };
    return file.ticketStore === "gitlab" ? "gitlab" : "github";
  } catch {
    return "github";
  }
}
