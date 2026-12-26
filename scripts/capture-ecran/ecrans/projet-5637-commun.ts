// #5637: a project whose tickets the kitchen parked, read from a stand-in GitHub by the app's own reading (board/read.ts), as
// main.ts reads it: what Home and the project's page draw of it.
import type { Facts } from "../../../app/src/facts.ts";
import { withWhatAwaitingTheChef } from "../../../app/src/board/wait-of-chef.ts";
import type { CallGitHub, AnswerGitHub } from "../../../app/src/account/board/client.ts";
import { readTheBoardOfRepository } from "../../../app/src/board/read.ts";
import { statusOfBoard } from "../../../app/src/board/rail.ts";
import { MAINTENANT, type Rendu } from "./commun.ts";
import { RENDUS } from "./cuisine-figee.ts";

export type Ouverte = { number: number; title: string; labels: string[]; body?: string; parked?: string };
const ok = (data: unknown): AnswerGitHub => ({ status: 200, data });

// `parked`: the kitchen's comment that parked the ticket, put an hour before now.
export async function rendu(depot: string, ouvertes: Ouverte[]): Promise<Rendu> {
  const issues = ouvertes.map(({ number, title, labels, body = "" }) => ({ number, title, html_url: `https://github.com/${depot}/issues/${number}`, created_at: "2026-10-13T08:00:00Z", labels: labels.map((name) => ({ name })), body }));
  const appeler: CallGitHub = async (chemin) => {
    if (chemin.startsWith(`/repos/${depot}/issues?state=open`)) return ok(issues);
    if (chemin.startsWith(`/repos/${depot}/pulls?`) || chemin.startsWith(`/repos/${depot}/issues?state=closed`) || chemin.startsWith("/search/issues")) return ok(chemin.startsWith("/search") ? { items: [] } : []);
    if (chemin === `/repos/${depot}`) return ok({ default_branch: "main", permissions: { push: true } });
    const ticket = Number(/\/issues\/(\d+)\//.exec(chemin)?.[1]);
    const parked = ouvertes.find(({ number }) => number === ticket)?.parked;
    if (chemin.includes("/timeline")) return ok(parked === undefined ? [] : [{ event: "labeled", label: { name: "parked" }, created_at: "2026-10-13T09:04:00Z" }]);
    if (chemin.includes("/comments")) return ok(parked === undefined ? [] : [{ id: ticket, body: parked, author_association: "OWNER", created_at: "2026-10-13T09:04:00Z" }]);
    if (/\/issues\/\d+\/events/.test(chemin)) return ok([]);
    return { status: 404, data: { message: "Not Found" } };
  };
  const lu = await withWhatAwaitingTheChef(await readTheBoardOfRepository({ depot, appeler, maintenant: () => new Date(MAINTENANT) }), appeler);
  if (!lu.lu) throw new Error(lu.raison);
  return { ...(RENDUS.parade as Rendu), facts: lu.faits as unknown as Facts, status: statusOfBoard(lu) };
}

// The demo's one ticket, parked for the supervisor after its third failed take (runtime/src/supervision/take-failure.ts).
export const DEMO_GAREE: Ouverte = {
  number: 1,
  title: "Make the greeting friendlier",
  labels: ["fire", "model:sonnet", "effort:low", "prio:1", "try:2", "parked"],
  body: "The greeting is too curt. Change `greeting()` in `src/greeting.js` so it returns `Hello, world!` instead of `Hello`.",
  parked: "Parked for the supervisor: its take failed 3 times. Last reason: the kitchen could not create the ticket's worktree: fatal: not a git repository",
};
