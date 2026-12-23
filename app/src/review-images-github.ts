// The reviews of the open project that reached the chef with their images over the last day, and those without (#6276): read with the board,
// at most every ten minutes, never during the budget's pause (budget-github.ts: the call under budget throws `ReadsInPause`, the last share stays),
// and told by the kitchen's own rule (`imagesOf`), from the trusted comments of the day. Null: the reading failed; nothing: the project is not open.
import type { CallGitHub } from "./account/board/client.ts";
import { ReadsInPause } from "./budget-github.ts";
import { readGitHub, text } from "./ticket-store/github.ts";
import { ticketStore, type TicketProvider } from "./ticket-store/provider.ts";
import type { ImagesShare } from "./board/epic-groups.ts";
import { imagesOf } from "../../runtime/src/shared/design/decisions.ts";
import { TRUSTED } from "../../runtime/src/shared/trust.ts";
const FRESHNESS_MS = 10 * 60_000, DAY_MS = 86_400_000;

export function holdTheReviewImages({ appeler: call, maintenant: now = Date.now }: { appeler: CallGitHub; maintenant?: () => number }) {
  const kept = new Map<string, { at: number; share: ImagesShare | null }>();
  return async (repository: string, open: boolean, provider?: TicketProvider): Promise<ImagesShare | null | undefined> => {
    const last = kept.get(repository), at = now();
    if (!open || (last !== undefined && at - last.at < FRESHNESS_MS)) return open ? last?.share : undefined;
    const said = await ticketStore(provider, repository, (path) => readGitHub(call, path)).saidSince(at - DAY_MS).catch((error) => (error instanceof ReadsInPause ? undefined : null));
    if (said === undefined) return last?.share;
    const showed = (said ?? []).filter((one) => TRUSTED.has(text(one.author_association)) && at - Date.parse(text(one.created_at)) <= DAY_MS).map((one) => imagesOf(text(one.body)));
    const share = said && { shown: showed.filter((one) => one === true).length, unseen: showed.filter((one) => typeof one === "string").length };
    kept.set(repository, { at, share });
    return share;
  };
}
