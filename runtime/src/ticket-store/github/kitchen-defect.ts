// A defect of the kitchen itself is filed as a `prio:0` ticket on Brigade's own repository, once: the supervisor asks by gesture, the kitchen files, the agent gets no new way out.
import type { Gh } from "../../kitchen/github.ts";
import { versionDuRuntime } from "../../mise-a-jour/en-service.ts";
import { LABELS } from "../../shared/labels.ts";
import { githubTicketStore } from "./github.ts";

export const BRIGADE_REPO = "benomite/brigade";
export const DEFECT_LABELS = ["fire", "prio:0", "kitchen-defect"];
const norm = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");
// One cause, whatever words its repeat takes: "again", "a fourth time", "(regression of #N)" and ticket numbers name no cause (#6277).
const REPEAT = /\([^()]*#\d+[^()]*\)|#\d+|\b(?:again|still|once more|(?:(?:a|for the) )?(?:second|third|fourth|fifth|sixth|\d+(?:st|nd|rd|th)) time)\b/gi;
const causeOf = (title: string) => norm(title.replace(REPEAT, " ").replace(/\(\s*\)/g, " ")).replace(/[\s.:;,—-]+$/, "");

// What was done, for the log: the ticket opened, or the comment added to the ticket about the same cause, open, or closed and reopened
// rather than filed again (#6277). The supervisor may name that ticket (`defect`), among the kitchen's defects only.
export async function fileKitchenDefect(gh: Gh, defect: { title: string; body: string; defect?: number }, says: string, repo = BRIGADE_REPO): Promise<string> {
  const store = githubTicketStore(gh, repo), same = (await store.labelled("kitchen-defect", 100, true)).filter((one) => one.number === defect.defect || causeOf(one.title) === causeOf(defect.title));
  const found = same.find((one) => one.open) ?? same[0];
  if (found && !found.open) await gh(["issue", "reopen", String(found.number), "-R", repo]);
  if (found) return await store.comment(found.number, `${says}Seen again${found.open ? "" : ", so reopened"}.\n\n${defect.body}`), `kitchen defect already filed, ${found.open ? "commented on" : "reopened"} ${repo}#${found.number}`;
  await store.ensureLabels(DEFECT_LABELS);
  return `kitchen defect filed as ${repo}#${await store.open(defect.title, `${defect.body}\n\nFiled by the kitchen's supervisor.`, DEFECT_LABELS)}`;
}

// When the running code was built: the commit time its package's version carries (0.<YYYYMMDD>.<HHMMSS>+g<commit>), else, out of a package, when this process started.
export function builtAt(version = versionDuRuntime()): number {
  const at = /^0\.(\d{4})(\d\d)(\d\d)\.(\d\d)(\d\d)(\d\d)\+g/.exec(version)?.slice(1).map(Number);
  return at === undefined ? performance.timeOrigin : Date.UTC(at[0] as number, (at[1] as number) - 1, at[2], at[3], at[4], at[5]);
}

// The pass's repair of its own proof folder, one per title (#6247): the open ticket; else the closed one, reopened on the rail with the new failure once its
// fix is installed here (this version was built after it closed: the install's restart made its proofs again, and they fail the same way), never a new ticket
// nor a question to the chef; else a new one. A closed one whose fix is not installed yet is only named: the install restarts the kitchen, which makes them again (#6275).
const PASS_LABELS = [LABELS.ready, "prio:0", "kitchen-defect"];
async function fileForThePass(gh: Gh, repo: string, title: string, body: string, built: number, version: string): Promise<number> {
  const store = githubTicketStore(gh, repo), list = await gh(["issue", "list", "-R", repo, "--state", "all", "--label", "kitchen-defect", "--limit", "100", "--json", "number,title,state,closedAt"]);
  const same = (JSON.parse(list) as Array<{ number: number; title: string; state: string; closedAt?: string | null }>).filter((one) => one.title === title);
  const found = same.find((one) => one.state === "OPEN") ?? same.sort((a, b) => b.number - a.number)[0];
  if (found === undefined) return store.ensureLabels(PASS_LABELS).then(() => store.open(title, body, PASS_LABELS));
  if (found.state !== "OPEN" && Date.parse(found.closedAt ?? "") - 60_000 <= built) {
    await gh(["issue", "reopen", String(found.number), "-R", repo]);
    await store.labels(found.number, PASS_LABELS, [LABELS.taken, LABELS.inPass, LABELS.parked, LABELS.parkedChef, LABELS.approved]);
    await store.comment(found.number, `Reopened by the kitchen: its fix is installed on the station (version ${version}), and the proof fails again for the same reason.\n\n${body}`);
  }
  return found.number;
}

// Where the pass files the repair of its own proof folder, with the project's name, `null` when it is private: nothing of it goes on Brigade's rail then (#6247).
export const brigadeRail = (gh: Gh, project: string, repo = BRIGADE_REPO, version = versionDuRuntime()) => ({
  repo, file: (title: string, body: string) => fileForThePass(gh, repo, title, body, builtAt(version), version),
  project: () => gh(["api", `repos/${project}`, "--jq", ".private"]).then((text) => (text.trim() === "false" ? project : null), () => null),
});

// What the supervisor sees of the defects it filed: each open one with the pull requests that fix it, and the last closed ones (a closed one is merged: its cause is gone).
export async function kitchenDefects(gh: Gh, repo = BRIGADE_REPO): Promise<string> {
  const list = await githubTicketStore(gh, repo).labelled("kitchen-defect", 20, true).then(
    (found) => found.map((one) => `${repo}#${one.number} [${one.open ? "ouvert" : "fermé"}] ${one.title}${one.open && one.fixes?.length ? ` — sa réparation : PR ${one.fixes.map((n) => `#${n}`).join(", ")}` : ""}`).join("\n"),
    (error: Error) => `could not be read: ${error.message.slice(0, 200)}`);
  return list || "aucun";
}
