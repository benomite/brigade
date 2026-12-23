// A defect of the kitchen itself is filed as a `prio:0` ticket on Brigade's own repository, once: the supervisor asks by gesture, the kitchen files, the agent gets no new way out.
import type { Gh } from "../../kitchen/github.ts";
import { imagesOf } from "../../shared/design/decisions.ts";
import { visible } from "../../shared/design/limits.ts";
import { bounded } from "../../bounded.ts";
import { decided, type KitchenSettings } from "../../shared/design/review-file.ts";
import { githubTicketStore, saidSince } from "./github.ts";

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

// The share of a project's reviews that reach the chef with their images (#6276). A review without screens reads as normal one by one ("the chef
// checks it on screen"), so for a day none reached the chef with images and nothing said so. For a project whose review names a proof tool, at
// most every half hour (the kitchen calls it once a turn), what each request of the last day showed is read by `imagesOf`: when at least two came
// without images and they are most of them, that is one defect of the kitchen on Brigade, with the reasons the requests gave, never one per
// review. An open one is not filed again; once one is closed (its repair merged), only the reviews asked since count.
const readAt = new Map<string, number>(); // when each project's reviews were last counted
type Share = { shown: number; reasons: string[] }; // `reasons`: why each review that showed no images showed none
const shareOf = (comments: ReadonlyArray<{ body: string; at: number }>, since: number): Share => {
  const said = comments.filter((one) => one.at > since).map((one) => imagesOf(one.body));
  return { shown: said.filter((one) => one === true).length, reasons: said.filter((one) => typeof one === "string") };
};
const most = (share: Share) => share.reasons.length >= 2 && share.reasons.length > share.shown;
// A count that fails, or never ends, is logged and holds nothing else of the turn (#6231).
type Project = { gh: Gh; repo: string; ticketsRepo?: string; settings?: () => KitchenSettings | null; now?: () => number; log: (line: string) => void };
export const watchReviewImages = (project: Project, repo = BRIGADE_REPO): Promise<void> =>
  bounded(() => countImages(project, repo), "the reviews' images", 5 * 60_000).catch((error: Error) => project.log(`the reviews' images could not be counted — ${error.message}`));
async function countImages({ gh, log, ...project }: Project, repo: string): Promise<void> {
  const settings = project.settings?.() ?? null, at = (project.now ?? Date.now)();
  if (!decided(settings).design || (settings?.providers?.ticketStore ?? "github") !== "github" || at - (readAt.get(project.repo) ?? -Infinity) < 30 * 60_000) return;
  readAt.set(project.repo, at);
  const comments = await saidSince(gh, project.ticketsRepo ?? project.repo, at - 86_400_000), rail = brigadeRail(gh, project.repo, repo);
  if (!most(shareOf(comments, at - 86_400_000))) return;
  const name = (await rail.project()) ?? "a private project", title = `Most reviews of ${name} reach the chef without images`;
  const filed = (JSON.parse(await gh(["issue", "list", "-R", repo, "--state", "all", "--label", "kitchen-defect", "--limit", "100", "--json", "title,state,closedAt"])) as Array<{ title: string; state: string; closedAt?: string | null }>).filter((one) => one.title === title);
  const share = shareOf(comments, Math.max(at - 86_400_000, ...filed.map((one) => Date.parse(one.closedAt ?? "") || 0))), total = share.shown + share.reasons.length;
  if (filed.some((one) => one.state === "OPEN") || !most(share)) return;
  const reasons = [...new Set(share.reasons)].slice(0, 10).map((reason) => `- ${share.reasons.filter((one) => one === reason).length} × ${visible(reason.slice(0, 300))}`);
  const body = `In the last day, ${share.reasons.length} of the ${total} reviews of ${name} that change screens reached the chef without images: each one says the chef checks it on screen, so none of them shows the kitchen failing.\n\n${name === project.repo ? `The reasons the requests gave:\n\n${reasons.join("\n")}` : "The project is private: nothing it said is written here."}\n\nRepair the kitchen so that its proofs show the screens again (\`agents/kitchen/proof-tool.md\`).`;
  await rail.tickets.ensureLabels(DEFECT_LABELS);
  log(`kitchen defect filed as ${repo}#${await rail.tickets.open(title, body, DEFECT_LABELS)}: ${share.reasons.length} of ${total} reviews of the last day reached the chef without images`);
}
