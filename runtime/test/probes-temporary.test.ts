import { test } from "node:test";
import type { Sondes } from "../src/bac-a-sable/detection.ts";
import { probeEscapeAsync } from "../src/bac-a-sable/echappement.ts";

// The mistake of #5273: a simulated Mac whose probes leave `temporaire` out fell back on the host's tmpdir(), a drive path on
// Windows. It no longer compiles: `npm --prefix runtime run typecheck` is red on the line below if the directive goes unused.
test("a probe set without `temporaire`, and probeEscapeAsync without its temporary folder, do not compile", () => {
  // @ts-expect-error — give the probes a POSIX `temporaire: () => "/tmp"` (a simulated Mac) or the machine's `tmpdir`.
  const sondes: Sondes = { plateforme: "darwin", existe: () => true, versionDeClaude: () => null };
  // @ts-expect-error — pass the temporary folder as the third argument.
  const sortie = () => probeEscapeAsync(() => { throw new Error("never run"); }, async () => {});
  void sondes; void sortie;
});
