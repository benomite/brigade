// The reviews of the open project that reached the chef with their images over the last day, and those without (#6276): read with the board,
// at most every ten minutes, never during the budget's pause (budget-github.ts: the call under budget throws `ReadsInPause`, the last share stays),
// and counted by the kitchen's own rule (`imagesOf`), from the trusted comments of the day. Null: the reading failed.
import type { CallGitHub } from "./account/board/client.ts";
import { ReadsInPause } from "./budget-github.ts";
import { readGitHub, text } from "./ticket-store/github.ts";
import { ticketStore, type TicketProvider } from "./ticket-store/provider.ts";
import type { ImagesShare } from "./board/epic-groups.ts";
import { imagesOf } from "../../runtime/src/shared/design/decisions.ts";
import { TRUSTED } from "../../runtime/src/shared/trust.ts";
const FRESHNESS_MS = 10 * 60_000, DAY_MS = 86_400_000;

export function holdTheReviewImages({ appeler: call, maintenant: now = Date.now }: { appeler: CallGitHub; maintenant?: () => number }) {
  const last = new Map<string, { at: number; share: ImagesShare | null }>();
  return {
    // Nothing (`undefined`) for a project that is not open, or while the pause holds the reading with no share kept.
    async lire(repository: string, open: boolean, provider?: TicketProvider): Promise<ImagesShare | null | undefined> {
      if (!open) return undefined;
      const kept = last.get(repository);
      if (kept !== undefined && now() - kept.at < FRESHNESS_MS) return kept.share;
      const at = now();
      let share: ImagesShare | null = null;
      try {
        const said = await ticketStore(provider, repository, (path) => readGitHub(call, path)).saidSince(at - DAY_MS);
        const showed = said.filter((one) => TRUSTED.has(text(one.author_association)) && at - Date.parse(text(one.created_at)) <= DAY_MS).map((one) => imagesOf(text(one.body)));
        share = { shown: showed.filter((one) => one === true).length, unseen: showed.filter((one) => typeof one === "string").length };
      } catch (error) {
        if (error instanceof ReadsInPause) return kept?.share;
      }
      last.set(repository, { at, share });
      return share;
    },
  };
}
