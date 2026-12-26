import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const lire = (nom: string) => readFileSync(fileURLToPath(new URL(`../../../.github/workflows/${nom}`, import.meta.url)), "utf8");

test("ticket-git-macos-surveillant runs when ticket-git-macos completes, and only on failure or cancellation", () => {
  const w = lire("ticket-git-macos-surveillant.yml");
  assert.match(w, /workflow_run:\s*\n\s*workflows: \[ticket-git-macos\]\s*\n\s*types: \[completed\]/);
  assert.match(w, /conclusion == 'failure' \|\| github\.event\.workflow_run\.conclusion == 'cancelled'/);
});

test("ticket-git-macos-surveillant reruns a job that got no runner, up to three attempts, and only the newest run of the branch", () => {
  const w = lire("ticket-git-macos-surveillant.yml");
  assert.match(w, /cancelled" and \(\(\.runner_name \/\/ ""\) == ""\)/);
  assert.match(w, /\[ "\$ATTEMPT" -lt 3 \]/);
  assert.match(w, /gh run list --workflow ticket-git-macos\.yml --branch "\$RUN_BRANCH" --limit 1 --json headSha/);
  assert.match(w, /\[ "\$dernier_sha" = "\$RUN_SHA" \]; then\n\s*if .*\n\s*if lancer gh run rerun "\$RUN_ID" --failed/);
  assert.match(w, /actions: write/);
});

test("ticket-git-macos-surveillant asks one fresh run of a push run that never got a runner in 3 attempts", () => {
  const w = lire("ticket-git-macos-surveillant.yml");
  assert.match(w, /elif \[ "\$RUN_EVENT" = "push" \]; then\n\s*if lancer gh workflow run ticket-git-macos\.yml --ref "\$RUN_BRANCH"/);
  assert.match(w, /RUN_EVENT: \$\{\{ github\.event\.workflow_run\.event \}\}/);
});

// Joue le script de l'étape avec un `gh` factice : `refus` est ce que `gh run rerun` / `gh workflow run` répondent.
function jouer(attempt: string, refus: string | null) {
  const w = lire("ticket-git-macos-surveillant.yml");
  const script = w.split("run: |\n")[1].replace(/^ {10}/gm, "");
  const dir = mkdtempSync(join(tmpdir(), "surveillant-"));
  const gh = `#!/bin/bash
case "$1" in
  api) echo '{"jobs":[{"conclusion":"cancelled","runner_name":""}]}' ;;
  run) if [ "$2" = list ]; then echo "$RUN_SHA"; else ${refus === null ? "exit 0" : `echo '${refus}' >&2; exit 1`}; fi ;;
  workflow) ${refus === null ? "exit 0" : `echo '${refus}' >&2; exit 1`} ;;
esac
`;
  writeFileSync(join(dir, "gh"), gh);
  chmodSync(join(dir, "gh"), 0o755);
  // jq factice : un job annulé sans runner, seule chose que le script lit.
  writeFileSync(join(dir, "jq"), "#!/bin/bash\necho 1\n");
  chmodSync(join(dir, "jq"), 0o755);
  const resume = join(dir, "summary");
  writeFileSync(resume, "");
  const r = spawnSync("bash", ["-c", script], {
    env: { PATH: `${dir}:${process.env.PATH}`, GH_REPO: "o/r", RUN_ID: "1", ATTEMPT: attempt, RUN_SHA: "abc", RUN_EVENT: "push", RUN_BRANCH: "main", GITHUB_STEP_SUMMARY: resume },
    encoding: "utf8",
  });
  return { status: r.status, resume: readFileSync(resume, "utf8"), stderr: r.stderr };
}

for (const attempt of ["1", "3"]) {
  test(`ticket-git-macos-surveillant ends in success and says so when the run is already running (attempt ${attempt})`, () => {
    const r = jouer(attempt, "run 1 cannot be rerun; This workflow is already running");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.resume, /Nothing to do: the run is already queued or running again/);
  });

  test(`ticket-git-macos-surveillant still fails on a refusal that is not "already running" (attempt ${attempt})`, () => {
    const r = jouer(attempt, "HTTP 403: forbidden");
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /forbidden/);
  });
}

test("ticket-git-macos-surveillant reports the rerun when gh accepts it", () => {
  const r = jouer("1", null);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.resume, /rerun of run 1 requested/);
});
