// A screen change the pass merged on its proof, which the chef looks at afterwards: the kitchen labels its ticket `look:chef` (open or
// closed) and comments `To look at: PR #<n> merged`, with the marker `<!-- brigade:look pr=<n> images=<hash> -->` and the before/after
// images as markdown images (`![before: home](https://…)`). The card blocks nothing and is not a ticket waiting for the chef: it is
// listed apart from `attend`, until the chef dismisses it or answers with a remark (board-actions/look-github.ts).
import type { CallGitHub } from "../account/board/client.ts";
import { ticketStore, ticketUrl, type TicketProvider } from "../ticket-store/provider.ts";
import { isTrusted, type Comment } from "./parked-chef-github.ts";
import type { ToLookAt } from "../../../runtime/src/shared/to-look-at.ts";

export const LABEL_LOOK = "look:chef";
const OPENING = /^\s*To look at: PR #(\d+) merged\b/;
const MARKER = /<!-- brigade:look pr=(\d+) images=(\S+) -->/;
const IMAGE = /!\[([^\]\n]*)\]\((https:\/\/[^\s)]+)\)/g;

type Raw = Record<string, unknown>;
const object = (value: unknown): Raw => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Raw) : {});
const labelsOf = (issue: Raw): string[] => (Array.isArray(issue.labels) ? issue.labels.flatMap((one: unknown) => (typeof object(one).name === "string" ? [object(one).name as string] : [])) : []);
const text = (value: unknown): string => (typeof value === "string" ? value : "");

// What the latest trusted `To look at` comment says: its PR and images; null when no comment carries the marker of the PR it names.
export function lookOf(comments: readonly Comment[]): { pr: number; hash: string; said: string; images: ToLookAt["images"] } | null {
  for (const { body } of [...comments].reverse().filter(isTrusted)) {
    const opened = OPENING.exec(body as string);
    const marked = MARKER.exec(body as string);
    if (opened === null || marked === null || opened[1] !== marked[1]) continue;
    return { pr: Number(opened[1]), hash: marked[2] as string, said: ((body as string).split("\n\n")[0] ?? "").trim(), images: [...(body as string).matchAll(IMAGE)].map(([, label, url]) => ({ label: (label as string).trim(), url: url as string })) };
  }
  return null;
}

const prUrl = (provider: TicketProvider | undefined, repository: string, pr: number) => (provider === "gitlab" ? `https://gitlab.com/${repository}/-/merge_requests/${pr}` : `https://github.com/${repository}/pull/${pr}`);

// The cards to look at, oldest first, of every ticket labelled `look:chef`, open or closed. A ticket whose comment is not (or no longer) a
// `To look at` one is no card. Not read (GitHub refused): undefined, which says nothing was read, never that nothing is to look at.
async function readToLookAt({ depot: repository, appeler: call, provider }: { depot: string; appeler: CallGitHub; provider?: TicketProvider }): Promise<ToLookAt[] | undefined> {
  const read = async (path: string): Promise<unknown> => {
    const answer = await call(path);
    if (answer.status !== 200) throw new Error(`GitHub answered HTTP ${answer.status}`);
    return answer.data;
  };
  const tickets = ticketStore(provider, repository, read);
  try {
    const labelled = (await tickets.labelled(LABEL_LOOK)).filter((issue) => issue.pull_request === undefined && typeof issue.number === "number" && labelsOf(issue).includes(LABEL_LOOK));
    const cards = await Promise.all(
      labelled.map(async (issue): Promise<ToLookAt[]> => {
        const look = lookOf((await tickets.allComments(issue.number as number)) as Comment[]);
        const ticket = issue.number as number;
        return look === null ? [] : [{ ticket, titre: text(issue.title), url: text(object(issue).html_url) || ticketUrl(provider, repository, ticket), pr: look.pr, prUrl: prUrl(provider, repository, look.pr), hash: look.hash, said: look.said, images: look.images }];
      }),
    );
    return cards.flat();
  } catch {
    return undefined;
  }
}

// The list of a repository is read at most once in five minutes with the TODO: a card to look at is not urgent, and the app's GitHub budget
// (budget-github.test.ts) is the rail's. A gesture of the chef forgets it, so that the card he dismissed does not come back.
const kept = new Map<string, { at: number; cards: ToLookAt[] }>();
export const forgetToLookAt = (repository: string): void => void kept.delete(repository);
export async function readToLookAtKept(options: { depot: string; appeler: CallGitHub; provider?: TicketProvider; now: number }): Promise<ToLookAt[] | undefined> {
  const held = kept.get(options.depot);
  if (held !== undefined && options.now >= held.at && options.now - held.at < 5 * 60_000) return held.cards;
  const cards = await readToLookAt(options);
  if (cards !== undefined) kept.set(options.depot, { at: options.now, cards });
  return cards;
}
