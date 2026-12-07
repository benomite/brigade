// Searches for a rule broken by a random sequence of events (#4936):
//   node test/simulation/cli.ts [--from 1] [--count 1000] [--length 28] [--workers 8] [--rule <name>] [--budget 200] [--replay <seed>] [--steps <file.json>]
// With a fault put back (docs/runtime/simulation.md): BRIGADE_SIMULATION_FAULT=<name> node --import ./test/simulation/fault.ts test/simulation/cli.ts …
// A failure prints its seed and the shortest sequence that still breaks the rule, as a test to paste in `replays.test.ts`.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { cpus } from "node:os";
import { report, runSequence, search, type Found } from "./run.ts";
import { generate, type Step } from "./steps.ts";

const option = (name: string, fallback?: string) => { const at = process.argv.indexOf(`--${name}`); return at === -1 ? fallback : process.argv[at + 1]; };
const from = Number(option("from", "1")), count = Number(option("count", "200")), length = Number(option("length", "28"));
const stride = Number(option("stride", "1")), lane = Number(option("lane", "0")), only = option("rule"), budget = Number(option("budget", "200"));

if (option("steps") !== undefined) {
  const { violation, log } = await runSequence(JSON.parse(readFileSync(option("steps") as string, "utf8")) as Step[]);
  console.log(violation === null ? "no rule broken" : `${violation.invariant} — ${violation.message}\n${log.slice(-60).join("\n")}`);
  process.exit(violation === null ? 0 : 1);
}
if (option("replay") !== undefined) {
  const seed = Number(option("replay"));
  const { violation, log } = await runSequence(generate(seed, length));
  console.log(violation === null ? `seed ${seed}: no rule broken` : `seed ${seed}: ${violation.invariant} — ${violation.message}\n${log.slice(-60).join("\n")}`);
  process.exit(violation === null ? 0 : 1);
}
if (option("worker") !== undefined) {
  // One lane: every `stride`-th seed.
  let found: Found | null = null;
  for (let seed = from + lane; seed < from + count && found === null; seed += stride) found = await search(seed, 1, length, only, budget);
  console.log(`FOUND ${JSON.stringify(found)}`);
  process.exit(0);
}

const workers = Math.max(1, Math.min(Number(option("workers", String(Math.max(1, cpus().length - 2)))), count));
const started = Date.now();
const lanes = Array.from({ length: workers }, (_, i) => new Promise<Found | null>((resolve) => {
  const child = spawn(process.execPath, [...process.execArgv, import.meta.filename, "--worker", "1", "--from", String(from), "--count", String(count), "--length", String(length), "--stride", String(workers), "--lane", String(i), "--budget", String(budget), ...(only === undefined ? [] : ["--rule", only])], { stdio: ["ignore", "pipe", "inherit"], env: process.env });
  let out = "";
  child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString()));
  child.on("close", () => { const line = out.split("\n").find((one) => one.startsWith("FOUND ")); resolve(line === undefined ? null : (JSON.parse(line.slice(6)) as Found | null)); });
}));
const results = (await Promise.all(lanes)).filter((one): one is Found => one !== null).sort((a, b) => a.seed - b.seed);
const seconds = Math.round((Date.now() - started) / 1000);
if (results.length === 0) {
  console.log(`${count} sequences of ${length} steps from seed ${from}: no rule broken (${seconds} s)`);
  process.exit(0);
}
const [first] = results as [Found, ...Found[]];
console.log(report(first, `(${results.length} lane(s) found one, ${seconds} s; the lowest seed is shown)\n`));
process.exit(1);
