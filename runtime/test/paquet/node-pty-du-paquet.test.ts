import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { ARCHIVE_OF_MAC, ARCHIVE_OF_WINDOWS, packMac, packWindows } from "../../paquet/archives.ts";
import { posixOnly } from "../support/plateforme.ts";

const ROOT = resolve(import.meta.dirname, "../../..");
const NODE_PTY = "app/node_modules/node-pty";
const INSTALLATION = "usr/lib/brigade-station";
const PLATFORMS_WITH_PREBUILDS = ["darwin-arm64", "darwin-x64", "win32-arm64", "win32-x64"];

const without = (tool: string, version = "--version") => spawnSync(tool, [version]).error !== undefined;
const SKIP =
  (without("dpkg-deb") && "`dpkg-deb` is missing on this machine: the package is not built here") ||
  (!existsSync(join(ROOT, NODE_PTY, "package.json")) && "app/node_modules/node-pty is not installed here: nothing to package") ||
  posixOnly("the packages are unpacked with tar and unzip");
const LINUX_BUILD = !existsSync(join(ROOT, NODE_PTY, "build", "Release", "pty.node")) ? "node-pty is not built for Linux here (`npm rebuild node-pty --prefix app`, as publier-station.yml does)" : false;

describe("the station's packages carry a node-pty that works on their platform", { skip: SKIP }, () => {
  let folder = "";
  let installed = "";
  let mac = "";
  let windows = "";

  before(() => {
    folder = mkdtempSync(join(tmpdir(), "brigade-node-pty-package-"));
    const node = join(folder, "node-v99.0.0");
    writeFileSync(node, "#!/bin/sh\necho v99.0.0\n");
    chmodSync(node, 0o755);
    execFileSync(process.execPath, [join(ROOT, "runtime/paquet/construire.ts"), "--sortie", join(folder, "built"), "--version", "1.2.3", "--node", node, "--repo", "acme/brigade", "--maintainer", "Test <test@example.org>"], { stdio: "pipe" });
    installed = join(folder, "deb");
    mkdirSync(installed);
    execFileSync("dpkg-deb", ["-x", join(folder, "built", `brigade-station_1.2.3_${process.arch === "arm64" ? "arm64" : "amd64"}.deb`), installed]);
    const out = join(folder, "archives");
    mkdirSync(out);
    packMac(join(installed, INSTALLATION), out);
    mac = join(folder, "mac");
    mkdirSync(mac);
    execFileSync("tar", ["-xzf", join(out, ARCHIVE_OF_MAC), "-C", mac]);
    if (!without("zip", "-v") && !without("unzip", "-v")) {
      packWindows(join(installed, INSTALLATION), out);
      windows = join(folder, "windows");
      mkdirSync(windows);
      execFileSync("unzip", ["-q", join(out, ARCHIVE_OF_WINDOWS), "-d", windows]);
    }
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  const prebuiltIn = (tree: string) => PLATFORMS_WITH_PREBUILDS.filter((platform) => existsSync(join(tree, NODE_PTY, "prebuilds", platform, "pty.node")));

  test("the .deb carries node-pty with the prebuilds of macOS and Windows, and every spawn-helper executable", () => {
    const tree = join(installed, INSTALLATION);
    assert.deepEqual(prebuiltIn(tree), PLATFORMS_WITH_PREBUILDS);
    for (const platform of ["darwin-arm64", "darwin-x64"]) assert.equal(statSync(join(tree, NODE_PTY, "prebuilds", platform, "spawn-helper")).mode & 0o111, 0o111, platform);
  });

  test("the macOS archive carries node-pty's darwin prebuilds with an executable spawn-helper, and no Linux build", () => {
    for (const platform of ["darwin-arm64", "darwin-x64"]) {
      assert.ok(existsSync(join(mac, NODE_PTY, "prebuilds", platform, "pty.node")), platform);
      assert.equal(statSync(join(mac, NODE_PTY, "prebuilds", platform, "spawn-helper")).mode & 0o111, 0o111, platform);
    }
    assert.equal(existsSync(join(mac, NODE_PTY, "build")), false);
    assert.ok(existsSync(join(mac, NODE_PTY, "lib", "index.js")));
  });

  test("the Windows zip carries node-pty's win32 prebuilds, and no Linux build", { skip: (without("zip", "-v") || without("unzip", "-v")) && "`zip` or `unzip` is missing here" }, () => {
    for (const platform of ["win32-arm64", "win32-x64"]) assert.ok(existsSync(join(windows, NODE_PTY, "prebuilds", platform, "pty.node")), platform);
    assert.equal(existsSync(join(windows, NODE_PTY, "build")), false);
    assert.ok(existsSync(join(windows, NODE_PTY, "lib", "index.js")));
  });

  test("on Linux, the installed tree's node-pty loads and spawns a pseudo-terminal", { skip: (process.platform !== "linux" && "the Linux build runs on Linux only") || LINUX_BUILD }, () => {
    const script = `const pty = require(${JSON.stringify(join(installed, INSTALLATION, NODE_PTY))});
const terminal = pty.spawn("/bin/sh", ["-c", "echo from-the-package"], { name: "xterm", cols: 80, rows: 24, env: process.env });
let output = "";
terminal.onData((data) => { output += data; });
terminal.onExit(() => { process.stdout.write(output); });`;
    const run = spawnSync(process.execPath, ["--input-type=commonjs", "-e", script], { encoding: "utf8", timeout: 20_000 });
    assert.deepEqual([run.status, run.stderr], [0, ""]);
    assert.match(run.stdout, /from-the-package/);
  });
});
