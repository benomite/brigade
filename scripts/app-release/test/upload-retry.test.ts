import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const workflow = readFileSync(fileURLToPath(new URL("../../../.github/workflows/publier-app.yml", import.meta.url)), "utf8");

// The steps of a job, each from its `- ` line up to the next step.
function stepsOf(job: string): string[] {
  const start = workflow.indexOf(`\n  ${job}:\n`);
  assert.notEqual(start, -1, `publier-app.yml has no job “${job}”`);
  const end = workflow.slice(start + 1).search(/\n  [a-z-]+:\n/);
  const body = workflow.slice(start, end === -1 ? undefined : start + 1 + end);
  return body.split(/\n(?=      - )/).slice(1);
}

for (const [job, artifact] of [["mac", "app-mac"], ["windows", "app-windows"], ["android", "app-android"]]) {
  test(`publier-app's ${job} job sends ${artifact} again when GitHub's artifact service times out, so a built app is not lost (#6290)`, () => {
    const uploads = stepsOf(job).filter((step) => step.includes("uses: actions/upload-artifact@") && step.includes(`name: ${artifact}\n`));
    assert.equal(uploads.length, 2, `the ${job} job must upload ${artifact} twice: a first try, and a second one when it fails`);
    const [first, second] = uploads;
    const id = /\n\s+id: ([\w-]+)\n/.exec(first)?.[1];
    assert.ok(id, "the first upload needs an id, so the second one can read its outcome");
    assert.match(first, /\n\s+continue-on-error: true\n/, "a failed first upload must not fail the job: the second one decides");
    assert.ok(second.includes(`if: steps.${id}.outcome == 'failure'`), "the second upload runs only when the first one failed");
    assert.doesNotMatch(second, /continue-on-error/, "the second failure must fail the job, or the release would go out without this build");
    for (const upload of uploads) assert.match(upload, /\n\s+overwrite: true(\n|$)/, "a half-created artifact of the first try must not make the second one fail");
    assert.equal(first.replace(/\n\s+(id|continue-on-error): .*/g, "").trim(), second.replace(/\n\s+if: .*/, "").trim(), "both uploads send the same files");
    assert.ok(stepsOf(job).some((step) => step.includes(`if: steps.${id}.outcome == 'failure'`) && /run: sleep \d+/.test(step)), "wait before sending again");
  });

  test(`publier-app's ${job} job gives up an upload of ${artifact} that hangs, so the second one runs before the runner is lost (#6382)`, () => {
    const uploads = stepsOf(job).filter((step) => step.includes("uses: actions/upload-artifact@") && step.includes(`name: ${artifact}\n`));
    assert.equal(uploads.length, 2);
    for (const upload of uploads) {
      const minutes = Number(/\n\s+timeout-minutes: (\d+)\n/.exec(upload)?.[1]);
      assert.ok(minutes > 0 && minutes <= 15, `give each upload of ${artifact} a step \`timeout-minutes:\` of 15 at most: an upload that hung 44 minutes lost the runner before the second try (#6382)`);
    }
  });
}
