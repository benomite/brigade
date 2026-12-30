import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { SCRIPTS_OF_THE_HOOKS } from "../../../app/src/second/hooks-of-second.ts";
import { ROLE_OF_SECOND } from "../../../app/src/second/launch.ts";
import { ARCHIVE_OF_MAC, ARCHIVE_OF_WINDOWS, packMac, packWindows } from "../../paquet/archives.ts";
import { posixOnly } from "../support/plateforme.ts";

const ROOT = resolve(import.meta.dirname, "../../..");
const COMMAND = join(ROOT, "runtime/commands/second.ts");
const INSTALLATION = "usr/lib/brigade-station";

const without = (tool: string, version = "--version") => spawnSync(tool, [version]).error !== undefined;
const SKIP = (without("dpkg-deb") && "`dpkg-deb` is missing on this machine: the package is not built here") || posixOnly("the doubles of `gh` and `claude` are #!/bin/sh scripts");

function closureOf(entry: string): string[] {
  const seen = new Set<string>();
  const follow = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, target = ""] of readFileSync(file, "utf8").matchAll(/(?:from|import\()\s*["'](\.{1,2}\/[^"']+)["']/g)) follow(resolve(dirname(file), target));
  };
  follow(entry);
  return [...seen];
}

const filesOf = (listing: string[]) => new Set(listing.map((line) => line.replace(/^\.\//, "")));
const tarListing = (archive: string) => execFileSync("tar", ["-tzf", archive], { encoding: "utf8" }).split("\n").filter(Boolean);
const zipListing = (archive: string) => execFileSync("unzip", ["-Z1", archive], { encoding: "utf8" }).split("\n").filter(Boolean);
const debListing = (deb: string) => execFileSync("dpkg-deb", ["--contents", deb], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\n").filter(Boolean).map((line) => line.split(/\s+/).at(-1) ?? "");

describe("the station's packages carry what the command that runs a project's second needs", { skip: SKIP }, () => {
  let folder = "";
  let deb = "";
  let installed = "";
  let needed: string[] = [];
  let listedInMac = new Set<string>();

  before(() => {
    folder = mkdtempSync(join(tmpdir(), "brigade-second-package-"));
    const node = join(folder, "node-v99.0.0");
    writeFileSync(node, "#!/bin/sh\necho v99.0.0\n");
    chmodSync(node, 0o755);
    execFileSync(process.execPath, [join(ROOT, "runtime/paquet/construire.ts"), "--sortie", join(folder, "built"), "--version", "1.2.3", "--node", node, "--repo", "acme/brigade", "--maintainer", "Test <test@example.org>"], { stdio: "pipe" });
    deb = join(folder, "built", "brigade-station_1.2.3_" + (process.arch === "arm64" ? "arm64" : "amd64") + ".deb");
    installed = join(folder, "deb");
    mkdirSync(installed);
    execFileSync("dpkg-deb", ["-x", deb, installed]);
    needed = [...new Set([COMMAND, ...SCRIPTS_OF_THE_HOOKS].flatMap(closureOf)), ROLE_OF_SECOND].map((file) => relative(ROOT, file));
    const out = join(folder, "archives");
    mkdirSync(out);
    packMac(join(installed, INSTALLATION), out);
    listedInMac = filesOf(tarListing(join(out, ARCHIVE_OF_MAC)));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  test("the .deb lists every module the command loads, and the second's role", () => {
    const listed = filesOf(debListing(deb));
    const missing = needed.filter((file) => !listed.has(`${INSTALLATION}/${file}`));
    assert.deepEqual(missing, []);
    assert.ok(needed.includes("app/src/second/role.md") && needed.includes("app/src/second/hook-of-the-file.ts") && needed.includes("app/src/engine/codex.ts") && needed.includes("app/src/second/file.ts") && needed.includes("app/src/gestures/gestures.ts"));
  });

  test("the macOS archive lists them under the same roots", () => {
    assert.deepEqual(needed.filter((file) => !listedInMac.has(file)), []);
  });

  test("the Windows zip lists them under the same roots", { skip: without("zip", "-v") && "`zip` is missing on this machine: the Windows zip is not built here" }, () => {
    const out = join(folder, "archives-zip");
    mkdirSync(out);
    packWindows(join(installed, INSTALLATION), out);
    const listed = filesOf(zipListing(join(out, ARCHIVE_OF_WINDOWS)));
    assert.deepEqual(needed.filter((file) => !listed.has(file)), []);
  });

  test("the command runs from the installed tree: its role and its hooks are files of that tree", () => {
    const station = join(folder, "station");
    const bin = join(folder, "bin");
    mkdirSync(join(station, "kitchen"), { recursive: true });
    mkdirSync(join(station, "mirrorlab", "depot"), { recursive: true });
    mkdirSync(bin);
    writeFileSync(join(station, "kitchen", "projects"), "mirrorlab acme/mirrorlab main\n");
    const seen = join(folder, "claude-args");
    writeFileSync(join(bin, "gh"), '#!/bin/sh\ncase "$1 $2" in "api user") echo acme-chef ;; *) echo "[]" ;; esac\n');
    writeFileSync(join(bin, "claude"), `#!/bin/sh\n[ "$1" = auth ] && { echo '{"loggedIn": true}'; exit 0; }\nfor a in "$@"; do printf '%s\\n' "$a"; done >'${seen}'\nexit 0\n`);
    for (const tool of ["gh", "claude"]) chmodSync(join(bin, tool), 0o755);
    const env = { PATH: process.env.PATH, HOME: folder, BRIGADE_STATION_DIR: station, BRIGADE_GH_BIN: join(bin, "gh"), BRIGADE_CLAUDE_BIN: join(bin, "claude") };
    const tree = join(installed, INSTALLATION);
    const run = spawnSync(process.execPath, [join(tree, "runtime/commands/second.ts"), "mirrorlab"], { env, encoding: "utf8" });
    assert.deepEqual([run.status, run.stderr], [0, ""]);
    const args = readFileSync(seen, "utf8").split("\n");
    const role = args[args.indexOf("--append-system-prompt-file") + 1] ?? "";
    assert.equal(role, join(tree, "app/src/second/role.md"));
    assert.equal(readFileSync(role, "utf8"), readFileSync(ROLE_OF_SECOND, "utf8"));
    const hooks = (JSON.parse(args[args.indexOf("--settings") + 1] ?? "{}") as { hooks: Record<string, { hooks: { command: string }[] }[]> }).hooks;
    const scripts = Object.values(hooks).flat().flatMap((hook) => hook.hooks.map((one) => /'([^']+\.ts)'/.exec(one.command)?.[1] ?? ""));
    assert.equal(scripts.length, 4);
    for (const script of scripts) assert.ok(script.startsWith(tree) && existsSync(script), script);
    const queue = spawnSync("sh", ["-c", Object.values(hooks).flat()[0]?.hooks[0]?.command ?? ""], { env, encoding: "utf8", cwd: join(station, "mirrorlab", "depot") });
    assert.match(queue.stdout, /nothing awaits the chef/i);
  });
});
