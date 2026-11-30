// A ticket the kitchen closes is closed for real (#4941): `gh issue close --comment` posts its comment
// first, so a refused or lost closing left a ticket saying "Closed" while it stayed open. The kitchen now
// closes, reads the ticket's state back, and only then says why it closed it. A closing that fails says so
// on the ticket once, with the reason, and throws: no caller reports it as done.
import { inert } from "./chef-approval.ts";

type Gh = (args: string[], input?: string) => Promise<string>;

export async function closeChecked(gh: Gh, repo: string, issue: number, body: string, reason: string): Promise<void> {
  const r = ["-R", repo];
  const state = async () => (JSON.parse(await gh(["api", `repos/${repo}/issues/${issue}`])) as { state?: string }).state;
  const why = await gh(["issue", "close", String(issue), ...r, "--reason", reason]).then(
    () => state().then((now) => (now === "closed" ? "" : "the close command succeeded, but GitHub still shows the ticket open"), (error: Error) => `its state could not be read after closing: ${error.message.slice(0, 500)}`),
    (error: Error) => error.message.slice(0, 500),
  );
  if (why === "") {
    await gh(["issue", "comment", String(issue), ...r, "--body-file", "-"], inert(body));
    return;
  }
  const failure = inert(`The kitchen could not close this ticket: ${why}\n\nThe closing it was for:\n\n${body.split("\n").map((line) => `> ${line}`).join("\n")}`);
  // A retry of the same closing that fails the same way does not say it again.
  const pages = JSON.parse(await gh(["api", "--paginate", "--slurp", `repos/${repo}/issues/${issue}/comments?per_page=100`]).catch(() => "[]")) as Array<Array<{ body: string }>>;
  if (!pages.flat().some((one) => one.body.trim() === failure.trim())) await gh(["issue", "comment", String(issue), ...r, "--body-file", "-"], failure);
  throw new Error(`#${issue} not closed — ${why}`);
}
