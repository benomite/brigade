// What the chef sees on a design request (spec 8.5, 8.6): the images, read through the GitHub API from the project's own
// repository, at the request's `head`, in the ticket's folder. Every limit of spec 8.3 is checked here, and the `images` hash is
// computed again from the blob IDs read: if it differs from the request's, nothing is shown.
import type { CallGitHub } from "../account/board/client.ts";
import { githubHost } from "../code-host/github.ts";
import { ticketStore, ticketUrl, type TicketProvider } from "../ticket-store/provider.ts";
import { designWaiting, type Comment } from "../board/parked-chef-github.ts";
import type { ReviewDiagram } from "../../../runtime/src/shared/design/diagram.ts";
import { LIMITS, NO_IMAGES, coveringReview, filesOf, isAudioName, parseReview, parseSketches, pngProblem, readSettings, reviewHash, sketchesHash, visible, type ReviewRequest, type SketchesRequest } from "../../../runtime/src/shared/design/review-file.ts";
export type Picture = { data: string } | { error: string }; // data: "data:image/png;base64,…" (an audio sample: "data:audio/…")
export type DesignSeen =
  | { kind: "review"; request: ReviewRequest; title: string; asked: string; prUrl: string; reasons: string; diagram: ReviewDiagram | { invalid: string } | null; screens: ({ name: string; note: string; build: string | null } & Record<"before" | "after" | "reference" | "sample", Picture | null>)[] }
  | { kind: "sketches"; request: SketchesRequest; question: string; issueUrl: string; sketches: { letter: "A" | "B" | "C"; name: string; reason: string; recommended: boolean; image: Picture }[] };

const BLOB = /^[0-9a-f]{1,64}$/;
// Blobs (base64) by repository and blob ID: a blob never changes, so a second reading calls nothing.
const kept = new Map<string, string>();
class Refused extends Error {}

// The comments of a ticket, oldest first (ten pages of a hundred at most).
export async function commentsOf(read: CallGitHub, repository: string, ticket: number, provider?: TicketProvider): Promise<Comment[]> {
  const get = async (path: string) => {
    const answer = await read(path);
    if (answer.status !== 200 || !Array.isArray(answer.data)) throw new Error(`GitHub answered HTTP ${answer.status} on the comments of #${ticket}`);
    return answer.data;
  };
  return (await ticketStore(provider, repository, get).allComments(ticket)) as Comment[];
}

const object = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

// The ticket's acceptance criteria, or the start of its body when it has none: plain text.
function askedOf(body: string): string {
  const lines = body.split(/\r?\n/);
  const at = lines.findIndex((line) => /^\W*acceptance criteria\b/i.test(line));
  const rest = at === -1 ? lines : lines.slice(at + 1);
  const end = at === -1 ? -1 : rest.findIndex((line) => /^#{1,6}\s/.test(line));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n").trim().slice(0, LIMITS.text);
}

// `look`: a card to look at (board/look-github.ts), whose screens are read as those of a review already merged: its PR and the images hash its marker gives, from the proof the pass kept.
export async function readDesign({ repository, ticket, read, provider, look }: { repository: string; ticket: number; read: CallGitHub; provider?: TicketProvider; look?: { pr: number; hash: string } }): Promise<DesignSeen | { refused: string }> {
  const get = async (path: string): Promise<Record<string, unknown>> => {
    const answer = await read(path);
    if (answer.status !== 200) throw new Error(`GitHub answered HTTP ${answer.status} on ${path.split("?")[0]}`);
    return object(answer.data);
  };
  try {
    if (!Number.isSafeInteger(ticket) || ticket < 1) throw new Refused("no such ticket");
    const waiting = look === undefined ? designWaiting(await commentsOf(read, repository, ticket, provider)) : { request: { kind: "review", pr: look.pr, head: "", images: look.hash, change: "none" } as ReviewRequest, reasons: "", diagram: null };
    if (waiting === null) throw new Refused("no design request waits on this ticket: it was answered or replaced");
    const { request, reasons, diagram } = waiting;
    // A review whose proof is the change alone shows no image: nothing is read from the repository.
    if (request.kind === "review" && request.images === NO_IMAGES) return review([]);
    // A child of an epic draws its sketches in the epic's folder; a ticket with no such folder, in its own.
    const epic = request.kind === "sketches" ? /^Epic: #(\d+)/m.exec(String(object((await ticketStore(provider, repository, read).ticket(ticket)).data).body ?? ""))?.[1] : undefined;
    const folders = request.kind === "review" ? [`docs/captures/${ticket}`] : [...(epic === undefined ? [] : [`docs/captures/${epic}/sketches`]), `docs/captures/${ticket}/sketches`];
    let folder = folders[0] as string;
    const host = githubHost(repository, read);
    // The proof the pass made is a commit of its own, `refs/brigade/proof/<n>`; a request with no such ref reads the delivery's head. Either way the images hash below decides.
    const proof = request.kind === "review" ? object(object((await read(`/repos/${repository}/git/ref/brigade/proof/${ticket}`)).data).object).sha : undefined;
    const at = typeof proof === "string" && BLOB.test(proof) ? proof : request.head;
    let listing = await host.file(folder, at);
    for (const other of folders.slice(1)) if (listing.status !== 200) (folder = other), (listing = await host.file(folder, at));
    if (listing.status !== 200 || !Array.isArray(listing.data)) throw new Refused(`the folder ${folder} cannot be read at ${at.slice(0, 7)}`);
    const entries = new Map(listing.data.map(object).map((one) => [String(one.name), one]));
    // A file the request names: a plain PNG or JSON file of the folder, within the size limit, never a link.
    const entryOf = (name: string, one = entries.get(name)) => {
      if (one === undefined || one.type !== "file" || typeof one.sha !== "string" || !BLOB.test(one.sha) || typeof one.size !== "number" || one.size > (name.endsWith(".json") ? LIMITS.reviewBytes : isAudioName(name) ? LIMITS.audioBytes : LIMITS.imageBytes)) throw new Refused(`${name} is missing, not a plain file, or larger than its limit`);
      return one.sha;
    };
    const blob = async (sha: string): Promise<{ bytes: Uint8Array; base64: string }> => {
      const key = `${repository}@${sha}`;
      if (!kept.has(key)) {
        const one = await get(`/repos/${repository}/git/blobs/${sha}`);
        if (one.encoding !== "base64" || typeof one.content !== "string") throw new Error("the blob is not base64");
        if (kept.size >= 60) kept.delete(kept.keys().next().value as string);
        kept.set(key, one.content.replace(/\s/g, ""));
      }
      const base64 = kept.get(key) as string;
      // `atob`, not `Buffer`: the phone reads this file too, in a WebView (actions-github-phone.ts). A plain loop, not
      // `Uint8Array.from(text, fn)`: a callback per byte makes a 1 MB blob take 200 ms.
      const text = atob(base64);
      const bytes = new Uint8Array(text.length);
      for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
      return { bytes, base64 };
    };
    let parsed;
    try {
      parsed = request.kind === "review" ? parseReview(new TextDecoder().decode((await blob(entryOf("review.json"))).bytes)) : parseSketches(new TextDecoder().decode((await blob(entryOf("sketches.json"))).bytes));
    } catch (error) {
      if (error instanceof Refused) throw error;
      throw new Refused(`the description file cannot be read: ${(error as Error).message}`);
    }
    if ("invalid" in parsed) throw new Refused(parsed.invalid);
    const names = "screens" in parsed ? parsed.screens.flatMap(filesOf) : parsed.sketches.map((one) => one.image);
    const blobs = new Map<string, string>();
    for (const name of names) blobs.set(name, entryOf(name));
    const hash = "screens" in parsed ? await reviewHash(parsed, blobs) : await sketchesHash(parsed, blobs);
    if (hash !== request.images) throw new Refused("the images are not the ones the kitchen asked about: read the request again");
    // The review: the ticket's title and what it asked, the pull request's address, and the screens read.
    async function review(screens: Extract<DesignSeen, { kind: "review" }>["screens"]): Promise<DesignSeen> {
      const issue = await ticketStore(provider, repository, get).ticket(ticket);
      return { kind: "review", request: request as ReviewRequest, title: visible(String(issue.title ?? "")), asked: visible(askedOf(String(issue.body ?? ""))), prUrl: `https://github.com/${repository}/pull/${(request as ReviewRequest).pr}`, reasons: visible(reasons), diagram, screens };
    }
    const picture = async (name: string | null): Promise<Picture | null> => {
      if (name === null) return null;
      let loaded;
      try {
        loaded = await blob(blobs.get(name) as string);
      } catch (error) {
        return { error: `${name} cannot be read: ${(error as Error).message}` };
      }
      // An audio sample is played by the view's own player: only its size (checked above) and its type by name are known.
      if (isAudioName(name)) return { data: `data:audio/${/\.m4a$/i.test(name) ? "mp4" : name.split(".").pop()};base64,${loaded.base64}` };
      const problem = pngProblem(loaded.bytes);
      if (problem !== null) throw new Refused(`${name} is ${problem}`);
      return { data: `data:image/png;base64,${loaded.base64}` };
    };
    // The files the pull request changes (ten pages of a hundred at most), or `null` when GitHub does not say.
    async function changedFiles(): Promise<string[] | null> {
      const names: string[] = [];
      for (let page = 1; page <= 10; page++) {
        const answer = await host.pullFiles((request as ReviewRequest).pr, page);
        if (answer.status !== 200 || !Array.isArray(answer.data)) return null;
        names.push(...answer.data.map((one) => String(object(one).filename)));
        if (answer.data.length < 100) break;
      }
      return names;
    }
    // The reference image is the one the project's review rule declares (`reference` in `.brigade/kitchen.json`, on its default branch), never one the delivery supplies.
    async function reference(): Promise<Picture | null> {
      const kitchen = await host.file(".brigade/kitchen.json");
      if (kitchen.status === 404) return null;
      const settings = readSettings(new TextDecoder().decode((await blob(entryOf(".brigade/kitchen.json", object(kitchen.data)))).bytes));
      // The rule that applies: the review that covers the files the pull request changes, the one the kitchen took the tool and the judge from. With the files unreadable: the first asking for captures of the request's judge.
      const changed = await changedFiles();
      const rules = "reviews" in settings ? settings.reviews.filter((one) => one.judge === ((request as ReviewRequest).judge ?? "chef") && one.reference !== undefined) : [];
      const found = "reviews" in settings && changed !== null ? coveringReview(settings.reviews, changed)?.reference : (rules.find((one) => one.proof !== null) ?? rules[0])?.reference;
      if (found === undefined) return null;
      blobs.set(found, entryOf(found, object((await host.file(found)).data)));
      return picture(found);
    }
    if ("screens" in parsed) {
      const shared = await reference();
      const screens = await Promise.all(parsed.screens.map(async ({ name, note, build, ...files }) => ({ name, note, build: build ?? null, before: await picture(files.before), after: await picture(files.after), reference: shared, sample: await picture(files.sample ?? null) })));
      return review(screens);
    }
    const sketches = await Promise.all(parsed.sketches.map(async (one) => ({ letter: one.letter, name: one.name, reason: one.reason, recommended: one.recommended, image: (await picture(one.image)) as Picture })));
    return { kind: "sketches", request: request as SketchesRequest, question: parsed.question, issueUrl: ticketUrl(provider, repository, ticket), sketches };
  } catch (error) {
    return { refused: error instanceof Refused ? error.message : `the design request cannot be read: ${(error as Error).message}` };
  }
}
