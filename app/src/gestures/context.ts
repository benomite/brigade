// What a session is told about the kitchen's gestures (gestures.ts): the exact command, with the `node` and the path of this computer, and
// the repository of the project when the app knows it. The second's start-of-session hook plays it (`hook-of-gestures.ts`); the card's second
// reads the same words in its own context (second/card/guard.ts). Nothing here names the provider: the command speaks Brigade's words.
import { sep } from "node:path";
import { cite1 } from "../../../runtime/src/shared/second/hook-of-the-file.ts";

// The command a session runs: `<node> <script> <repository>`.
export const commandOf = (repository: string, node: string, script: string, separator: string = sep): string => `${cite1(node, separator)} ${cite1(script, separator)} ${repository === "" ? "<owner>/<repo>" : repository}`;

export function contextOfGestures(repository: string, node: string, script: string, separator: string = sep): string {
  const run = commandOf(repository, node, script, separator);
  return [
    "To read or write the project's tickets and deliveries — a ticket, its comments and labels, a new ticket, a delivery — run exactly this command, whatever service holds them. Never a provider's own command line:",
    `  ${run} ticket read <n>   |   ticket list [--label <label>] [--search '<text>'] [--all]`,
    `  ${run} ticket comment <n> --body '<text>'   |   ticket label <n> [--add <label>] [--remove <label>]   |   ticket close <n>   |   ticket reopen <n>`,
    `  ${run} ticket open --title '<title>' --body '<text>' [--label <label>]…`,
    `  ${run} delivery read <n>   |   delivery list [--search '<text>'] [--all]   |   delivery comment <n> --body '<text>'`,
    `  ${run} delivery open --head <branch> --base <branch> --title '<title>' --body '<text>'`,
    "Put a text between apostrophes: it may then run over several lines and hold `?`, Markdown, `&` and `$`. Its output says what was read or done, or why nothing was; relay a refusal word for word.",
  ].join("\n");
}
