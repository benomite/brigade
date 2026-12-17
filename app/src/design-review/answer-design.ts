// The chef's answer to a design request (spec 8.4, 8.6): one comment, then `parked:chef` removed. The app never merges: the kitchen
// reads the comment and merges if the delivery is still what the chef saw. Every step replays after a timeout without posting twice.
import { ticketStore } from "../ticket-store/provider.ts";
import { GESTURE_OF_APPROVAL, commentOfAnswer, type ClientOfTheAnswer } from "../board-actions/answer-github.ts";
import { postOnce } from "../board-actions/post-once.ts";
import { LABEL_PARKED_CHEF, designWaiting } from "../board/parked-chef-github.ts";
import { answerOf } from "../../../runtime/src/shared/design/decisions.ts";
import { LENGTH_MAX } from "../discussion.ts";
import { NO_IMAGES, answerBody, readAnswer, type DesignAnswer } from "../../../runtime/src/shared/design/review-file.ts";
import { commentsOf } from "./read-review.ts";
const same = (a: string, b: string) => a.replace(/\r\n/g, "\n").trimEnd() === b.replace(/\r\n/g, "\n").trimEnd();
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
export type DesignSent = { sent: true } | { changed: true } | { notSent: string } | { unknown: string };

export async function answerDesign({ repository, ticket, answer, client }: { repository: string; ticket: number; answer: DesignAnswer; client: ClientOfTheAnswer }): Promise<DesignSent> {
  // A request that shows no image takes the plain form of ticket 4 (the approval gesture, or the words); one that shows images, the marker with its hash.
  const plain = answer?.images === NO_IMAGES && (answer.decision === "approve" || answer.decision === "send-back");
  const body = typeof answer?.text === "string" ? (plain ? (answer.decision === "approve" ? commentOfAnswer(GESTURE_OF_APPROVAL, answer.text || "Approved.") : commentOfAnswer("resume", answer.text)) : answerBody(answer)) : "";
  // An answer the kitchen would not read (a send-back with no words, or words that read as an approval, a marker broken by a field) is never sent.
  const read = answerOf(body);
  const readable = plain ? read.approves === (answer.decision === "approve") && (read.approves || read.text !== "") : readAnswer(body)?.decision === answer?.decision;
  if (!Number.isSafeInteger(ticket) || ticket < 1 || !readable) return { notSent: "nothing was sent: this answer is empty or malformed" };
  if (body.length > LENGTH_MAX || body.includes("\0")) return { notSent: `nothing was sent: GitHub refuses a comment over ${LENGTH_MAX} characters, and the answer carries no NUL` };
  let waiting;
  try {
    waiting = designWaiting(await commentsOf(client.lire, repository, ticket, client.provider));
  } catch (error) {
    return { notSent: `nothing was sent: the request cannot be read again (${message(error)})` };
  }
  const { request } = waiting ?? {};
  const asked = request?.kind === "review" ? answer.decision === "approve" || answer.decision === "send-back" ? request.pr === answer.pr && request.change === answer.change : false : request?.kind === "sketches" && (answer.decision === "choose" || answer.decision === "others");
  if (waiting === null || !asked || request?.images !== answer.images) return { changed: true };
  // This very answer already stands (a retry): nothing is posted again. Otherwise only a copy after the standing answer is this one.
  const posted = waiting.answer !== null && same(waiting.answer.body, body) ? { posted: waiting.answer.id } : await postOnce({ repository, ticket, body, after: waiting.answer?.id ?? waiting.id, client });
  if (!("posted" in posted)) return posted;
  // Sent only if the kitchen will read it: the latest valid answer to the request that stands then. A newer request, or a
  // later answer, and it is not: the label stays, and the view reads the ticket again.
  let thread;
  try {
    thread = await commentsOf(client.lire, repository, ticket, client.provider);
  } catch (error) {
    return { unknown: `your answer is posted, but the comments cannot be read again to check that it counts (${message(error)}): send it again, it is not posted twice` };
  }
  const now = designWaiting(thread)?.answer ?? null;
  if (now === null || !same(now.body, body)) return thread.some(({ id }) => id === posted.posted) ? { changed: true } : { unknown: "your answer is posted, but GitHub does not show it yet: send it again, it is not posted twice" };
  try {
    const removed = await ticketStore(client.provider, repository, client.lire, client.ecrire).unlabel(ticket, LABEL_PARKED_CHEF);
    if (removed.status === 200 || removed.status === 404) return { sent: true };
    return { unknown: `your answer is posted, but \`${LABEL_PARKED_CHEF}\` was not removed (HTTP ${removed.status}): send it again, only the label is retried` };
  } catch (error) {
    return { unknown: `your answer is posted, but \`${LABEL_PARKED_CHEF}\` was not removed (${message(error)}): send it again, only the label is retried` };
  }
}
