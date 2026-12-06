import { runSequence } from "./run.ts";
import { generate } from "./steps.ts";
const seed = Number(process.argv[2] ?? 1);
const t = Date.now();
const { violation, log } = await runSequence(generate(seed, Number(process.argv[3] ?? 28)));
console.log(`seed ${seed}: ${violation === null ? "ok" : JSON.stringify(violation)} in ${Date.now() - t} ms`);
if (violation !== null || process.env.LOG) console.log(log.slice(-80).join("\n"));
process.exit(0);
