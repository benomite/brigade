// The game-project case, end to end: a project declares a voice tool (ElevenLabs-like), a fake cook writes lines of dialogue and asks
// the kitchen for their voice files. The service is faked; the key is found nowhere the cook can read, nor in the logs or the delivery.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, connect, type AddressInfo } from "node:net";
import { createServer as httpServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { callTool } from "../src/tools/call.ts";
import { answersOf, askTool, servePending } from "../src/tools/spool.ts";
import { readTools } from "../src/shared/tools-declaration.ts";
import { posixOnly } from "./support/plateforme.ts";

const KEY = "xi-9fQ2mTz7LpV4cYb8Nd1Kw";
const encodings = (value: string) => [value, Buffer.from(value).toString("base64"), Buffer.from(value).toString("hex"), encodeURIComponent(value)];

// The voice tool of the project: for each line, POST it to the service through the tool's gate, with the key in a header.
const VOICE = `#!/usr/bin/env node
const http = require("node:http"), fs = require("node:fs"), path = require("node:path");
const [id, ...words] = process.argv.slice(2);
const proxy = Number(process.env.HTTP_PROXY.split(":").pop());
const connect = http.request({ host: "127.0.0.1", port: proxy, method: "CONNECT", path: "api.elevenlabs.io:443" });
connect.on("connect", (res, socket) => {
  if (res.statusCode !== 200) { console.error("gate refused: " + res.statusCode); process.exit(1); }
  const req = http.request({ createConnection: () => socket, host: "api.elevenlabs.io", method: "POST", path: "/v1/text-to-speech/narrator", headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY } }, (answer) => {
    const chunks = []; answer.on("data", (c) => chunks.push(c)); answer.on("end", () => {
      fs.mkdirSync(path.join(process.env.BRIGADE_WORKTREE, "audio"), { recursive: true });
      fs.writeFileSync(path.join(process.env.BRIGADE_WORKTREE, "audio", id + ".mp3"), Buffer.concat(chunks));
      console.log("voice " + id + ": " + Buffer.concat(chunks).length + " bytes");
    });
  });
  req.end(JSON.stringify({ text: words.join(" ") }));
});
connect.end();
`;

test("a cook asks the voice tool for the lines it wrote: audio lands in the worktree, the key nowhere it can read", { skip: posixOnly("the tool is an executable script, which Windows does not run by its shebang") }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "tools-voice-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const base = join(dir, "base"), worktree = join(dir, "wt");
  mkdirSync(join(base, "tools"), { recursive: true });
  writeFileSync(join(base, "tools", "voice.js"), VOICE);
  chmodSync(join(base, "tools", "voice.js"), 0o755);
  const { tools, problemes } = readTools(JSON.stringify({ tools: [{ name: "voice", command: "tools/voice.js", hosts: ["api.elevenlabs.io"], secret: "ELEVENLABS_API_KEY" }] }));
  assert.deepEqual(problemes, []);

  // The faked service: it checks the key, then answers audio bytes that repeat the key (a careless service) to prove the masking.
  const seen: string[] = [];
  const service = httpServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      seen.push(`${req.headers["xi-api-key"] === KEY ? "key ok" : "bad key"}: ${(JSON.parse(body) as { text: string }).text}`);
      res.end(Buffer.from(`ID3-fake-audio key=${KEY} text=${body}`));
    });
  }).listen(0, "127.0.0.1");
  await new Promise((done) => service.once("listening", done));
  t.after(() => void service.close());
  const reached: string[] = [];
  const joindre = (host: string, port: number) => (reached.push(`${host}:${port}`), connect({ host: "127.0.0.1", port: (service.address() as AddressInfo).port }));

  // A worktree that is a git repository, and the kitchen serving it (what it logs is collected).
  execFileSync("git", ["init", "-q", "-b", "main", worktree], { stdio: "ignore" });
  const logs: string[] = [];
  const handle = async (name: unknown, args: unknown) => {
    const result = await callTool({ tools, name, args, root: base, stateDir: join(dir, "state"), secrets: { ELEVENLABS_API_KEY: KEY }, joindre, onRefused: (host, port) => logs.push(`refused ${host}:${port}`) });
    logs.push(`tool ${String(name)}: ${result.ok ? "done" : `failed (${result.error ?? result.exit})`}`);
    return result;
  };
  const served = new Set<string>(), serving = setInterval(() => void servePending(worktree, handle, served), 20);
  t.after(() => clearInterval(serving));

  // The fake cook: writes its dialogue, then asks for the voice of each line.
  const dialogue = ["Welcome, traveller.", "The bridge is out."];
  writeFileSync(join(worktree, "dialogue.json"), JSON.stringify(dialogue));
  const told: string[] = [];
  for (const [index, line] of dialogue.entries()) {
    const result = await askTool(worktree, "voice", [`line-${index + 1}`, line], { pollMs: 20, timeoutMs: 2000 });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.deepEqual(result.files, [`audio/line-${index + 1}.mp3`]);
    told.push(result.output, ...result.files);
  }

  clearInterval(serving);

  // The audio files are in the worktree, and the service got the key and the lines.
  assert.deepEqual(readdirSync(join(worktree, "audio")).sort(), ["line-1.mp3", "line-2.mp3"]);
  assert.match(readFileSync(join(worktree, "audio", "line-2.mp3"), "utf8"), /^ID3-fake-audio key=\[secret:ELEVENLABS_API_KEY\] text=.*The bridge is out\./);
  assert.deepEqual(seen, ["key ok: Welcome, traveller.", "key ok: The bridge is out."]);
  assert.deepEqual(reached, ["api.elevenlabs.io:443", "api.elevenlabs.io:443"]);

  // The delivery: what the cook commits.
  const git = (...args: string[]) => execFileSync("git", ["-C", worktree, "-c", "user.name=cook", "-c", "user.email=cook@example.org", ...args], { encoding: "utf8" });
  git("add", "-A", "--", ".", ":!.brigade-tools");
  git("commit", "-q", "-m", "#1 — dialogue and voices");
  const delivery = git("show", "--format=%B", "--patch", "--binary", "HEAD");
  assert.match(git("ls-tree", "-r", "--name-only", "HEAD"), /audio\/line-1\.mp3/);

  // Everywhere the cook can look: its environment, every file of its worktree (git's own included), what the tool told it, the kitchen's
  // answers beside the worktree, the kitchen's logs, the delivery. Under every encoding a careless tool could have used.
  const files = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? files(join(folder, entry.name)) : [join(folder, entry.name)]));
  const places: Record<string, string> = {
    "the cook's environment": JSON.stringify(process.env),
    "the output the cook was told": told.join("\n"),
    "the kitchen's answers": readFileSync(answersOf(worktree), "utf8"),
    "the kitchen's logs": logs.join("\n"),
    "the delivery": delivery,
    ...Object.fromEntries(files(worktree).map((file) => [`the file ${file.slice(worktree.length + 1)}`, readFileSync(file).toString("latin1")])),
  };
  assert.deepEqual(logs, ["tool voice: done", "tool voice: done"]);
  for (const [place, text] of Object.entries(places)) for (const form of encodings(KEY)) assert.equal(text.includes(form), false, `the key is in ${place}`);
  assert.equal(process.env.ELEVENLABS_API_KEY, undefined);
});
