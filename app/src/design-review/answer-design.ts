// The chef's answer to a design request (spec 8.4, 8.6): one comment, then `parked:chef` removed. The app never merges: the kitchen
// reads the comment and merges if the delivery is still what the chef saw. Every step replays after a timeout without posting twice.
import type { ClientOfTheAnswer } from "../board-actions/answer-github.ts";
import { postOnce } from "../board-actions/post-once.ts";
import { LABEL_PARKED_CHEF, designWaiting } from "../board/parked-chef-github.ts";
import { LENGTH_MAX } from "../discussion.ts";
import { answerBody, readAnswer, type DesignAnswer } from "../../../runtime/src/design/review-file.ts";
import { commentsOf } from "./read-review.ts";

export type DesignSent = { sent: true } | { changed: true } | { notSent: string } | { unknown: string };

export async function answerDesign({ repository, ticket, answer, client }: { repository: string; ticket: number; answer: DesignAnswer; client: ClientOfTheAnswer }): Promise<DesignSent> {
  const body = typeof answer?.text === "string" ? answerBody(answer) : "";
  // An answer the kitchen would not read (a send-back with no words, a marker broken by a field) is never sent.
  if (!Number.isSafeInteger(ticket) || ticket < 1 || readAnswer(body)?.decision !== answer.decision) return { notSent: "nothing was sent: this answer is empty or malformed" };
  if (body.length > LENGTH_MAX || body.includes("\0")) return { notSent: `nothing was sent: GitHub refuses a comment over ${LENGTH_MAX} characters, and the answer carries no NUL` };
  let waiting;
  try {
    waiting = designWaiting(await commentsOf(client.lire, repository, ticket));
  } catch (error) {
    return { notSent: `nothing was sent: the request cannot be read again (${error instanceof Error ? error.message : String(error)})` };
  }
  const { request } = waiting ?? {};
  const asked = request?.kind === "review" ? answer.decision === "approve" || answer.decision === "send-back" ? request.pr === answer.pr && request.change === answer.change : false : request?.kind === "sketches" && (answer.decision === "choose" || answer.decision === "others");
  if (waiting === null || !asked || request?.images !== answer.images) return { changed: true };
  const posted = await postOnce({ repository, ticket, body, after: waiting.id, client });
  if (!("posted" in posted)) return posted;
  try {
    const removed = await client.ecrire("DELETE", `/repos/${repository}/issues/${ticket}/labels/${encodeURIComponent(LABEL_PARKED_CHEF)}`);
    if (removed.status === 200 || removed.status === 404) return { sent: true };
    return { unknown: `your answer is posted, but \`${LABEL_PARKED_CHEF}\` was not removed (HTTP ${removed.status}): send it again, only the label is retried` };
  } catch (error) {
    return { unknown: `your answer is posted, but \`${LABEL_PARKED_CHEF}\` was not removed (${error instanceof Error ? error.message : String(error)}): send it again, only the label is retried` };
  }
}
