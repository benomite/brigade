// Le ticket de démonstration suivi, puis sa PR fusionnée d'un clic : le nouveau venu voit le ticket avancer (en file, pris, PR ouverte,
// prête à fusionner) et fusionne lui-même. Lecture et fusion passent par le `gh` de cet ordinateur ; un échec est un état avec sa phrase.
import type { Opening } from "../first-launch.ts";
import { failedOf, run, type Demo, type Run } from "./demo.ts";
import type { Followed, Step } from "../vue/bridge.d.ts";
import type { RecordStep } from "../newcomer-times.ts";
import { columnOf } from "../board/kitchen-board.ts";
import { waitingOf } from "../board/card-waiting.ts";
import { whyParked, isTrusted, type Comment } from "../board/parked-chef-github.ts";
import { takeFailedReason } from "../../../runtime/src/shared/take-failed.ts";
import { LABELS } from "../../../runtime/src/shared/labels.ts";
export type { Followed, Step };
type Pr = { number: number; state: string };
type Viewed = { labels?: Array<{ name: string }>; comments?: Array<{ body?: unknown; authorAssociation?: unknown }> };
// Ce que la cuisine a dit du ticket, en commentaires de confiance, dans la forme que les lectures du kanban lisent.
const commentsOf = (viewed: Viewed): Comment[] => (viewed.comments ?? []).map(({ body, authorAssociation }) => ({ body, author_association: authorAssociation }));
// Un ticket que la cuisine ne sert pas : parqué (pour son superviseur ou un autre, ou une question au chef), ou sa dernière prise
// ratée. Sa raison est le mot de la cuisine sur le ticket ; l'écran de la démo dit ensuite ce qui suit.
function stoppedOf(labels: readonly string[], comments: readonly Comment[]): Extract<Followed, { state: "followed" }>["stopped"] {
  if (labels.includes(LABELS.parkedChef)) return { kind: "question", why: (whyParked(comments)?.texte ?? "").replace(/^(?:The kitchen's \w+: )?Parked for the chef(?: by its cook)?:\s*/, "") };
  if (columnOf(labels) === "parked") {
    const { who, what } = waitingOf(comments);
    return { kind: "parked", why: what ?? "", ...(who === undefined ? {} : { who }) };
  }
  const last = [...comments].reverse().find(isTrusted);
  const failed = labels.includes(LABELS.taken) || last === undefined ? null : takeFailedReason(last.body as string);
  return failed === null ? undefined : { kind: "take-failed", why: (last?.body as string).trim() };
}
export async function followTheDemo(repository: string, issue: number, runner: Run = run): Promise<Followed> {
  const gh = (...args: string[]) => runner("gh", [...args, "--repo", repository]);
  const prs = await gh("pr", "list", "--state", "all", "--limit", "5", "--json", "number,state");
  if (prs.code !== 0) return { state: "failed", reason: failedOf(repository, prs).reason };
  const found = (JSON.parse(prs.stdout || "[]") as Pr[]).sort((a, b) => b.number - a.number);
  if (found.some(({ state }) => state === "MERGED")) return { state: "followed", step: "merged" };
  const labels = await gh("issue", "view", String(issue), "--json", "labels,comments");
  if (labels.code !== 0) return { state: "failed", reason: failedOf(repository, labels).reason };
  const viewed = JSON.parse(labels.stdout || "{}") as Viewed;
  const named = viewed.labels?.map(({ name }) => name) ?? [];
  const open = found.find(({ state }) => state === "OPEN");
  // Prête : le contrôle a approuvé la PR et la garde pour le chef (`approved` à côté de `parked:chef`, runtime/src/kitchen/decide.ts).
  if (open !== undefined && named.includes("approved")) return { state: "followed", step: "ready", pr: open.number };
  const stopped = stoppedOf(named, commentsOf(viewed));
  const at: Extract<Followed, { state: "followed" }> = open !== undefined ? { state: "followed", step: "pr-open", pr: open.number } : { state: "followed", step: named.includes("taken") ? "cooking" : "queued" };
  return stopped === undefined ? at : { ...at, stopped };
}
export async function mergeTheDemo(repository: string, pr: number, runner: Run = run): Promise<{ state: "merged" } | { state: "failed"; reason: string }> {
  const done = await runner("gh", ["pr", "merge", String(pr), "--repo", repository, "--squash"]);
  return done.code === 0 ? { state: "merged" } : { state: "failed", reason: failedOf(repository, done).reason };
}
// « Create the demo » : le dépôt créé, ouvert comme tout projet, puis servi par la cuisine de cet ordinateur — sans la question « qui le cuit ».
export async function startTheDemo(on: { record?: RecordStep; create(): Promise<Demo>; open(name: string, repository: string, base: string): Promise<Opening>; serve(repository: string): Promise<{ refus: string } | { depots: string[] }> }) {
  const demo = await on.create();
  if (demo.state === "failed") return demo;
  const { project, repository } = demo;
  on.record?.("demo-created");
  const opening = await on.open(project, repository, demo.base);
  const served = opening.state === "open" ? await on.serve(repository) : undefined;
  if (served !== undefined && !("refus" in served)) on.record?.("kitchen-started");
  const refus = served === undefined ? opening.state === "open" ? undefined : opening.reason : "refus" in served ? served.refus : undefined;
  const reason = opening.state === "open" ? `The demo is open, but this computer could not start cooking it: ${refus}.` : refus;
  return refus === undefined ? { ...demo, opening } : { state: "failed" as const, project, repository, cause: "unknown" as const, reason: reason ?? "", opening };
}
