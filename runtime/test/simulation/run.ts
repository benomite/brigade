// Runs sequences against a world, and shrinks a failing one to the shortest that still breaks the same rule (#4936).
import { generate, type Step } from "./steps.ts";
import { openWorld } from "./world.ts";
import type { Violation } from "./rules.ts";

export type Outcome = { violation: Violation | null; log: string[] };

export async function runSequence(steps: readonly Step[]): Promise<Outcome> {
  const world = await openWorld();
  try {
    for (const [index, step] of steps.entries()) {
      await world.step(step, index);
      if (world.violation() !== null) return { violation: world.violation(), log: world.log() };
    }
    await world.finish();
    return { violation: world.violation(), log: world.log() };
  } finally {
    world.close();
  }
}

// Delta debugging: drops chunks of steps, then single steps, again and again while the same rule still breaks. Worlds are independent,
// so the candidates of one size are tried `parallel` at a time, the first that still breaks the rule (the lowest position) is kept.
// `budget` bounds the runs.
export async function shrink(steps: readonly Step[], invariant: string, budget = 200, run: (steps: readonly Step[]) => Promise<Outcome> = runSequence, parallel = 4): Promise<Step[]> {
  let best = [...steps];
  let runs = 0;
  const without = (at: number, size: number) => [...best.slice(0, at), ...best.slice(at + size)];
  const breaks = async (candidate: Step[]) => candidate.length > 0 && runs++ < budget && (await run(candidate)).violation?.invariant === invariant;
  for (let changed = true; changed && runs < budget; ) {
    changed = false;
    for (let size = Math.ceil(best.length / 2); size >= 1; size = size === 1 ? 0 : Math.ceil(size / 2)) {
      for (let at = 0; at < best.length && runs < budget; ) {
        const positions = Array.from({ length: parallel }, (_, i) => at + i * size).filter((position) => position < best.length);
        const broken = await Promise.all(positions.map((position) => breaks(without(position, size))));
        const hit = broken.indexOf(true);
        if (hit === -1) at += size * positions.length;
        else { at = positions[hit] as number; best = without(at, size); changed = true; }
      }
    }
  }
  return best;
}

export type Found = { seed: number; invariant: string; message: string; steps: Step[]; shrunk: Step[]; log: string[] };

// The seeds from `from` for `count` sequences: the first that breaks a rule (the rule `only`, when given), shrunk, or null.
export async function search(from: number, count: number, length = 28, only?: string, budget = 200): Promise<Found | null> {
  for (let seed = from; seed < from + count; seed++) {
    const steps = generate(seed, length);
    const { violation, log } = await runSequence(steps);
    if (violation !== null && (only === undefined || violation.invariant === only)) return { seed, invariant: violation.invariant, message: violation.message, steps, shrunk: await shrink(steps.slice(0, violation.step >= 10_000 ? steps.length : violation.step + 1), violation.invariant, budget), log };
  }
  return null;
}

// What a failing search prints: the seed, the rule broken and why, the shortest sequence, that sequence as a test, and the kitchen's log.
export const report = (found: Found, extra = "") =>
  `seed ${found.seed}: ${found.invariant} — ${found.message}\n${extra}\nthe shortest sequence that breaks it (${found.shrunk.length} of ${found.steps.length} steps):\n${found.shrunk.map((step) => `  ${JSON.stringify(step)}`).join("\n")}\n\nas a test:\n${asTest(found)}\n\nthe kitchen's log of the full sequence, its last lines:\n${found.log.slice(-40).join("\n")}`;

export const asTest = (found: Pick<Found, "seed" | "invariant" | "shrunk">) =>
  `test("seed ${found.seed}: ${found.invariant}", async () => {\n  const { violation } = await runSequence(${JSON.stringify(found.shrunk, null, 2).replaceAll("\n", "\n  ")});\n  assert.equal(violation, null);\n});`;
