#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
if (args[0] === "--version") { console.log("codex-cli 0.50.1"); process.exit(0); }
if (args[0] === "login") process.exit(0);

const input = readFileSync(0, "utf8");
const baseUrl = /base_url="([^"]+)"/.exec(args.join(" "))?.[1];
const role = input.includes("Tu es un **cook**") ? "cook" : input.includes("Tu es le **pass**") ? "pass" : "other";
await fetch(`${baseUrl}/responses`, { method: "POST", headers: { "x-role": role }, body: JSON.stringify({ model: args[args.indexOf("--model") + 1] }) });

const say = (text) => console.log(JSON.stringify({ type: "item.completed", item: { id: "i", type: "agent_message", text } }) + "\n" + JSON.stringify({ type: "turn.completed", usage: { input_tokens: 3, cached_input_tokens: 0, output_tokens: 7 } }));
if (role === "cook") {
  const issue = execFileSync("git", ["branch", "--show-current"], { encoding: "utf8" }).trim().replace("cook/", "");
  execFileSync("sh", [".claude/brigade/worktree-setup.sh", issue, process.cwd()], { stdio: "ignore" });
  execFileSync("cp", ["-R", `${process.env.FAKE_COOK_FILES}/.`, "."]);
  execFileSync("git", ["add", "-A"]);
  execFileSync("git", ["commit", "-qm", `#${issue} — wrap`]);
  say("Done: wrap is added to the library with its test, and this report is long enough to be one");
} else if (role === "pass") say("fine\nVERDICT: merge");
else say("none");
