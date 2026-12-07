// A defect of the kitchen itself is filed as a `prio:0` ticket on Brigade's own repository, where its cooks can repair it (#5387).
// The supervisor asks by gesture, and the kitchen files: the agent gets no new way out. The same defect is never filed twice.
import { inert } from "./chef-approval.ts";
import type { Gh } from "./kitchen/github.ts";

export const BRIGADE_REPO = "benomite/brigade";
export const DEFECT_LABELS = ["fire", "prio:0", "kitchen-defect"];
const same = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, " ") === b.trim().toLowerCase().replace(/\s+/g, " ");

// The ticket number, and whether it was just opened (false: a comment was added to the open ticket about the same defect).
export async function fileKitchenDefect(gh: Gh, defect: { title: string; body: string }, says: string, repo = BRIGADE_REPO): Promise<{ number: number; opened: boolean }> {
  const open = JSON.parse(await gh(["issue", "list", "-R", repo, "--state", "open", "--label", "kitchen-defect", "--limit", "100", "--json", "number,title"])) as Array<{ number: number; title: string }>;
  const found = open.find((one) => same(one.title, defect.title));
  if (found) {
    await gh(["issue", "comment", String(found.number), "-R", repo, "--body-file", "-"], `${inert(`${says}Seen again.\n\n${defect.body}`)}`);
    return { number: found.number, opened: false };
  }
  for (const name of DEFECT_LABELS) await gh(["label", "create", name, "-R", repo, "--force"]).catch(() => "");
  const url = await gh(["issue", "create", "-R", repo, "--title", inert(defect.title), "--label", DEFECT_LABELS.join(","), "--body-file", "-"], inert(`${defect.body}\n\nFiled by the kitchen's supervisor.`));
  return { number: Number(url.trim().split("/").pop()), opened: true };
}

// What the supervisor sees of the defects it filed: each open one, and the last closed ones (a closed one is merged: its cause is gone).
export async function kitchenDefects(gh: Gh, repo = BRIGADE_REPO): Promise<string> {
  const list = await gh(["issue", "list", "-R", repo, "--state", "all", "--label", "kitchen-defect", "--limit", "20", "--json", "number,title,state"]).then(
    (raw) => (JSON.parse(raw) as Array<{ number: number; title: string; state: string }>).map((one) => `${repo}#${one.number} [${one.state === "OPEN" ? "ouvert" : "fermé"}] ${one.title}`).join("\n"),
    (error: Error) => `could not be read: ${error.message.slice(0, 200)}`);
  return list || "aucun";
}
