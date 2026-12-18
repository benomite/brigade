// A comment posted once: GitHub may accept it and still time out, and a retry must not post it twice. After a timeout or
// a 5xx, the comments after `after` are read: the same trusted body is the comment posted. A body that is not found is never
// "not sent", because GitHub may show a comment late.
import type { ClientOfTheAnswer } from "./answer-github.ts";
import { ticketStore } from "../ticket-store/provider.ts";
import { commentsOf } from "../design-review/read-review.ts";
import { isTrusted } from "../board/parked-chef-github.ts";
export const same = (a: string, b: string) => a.replace(/\r\n/g, "\n").trimEnd() === b.replace(/\r\n/g, "\n").trimEnd();
export const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export async function postOnce({ repository, ticket, body, after, client }: { repository: string; ticket: number; body: string; after: number; client: ClientOfTheAnswer }): Promise<{ posted: number } | { notSent: string } | { unknown: string }> {
  // The id of the comment already there with this body, after the request.
  const found = async (): Promise<number | null> => {
    const one = (await commentsOf(client.lire, repository, ticket, client.provider)).find((comment) => typeof comment.id === "number" && comment.id > after && isTrusted(comment) && same(comment.body as string, body));
    return one === undefined ? null : (one.id as number);
  };
  try {
    const already = await found();
    if (already !== null) return { posted: already };
  } catch (error) {
    return { notSent: `nothing was sent: the comments of #${ticket} cannot be read first (${message(error)})` };
  }
  let reason: string;
  try {
    const answer = await ticketStore(client.provider, repository, client.lire, client.ecrire).comment(ticket, body);
    const id = (answer.data as { id?: unknown } | null)?.id;
    if (answer.status === 201) return { posted: typeof id === "number" ? id : 0 };
    if (answer.status < 500) return { notSent: `nothing was sent: GitHub refused the comment (HTTP ${answer.status})` };
    reason = `GitHub answered HTTP ${answer.status}`;
  } catch (error) {
    reason = message(error);
  }
  try {
    const posted = await found();
    if (posted !== null) return { posted };
  } catch {}
  return { unknown: `the answer may or may not be posted on #${ticket} (${reason}): retry, the kitchen's comment list is read before anything is posted again` };
}
