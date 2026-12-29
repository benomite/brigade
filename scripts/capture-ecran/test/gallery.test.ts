// The gallery, played for real: the command as a cook runs it, a real headless browser, real PNGs.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { promisify } from "node:util";
import { ecrans, gallery } from "../capture.ts";

const run = promisify(execFile);
const COMMAND = join(import.meta.dirname, "..", "capture.ts");
const APP = join(import.meta.dirname, "..", "..", "..", "app");
const COMPONENTS = join(APP, "src", "vue", "components");

const NO_BROWSER = (process.platform !== "linux" || process.arch !== "x64") && !process.env.BRIGADE_CAPTURE_CHROME ? "no browser here: BRIGADE_CAPTURE_CHROME=<a Chrome>" : false;
const folder = () => mkdtempSync(join(tmpdir(), "gallery-test-"));
const isPng = (file: string) => readFileSync(file).subarray(1, 4).toString("ascii") === "PNG";

describe("the gallery", () => {
  test("writes each PNG and an index.html with the name and the dit of each, as escaped text, and only relative links", { skip: NO_BROWSER }, async () => {
    const dir = folder();
    const { written, failed } = await gallery(dir, ["components", "espace-projet"]);

    assert.deepEqual(failed, []);
    assert.deepEqual(written, ["components", "espace-projet"]);
    assert.deepEqual(readdirSync(dir).sort(), ["components.png", "espace-projet.png", "index.html"]);
    assert.ok(isPng(join(dir, "components.png")) && isPng(join(dir, "espace-projet.png")));
    const index = readFileSync(join(dir, "index.html"), "utf8");
    const known = await ecrans();
    for (const name of written) {
      assert.ok(index.includes(`<h2>${name}</h2>`), `${name}: its name`);
      const dit = (known.get(name)?.dit ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      assert.ok(index.includes(`<p>${dit}</p>`), `${name}: its dit`);
      assert.ok(index.includes(`src="${name}.png"`), `${name}: its image`);
    }
    const links = [...index.matchAll(/(?:src|href)="([^"]*)"/g)].map((match) => match[1] ?? "");
    assert.ok(links.length >= 2);
    for (const link of links) assert.ok(!/^([a-z][a-z0-9+.-]*:|\/)/i.test(link), `not relative: ${link}`);
  });

  test("text is escaped: a dit with markup shows as text", { skip: NO_BROWSER }, async () => {
    const dir = folder();
    const known = await ecrans();
    const real = known.get("components");
    assert.ok(real !== undefined);
    const original = real.dit;
    real.dit = `<img src=x onerror=alert(1)> & "quoted"`;
    try {
      await gallery(dir, ["components"]);
    } finally {
      real.dit = original;
    }
    const index = readFileSync(join(dir, "index.html"), "utf8");
    assert.ok(!index.includes("<img src=x"), "the markup went through unescaped");
    assert.ok(index.includes("&lt;img src=x onerror=alert(1)&gt; &amp; &quot;quoted&quot;"));
  });

  test("a screen that fails does not stop the others: it is in `failed` with its reason, and the command exits with 1", { skip: NO_BROWSER }, async () => {
    const dir = folder();
    const { written, failed } = await gallery(dir, ["nope", "components"]);
    assert.deepEqual(written, ["components"]);
    assert.equal(failed.length, 1);
    assert.equal(failed[0]?.name, "nope");
    assert.match(failed[0]?.reason ?? "", /nope/);
    assert.ok(existsSync(join(dir, "components.png")) && existsSync(join(dir, "index.html")));

    const out = folder();
    await assert.rejects(run(process.execPath, [COMMAND, "--gallery", out, "nope", "components"]), (error: { code?: number; stderr?: string }) => error.code === 1 && /nope/.test(error.stderr ?? ""));
    assert.ok(existsSync(join(out, "components.png")), "the others are still written");
  });

  test("--gallery without a folder exits with 2", async () => {
    await assert.rejects(run(process.execPath, [COMMAND, "--gallery"]), (error: { code?: number }) => error.code === 2);
  });

  test("every folder of app/src/vue/components/ has its section on the components page", () => {
    const page = readFileSync(join(import.meta.dirname, "..", "components.html"), "utf8");
    const folders = readdirSync(COMPONENTS, { withFileTypes: true }).filter((entry) => entry.isDirectory());
    assert.ok(folders.length >= 9);
    const missing = folders.map((entry) => entry.name).filter((name) => !page.includes(`<section data-component="${name}">`));
    assert.deepEqual(missing, [], `components.html shows nothing of: ${missing.join(", ")}`);
  });

  test("every module the components page imports exists", () => {
    const page = readFileSync(join(import.meta.dirname, "..", "components.html"), "utf8");
    const imported = [...page.matchAll(/from "(\/src\/[^"]+)"/g)].map((match) => String(match[1]));
    assert.ok(imported.length > 0);
    const missing = imported.filter((path) => !existsSync(join(APP, path)));
    assert.deepEqual(missing, [], `components.html imports modules that moved: ${missing.join(", ")}`);
  });
});
