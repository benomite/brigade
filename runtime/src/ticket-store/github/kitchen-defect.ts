// A defect of the kitchen itself is filed as a `prio:0` ticket on Brigade's own repository, once: the supervisor asks by gesture, the kitchen files, the agent gets no new way out.
import type { Gh } from "../../kitchen/github.ts";
import { githubTicketStore } from "./github.ts";

export const BRIGADE_REPO = "benomite/brigade";
export const DEFECT_LABELS = ["fire", "prio:0", "kitchen-defect"];
const norm = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");

// What was done, for the log: the ticket opened, or the comment added to the open ticket about the same defect.
export async function fileKitchenDefect(gh: Gh, defect: { title: string; body: string }, says: string, repo = BRIGADE_REPO): Promise<string> {
  const store = githubTicketStore(gh, repo), found = (await store.labelled("kitchen-defect", 100)).find((one) => norm(one.title) === norm(defect.title));
  if (found) return await store.comment(found.number, `${says}Seen again.\n\n${defect.body}`), `kitchen defect already filed, commented on ${repo}#${found.number}`;
  await store.ensureLabels(DEFECT_LABELS);
  return `kitchen defect filed as ${repo}#${await store.open(defect.title, `${defect.body}\n\nFiled by the kitchen's supervisor.`, DEFECT_LABELS)}`;
}

// Where the pass files the repair of its own proof folder, with the project's name, `null` when it is private: nothing of it goes on Brigade's rail then (#6247).
export const brigadeRail = (gh: Gh, project: string, repo = BRIGADE_REPO) => ({ tickets: githubTicketStore(gh, repo), repo, project: () => gh(["api", `repos/${project}`, "--jq", ".private"]).then((text) => (text.trim() === "false" ? project : null), () => null) });

// What the supervisor sees of the defects it filed: each open one with the pull requests that fix it, and the last closed ones (a closed one is merged: its cause is gone).
export async function kitchenDefects(gh: Gh, repo = BRIGADE_REPO): Promise<string> {
  const list = await githubTicketStore(gh, repo).labelled("kitchen-defect", 20, true).then(
    (found) => found.map((one) => `${repo}#${one.number} [${one.open ? "ouvert" : "fermé"}] ${one.title}${one.open && one.fixes?.length ? ` — sa réparation : PR ${one.fixes.map((n) => `#${n}`).join(", ")}` : ""}`).join("\n"),
    (error: Error) => `could not be read: ${error.message.slice(0, 200)}`);
  return list || "aucun";
}
