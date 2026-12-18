// What a cook runs to use a tool of its project: `node runtime/src/tools/ask.ts <tool> [argument…]`, from its worktree.
// A tool with a secret is run by the kitchen, which sends back its output; this command creates the files it wrote in the worktree.
// A tool without a secret runs right here, in the cook's own sandbox, on its worktree.
import { askTool, worktreeOf } from "./spool.ts";
import { runLocal } from "./local.ts";

const [name, ...args] = process.argv.slice(2);
const worktree = worktreeOf(process.cwd());
if (name === undefined || worktree === null) {
  console.error("usage: node runtime/src/tools/ask.ts <tool> [argument…], from the worktree");
  process.exit(2);
}
const local = runLocal(worktree, name, args);
if (local !== null) process.exit(local);
const result = await askTool(worktree, name, args);
if (result.output !== "") process.stdout.write(result.output.endsWith("\n") ? result.output : `${result.output}\n`);
if (result.files.length > 0) console.error(`files written in the worktree: ${result.files.join(", ")}`);
if (result.error !== undefined) console.error(`tool refused or failed: ${result.error}`);
process.exit(result.ok ? 0 : result.exit && result.exit > 0 && result.exit < 256 ? result.exit : 1);
