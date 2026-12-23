// The share of a project's reviews that reach the chef with their images (#6276). A review without screens reads as normal one by one ("the chef
// checks it on screen"), so for a day none reached the chef with images and nothing said so: over the last day, when most of them come without,
// that is one defect of the kitchen on Brigade, with the reasons the requests gave, never one per review. Read at most every half hour.
import { imagesShare, type ImagesShare } from "./shared/design/decisions.ts";
import { visible } from "./shared/design/limits.ts";
import type { TicketStore } from "./ticket-store/store.ts";

const DAY_MS = 86_400_000, EVERY_MS = 30 * 60_000, LABELS = ["fire", "prio:0", "kitchen-defect"];
type Context = {
  proved: () => boolean; // a review of the project names a proof tool
  said: (since: number) => Promise<Array<{ body: string; at: number }>>; // the project's trusted comments since then
  brigade: { tickets: Pick<TicketStore, "labelled" | "open" | "ensureLabels">; repo: string; project: () => Promise<string | null> }; // `null`: a private project
  now: () => number; log: (line: string) => void;
};

export function reviewImagesWatch({ proved, said, brigade, now, log }: Context) {
  let readAt = -Infinity;
  return async function watchImages() {
    if (!proved() || now() - readAt < EVERY_MS) return;
    readAt = now();
    const comments = await said(readAt - DAY_MS), most = (share: ImagesShare) => share.unseen >= 2 && share.unseen > share.shown;
    if (!most(imagesShare(comments, readAt))) return;
    const project = await brigade.project(), title = `Most reviews of ${project ?? "a private project"} reach the chef without images`;
    // A defect already open is not filed twice; once one is closed (its repair merged), only the reviews asked since count.
    const filed = (await brigade.tickets.labelled("kitchen-defect", 100, true)).filter((one) => one.title === title), since = Math.max(0, ...filed.map((one) => Date.parse(one.closed ?? "") || 0));
    const share = imagesShare(comments.filter((one) => one.at > since), readAt), { shown, unseen, reasons } = share;
    if (filed.some((one) => one.open) || !most(share)) return;
    const counted = [...new Set(reasons)].map((reason) => `- ${reasons.filter((one) => one === reason).length} × ${visible(reason.slice(0, 300))}`).slice(0, 10).join("\n");
    const body = `In the last day, ${unseen} of the ${shown + unseen} reviews of ${project ?? "a private project"} that change screens reached the chef without images: each one says the chef checks it on screen, so none of them shows the kitchen is failing.\n\n${project === null ? "The project is private: nothing it said is written here." : `The reasons the requests gave:\n\n${counted}`}\n\nRepair the kitchen so that its proofs show the screens again (\`agents/kitchen/proof-tool.md\`).`;
    await brigade.tickets.ensureLabels(LABELS);
    log(`kitchen defect filed as ${brigade.repo}#${await brigade.tickets.open(title, body, LABELS)}: ${unseen} of ${shown + unseen} reviews of the last day reached the chef without images`);
  };
}
