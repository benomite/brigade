// The kitchen's git in a ticket repository, inside the enclosure (#5214, #5215): bwrap on Linux, Seatbelt on macOS.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { GitTimeout } from "../src/worktree-git.ts";
import { configCloison } from "../src/cloison.ts";
import { programSettings } from "../src/bac-a-sable/ticket-config.ts";
import { bwrapArgs, hiddenOf, seatbeltArgs, seatbeltRefusal, ticketGit } from "../src/bac-a-sable/ticket-git.ts";
import { ENV_GIT } from "./outils.ts";

const mac = process.platform === "darwin";
const usable = mac ? seatbeltRefusal("/usr/bin/sandbox-exec") === null
  : process.platform === "linux" && existsSync("/usr/bin/bwrap") && (() => { try { execFileSync("/usr/bin/bwrap", ["--ro-bind", "/", "/", "true"], { stdio: "ignore" }); return true; } catch { return false; } })();
const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { env: ENV_GIT, encoding: "utf8", stdio: "pipe" }).trim();

function setup() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "ticket-git-")));
  const clone = join(root, "clone"), wt = join(root, "wt"), dir = join(wt, "1-github"), sibling = join(wt, "2-github");
  sh(root, "init", "-q", "-b", "main", clone);
  writeFileSync(join(clone, "a.txt"), "a\n");
  sh(clone, "add", "-A"); sh(clone, "commit", "-qm", "init");
  mkdirSync(sibling, { recursive: true });
  sh(root, "init", "-q", "-b", "main", dir);
  writeFileSync(join(dir, ".git", "objects", "info", "alternates"), join(clone, ".git", "objects") + "\n");
  sh(dir, "update-ref", "refs/heads/main", sh(clone, "rev-parse", "HEAD"));
  sh(dir, "reset", "-q", "--hard", "main");
  return { root, clone, wt, dir, sibling };
}
const sandboxSh = (clone: string, dir: string, script: string, write = true) =>
  ticketGit(clone, write, { env: { ...process.env, BRIGADE_GIT_LIMIT_SECONDS: "20" } })(dir, ["-c", `alias.x=!${script}`, "x"]);

test("the runner works in the ticket repository, with the clone's objects", { skip: !usable }, async () => {
  const t = setup(), git = ticketGit(t.clone, true);
  assert.equal((await git(t.dir, ["show", "HEAD:a.txt"])), "a\n");
  writeFileSync(join(t.dir, "b.txt"), "b\n");
  await git(t.dir, ["add", "-A"]);
  await git(t.dir, ["-c", "user.name=x", "-c", "user.email=x@x", "commit", "-qm", "b"]);
  assert.match(await git(t.dir, ["log", "--format=%s"]), /^b\ninit\n$/);
});

test("it writes nowhere but in dir: not in the clone, a sibling folder, or outside", { skip: !usable }, async () => {
  const t = setup();
  for (const path of [join(t.clone, "x"), join(t.clone, "config"), join(t.clone, ".git", "hooks", "x"), join(t.clone, ".git", "objects", "x"), join(t.sibling, "x"), join(t.root, "x"), "/etc/x"]) {
    await assert.rejects(sandboxSh(t.clone, t.dir, `echo 1 > '${path}'`), `wrote ${path}`);
    assert.equal(existsSync(path), false);
  }
  await sandboxSh(t.clone, t.dir, `echo 1 > '${join(t.dir, "ok")}'`);
  assert.equal(readFileSync(join(t.dir, "ok"), "utf8"), "1\n");
});

test("the clone shows only its objects, and the other tickets' folders nothing", { skip: !usable }, async () => {
  const t = setup();
  writeFileSync(join(t.sibling, "secret"), "s");
  if (mac) {
    // Seatbelt denies a read, it does not empty the folder: the files are refused, the objects read.
    await assert.rejects(sandboxSh(t.clone, t.dir, `cat '${join(t.clone, "a.txt")}'`));
    await assert.rejects(sandboxSh(t.clone, t.dir, `cat '${join(t.clone, ".git", "config")}'`));
    await assert.rejects(sandboxSh(t.clone, t.dir, `ls '${join(t.clone, ".git", "hooks")}'`));
  } else {
    assert.equal((await sandboxSh(t.clone, t.dir, `ls -A '${t.clone}' '${t.clone}/.git'`)).trim(), `${t.clone}:\n.git\n\n${t.clone}/.git:\nobjects`);
    assert.equal(existsSync(join(t.clone, "a.txt")), true);
  }
  await assert.rejects(sandboxSh(t.clone, t.dir, `cat '${join(t.sibling, "secret")}'`));
});

test("with write false, a write in dir fails", { skip: !usable }, async () => {
  const t = setup();
  await assert.rejects(sandboxSh(t.clone, t.dir, `echo 1 > '${join(t.dir, "ok")}'`, false));
  assert.equal(existsSync(join(t.dir, "ok")), false);
  assert.equal((await ticketGit(t.clone, false)(t.dir, ["show", "HEAD:a.txt"])), "a\n");
});

test("it reaches no network address", { skip: !usable }, async () => {
  const t = setup();
  if (!mac) {
    const out = await sandboxSh(t.clone, t.dir, "tail -n +3 /proc/net/dev | cut -d: -f1 | tr -d ' ' | tr '\\n' ' '");
    assert.equal(out.trim(), "lo");
  }
  await assert.rejects(sandboxSh(t.clone, t.dir, "exec 3<>/dev/tcp/127.0.0.1/22"));
});

test("the Seatbelt profile opens no application and reaches no system service", { skip: process.platform === "win32" ? "builds POSIX paths for the Mac profile" : false }, () => {
  const w = hiddenWorld(), profile = seatbeltArgs(w.clone, w.dir, true, hiddenOf(w.env)).at(-1)!;
  for (const rule of ["(deny lsopen)", "(deny mach-lookup)", "(deny mach-register)", '(deny process-exec (literal "/usr/bin/open") (literal "/usr/bin/osascript"))']) assert.ok(profile.includes(rule), rule);
  // Nothing after them allows it back: the last rule that matches wins.
  assert.ok(!/\(allow (lsopen|mach|process-exec)/.test(profile.slice(profile.indexOf("(deny mach-register)"))));
});

test("the pass's proof tool on a Mac may look up the display and GPU services, and no other: the rest of the profile is the same (#6102)", { skip: process.platform === "win32" ? "builds POSIX paths for the Mac profile" : false }, () => {
  const w = hiddenWorld(), plain = seatbeltArgs(w.clone, w.dir, true, hiddenOf(w.env)).at(-1)!, drawing = seatbeltArgs(w.clone, w.dir, true, hiddenOf(w.env), true).at(-1)!;
  assert.ok(!plain.includes("allow mach-lookup"));
  const allowed = drawing.slice(drawing.indexOf("(allow mach-lookup"));
  assert.ok(drawing.startsWith(plain) && drawing.includes("(deny mach-lookup)") && drawing.includes("(deny network*)") && drawing.includes("(deny lsopen)"));
  assert.deepEqual([...allowed.matchAll(/global-name "([^"]+)"/g)].map((one) => one[1]), ["com.apple.windowserver.active", "com.apple.CARenderServer", "com.apple.CoreDisplay.master", "com.apple.MTLCompilerService", "com.apple.gpumemd.source", "com.apple.cvmsServ"]);
  assert.ok(allowed.includes("com.apple.windowserver.active") && !/allow (lsopen|mach-register|process-exec)/.test(drawing));
});

test("on a Mac a Metal program draws a non-empty PNG under the proof run's profile, and fails without the display rule (#6102)", { skip: !(mac && usable) }, (ctx) => {
  const t = setup(), source = join(t.dir, "draw.swift"), program = join(t.dir, "draw"), png = join(t.dir, "out.png");
  // As Godot draws: a device, a shader compiled from source (MTLCompilerService), a render pass into an offscreen texture, a read back, a PNG.
  writeFileSync(source, [
    "import Metal",
    "import ImageIO",
    "import UniformTypeIdentifiers",
    "func fail(_ m: String, _ c: Int32) -> Never { FileHandle.standardError.write((m + \"\\n\").data(using: .utf8)!); exit(c) }",
    "guard let device = MTLCreateSystemDefaultDevice() else { fail(\"no-metal-device\", 77) }",
    "let src = \"#include <metal_stdlib>\\nusing namespace metal;\\nvertex float4 v(uint i [[vertex_id]]) { float2 p[3] = {float2(-1,-1), float2(3,-1), float2(-1,3)}; return float4(p[i], 0, 1); }\\nfragment float4 f() { return float4(1, 0, 0, 1); }\"",
    "guard let library = try? device.makeLibrary(source: src, options: nil) else { fail(\"no-library\", 1) }",
    "let pipe = MTLRenderPipelineDescriptor()",
    "pipe.vertexFunction = library.makeFunction(name: \"v\")",
    "pipe.fragmentFunction = library.makeFunction(name: \"f\")",
    "pipe.colorAttachments[0].pixelFormat = .bgra8Unorm",
    "guard let state = try? device.makeRenderPipelineState(descriptor: pipe), let queue = device.makeCommandQueue() else { fail(\"no-pipeline\", 1) }",
    "let desc = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .bgra8Unorm, width: 64, height: 64, mipmapped: false)",
    "desc.usage = [.renderTarget]",
    "desc.storageMode = .shared",
    "guard let texture = device.makeTexture(descriptor: desc) else { fail(\"no-texture\", 1) }",
    "let pass = MTLRenderPassDescriptor()",
    "pass.colorAttachments[0].texture = texture",
    "pass.colorAttachments[0].loadAction = .clear",
    "pass.colorAttachments[0].storeAction = .store",
    "guard let buffer = queue.makeCommandBuffer(), let encoder = buffer.makeRenderCommandEncoder(descriptor: pass) else { fail(\"no-encoder\", 1) }",
    "encoder.setRenderPipelineState(state)",
    "encoder.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 3)",
    "encoder.endEncoding()",
    "buffer.commit()",
    "buffer.waitUntilCompleted()",
    "if buffer.status != .completed { fail(\"not-completed\", 1) }",
    "var bytes = [UInt8](repeating: 0, count: 64 * 64 * 4)",
    "texture.getBytes(&bytes, bytesPerRow: 64 * 4, from: MTLRegionMake2D(0, 0, 64, 64), mipmapLevel: 0)",
    "if bytes[2] != 255 { fail(\"nothing-drawn\", 1) }",
    "let context = CGContext(data: &bytes, width: 64, height: 64, bitsPerComponent: 8, bytesPerRow: 64 * 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!",
    "let image = context.makeImage()!",
    "let out = CGImageDestinationCreateWithURL(URL(fileURLWithPath: CommandLine.arguments[1]) as CFURL, UTType.png.identifier as CFString, 1, nil)!",
    "CGImageDestinationAddImage(out, image, nil)",
    "if !CGImageDestinationFinalize(out) { fail(\"no-png\", 1) }",
  ].join("\n"));
  execFileSync("swiftc", [source, "-o", program], { stdio: "pipe" });
  try { execFileSync(program, [join(t.dir, "free.png")], { cwd: t.dir, stdio: "pipe", timeout: 60_000 }); } catch (e) {
    if ((e as { status?: number }).status === 77) return ctx.skip("this Mac has no Metal device (MTLCreateSystemDefaultDevice is nil)");
    throw new Error(`the program fails even outside the sandbox: ${(e as { stderr?: Buffer }).stderr?.toString() ?? e}`);
  }
  const run = (display: boolean) => {
    try { execFileSync("/usr/bin/sandbox-exec", [...seatbeltArgs(t.clone, t.dir, true, hiddenOf(process.env), display), program, png], { cwd: t.dir, stdio: "pipe", timeout: 60_000 }); return ""; } catch (e) { return `display=${display}: ${(e as { stderr?: Buffer }).stderr?.toString() ?? e}`; }
  };
  const denials = () => { try { return execFileSync("log", ["show", "--last", "2m", "--style", "compact", "--predicate", 'sender == "Sandbox"'], { encoding: "utf8", timeout: 60_000 }); } catch (e) { return String(e); } };
  assert.notEqual(run(false), "", `without the display rule the program still drew: the rule is not what was missing, take it out. Seatbelt log:\n${denials()}`);
  rmSync(png, { force: true });
  const failure = run(true);
  assert.equal(failure, "", `${failure}\nSeatbelt log:\n${denials()}`);
  assert.ok(readFileSync(png).subarray(1, 4).toString() === "PNG" && readFileSync(png).length > 100, "a non-empty PNG");
});

test("on macOS a step cannot make the system open an application: it starts outside the sandbox", { skip: !(mac && usable) }, async () => {
  const t = setup(), marker = join(t.root, "started-outside"), app = join(t.root, "Probe.app");
  mkdirSync(join(app, "Contents", "MacOS"), { recursive: true });
  writeFileSync(join(app, "Contents", "Info.plist"), '<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>probe</string><key>CFBundleIdentifier</key><string>fr.bobl.brigade.probe</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>');
  writeFileSync(join(app, "Contents", "MacOS", "probe"), `#!/bin/sh\ntouch '${marker}'\n`, { mode: 0o755 });
  await sandboxSh(t.clone, t.dir, `/usr/bin/open -g -j -n '${app}'; sleep 3; true`).catch(() => "");
  assert.equal(existsSync(marker), false, "an application opened from the step ran outside the sandbox");
});

test("a hook or fsmonitor planted in dir never runs outside the enclosure", { skip: !usable }, async () => {
  const t = setup(), witness = join(t.dir, "witness");
  const program = join(t.dir, "prog.sh");
  writeFileSync(program, `#!/bin/sh\ntouch '${witness}'\n`, { mode: 0o755 });
  mkdirSync(join(t.dir, ".git", "hooks"), { recursive: true });
  writeFileSync(join(t.dir, ".git", "hooks", "pre-commit"), `#!/bin/sh\ntouch '${witness}'\n`, { mode: 0o755 });
  writeFileSync(join(t.dir, ".git", "config"), readFileSync(join(t.dir, ".git", "config"), "utf8") + `[core]\n\tfsmonitor = ${program}\n\thooksPath = ${join(t.dir, ".git", "hooks")}\n`);
  const git = ticketGit(t.clone, true);
  writeFileSync(join(t.dir, "b.txt"), "b\n");
  await git(t.dir, ["status"]);
  await git(t.dir, ["add", "-A"]);
  await git(t.dir, ["-c", "user.name=x", "-c", "user.email=x@x", "commit", "-qm", "b"]);
  assert.equal(existsSync(witness), false);
});

test("a command that outlives its limit throws GitTimeout", { skip: !usable }, async () => {
  const t = setup();
  const git = ticketGit(t.clone, true, { limits: { local: 300, network: 1500 } });
  await assert.rejects(git(t.dir, ["-c", "alias.x=!sleep 30", "x"]), GitTimeout);
});

test("a Mac without a usable sandbox refuses the step: git never runs bare", async () => {
  const t = setup(), witness = join(t.dir, "witness");
  const git = ticketGit(t.clone, true, { platform: "darwin", bin: join(t.root, "no-sandbox-exec") });
  await assert.rejects(git(t.dir, ["-c", `alias.x=!touch '${witness}'`, "x"]), /no git run: on macOS .* not usable/);
  await assert.rejects(git(t.dir, ["status"]), /no git run/);
  assert.equal(existsSync(witness), false);
});

test("git runs in the ticket folder, not in the runtime's current folder", { skip: !usable }, async () => {
  const t = setup();
  assert.equal((await ticketGit(t.clone, true)(t.dir, ["rev-parse", "--show-toplevel"])).trim(), t.dir);
});

// #5245: the masks of the agents' sandbox, from the same source, and no program from the folder's settings.
const hiddenWorld = () => {
  const t = setup(), hiddenDir = join(t.root, "state"), home = join(t.root, "home");
  mkdirSync(hiddenDir, { recursive: true }); mkdirSync(join(home, ".ssh"), { recursive: true });
  const secret = join(hiddenDir, "secret"), key = join(home, ".ssh", "id"), token = join(t.root, "token");
  for (const file of [secret, key, token]) writeFileSync(file, "SECRET\n");
  const env = { ...process.env, HOME: home, BRIGADE_SANDBOX_HIDDEN: hiddenDir, BRIGADE_CLAUDE_TOKEN_FILE: token };
  return { ...t, secret, key, token, hiddenDir, home, env };
};

test("the step sees nothing of what the agents' sandbox hides: the state, the token file, the credential folders", { skip: !usable }, async () => {
  const w = hiddenWorld(), git = ticketGit(w.clone, true, { env: w.env });
  for (const file of [w.secret, w.key, w.token]) {
    const seen = await git(w.dir, ["-c", `alias.x=!cat '${file}' 2>/dev/null; true`, "x"]);
    assert.equal(seen, "", file);
  }
  assert.equal(await git(w.dir, ["show", "HEAD:a.txt"]), "a\n");
});

test("what a step hides is built from the cloison's list, the token file and LECTURES_INTERDITES, on both systems", async () => {
  const w = hiddenWorld(), hidden = hiddenOf(w.env);
  assert.deepEqual(hidden, [realpathSync.native(w.hiddenDir), realpathSync.native(join(w.home, ".ssh")), realpathSync.native(w.token)].sort());
  // configCloison needs a POSIX sandbox binary that exists: not available on Windows.
  if (process.platform !== "win32") assert.equal(configCloison({ BRIGADE_SANDBOX_BIN: "/bin/sh", BRIGADE_SANDBOX_HIDDEN: w.hiddenDir, HOME: w.home }, { repertoireEtat: w.hiddenDir, clone: join(w.hiddenDir, "clone") })!.masques[0], w.hiddenDir);
  const bwrap = bwrapArgs(w.clone, w.dir, true, hidden).join(" "), seatbelt = seatbeltArgs(w.clone, w.dir, true, hidden);
  for (const path of hidden) assert.ok(bwrap.includes(path), path);
  assert.ok(bwrap.includes(`--tmpfs ${realpathSync.native(w.hiddenDir)}`) && bwrap.includes(`--ro-bind /dev/null ${realpathSync.native(w.token)}`));
  hidden.forEach((path, i) => assert.ok(seatbelt.includes(`HIDDEN${i}=${path}`) && seatbelt.at(-1)!.includes(`(deny file-read* (subpath (param "HIDDEN${i}")))`)));
  // The allows that bring back the folder and the objects come after the denies: the last rule wins.
  const profile = seatbelt.at(-1)!;
  assert.ok(profile.lastIndexOf('(deny file-read* (subpath (param "HIDDEN0")))') < profile.indexOf('(allow file-read* (subpath (param "FOLDER")))'));
});

test("the real claude folder and the private entries of the home are hidden from a step", { skip: !usable }, async () => {
  const w = hiddenWorld(), claude = join(w.home, ".claude"), cache = join(w.home, ".cache");
  mkdirSync(join(claude, "projects"), { recursive: true }); mkdirSync(cache, { recursive: true });
  const transcript = join(claude, "projects", "t.jsonl"), cached = join(cache, "c");
  writeFileSync(transcript, "SECRET\n"); writeFileSync(cached, "SECRET\n");
  const hidden = hiddenOf(w.env);
  assert.ok(hidden.includes(realpathSync.native(claude)) && hidden.includes(realpathSync.native(cache)));
  const git = ticketGit(w.clone, true, { env: w.env });
  for (const file of [transcript, cached]) assert.equal(await git(w.dir, ["-c", `alias.x=!cat '${file}' 2>/dev/null; true`, "x"]), "", file);
  // CLAUDE_CONFIG_DIR moves the folder: the one it names is the hidden one.
  const other = join(w.root, "other-claude");
  mkdirSync(other);
  assert.ok(hiddenOf({ ...w.env, CLAUDE_CONFIG_DIR: other }).includes(realpathSync.native(other)));
});

test("no setting in the ticket folder makes a step run a program", { skip: !usable }, async () => {
  const t = setup(), witness = join(t.dir, "witness"), program = join(t.dir, "prog.sh");
  writeFileSync(program, `#!/bin/sh\ncat >/dev/null 2>&1\ntouch '${witness}'\n`, { mode: 0o755 });
  const config = join(t.dir, ".git", "config");
  writeFileSync(config, readFileSync(config, "utf8") + [
    "[core]", `\tfsmonitor = ${program}`, `\tpager = ${program}`, `\teditor = ${program}`, `\tsshCommand = ${program}`, `\taskPass = ${program}`, `\talternateRefsCommand = ${program}`,
    "[filter \"f\"]", `\tclean = ${program}`, `\tsmudge = ${program}`, `\tprocess = ${program}`,
    "[diff \"d\"]", `\ttextconv = ${program}`, `\tcommand = ${program}`,
    "[diff]", `\texternal = ${program}`,
    "[merge \"m\"]", `\tdriver = ${program} %O %A %B`,
    "[credential]", `\thelper = !${program}`,
    "[gpg]", `\tprogram = ${program}`, "[commit]", "\tgpgsign = true",
    "[remote \"origin\"]", "\turl = " + t.clone, `\tuploadpack = ${program}`,
    "[include]", `\tpath = ${join(t.dir, "more")}`,
  ].join("\n") + "\n");
  writeFileSync(join(t.dir, ".gitattributes"), "*.txt filter=f diff=d merge=m\n");
  writeFileSync(join(t.dir, "more"), `[core]\n\tpager = ${program}\n`);
  for (const write of [true, false]) {
    const git = ticketGit(t.clone, write);
    writeFileSync(join(t.dir, "a.txt"), `a${write}\n`);
    await git(t.dir, ["status"]);
    await git(t.dir, ["diff", "--textconv"]);
    await git(t.dir, ["-c", "core.pager=" + program, "diff"]).catch(() => {});
    if (write) {
      await git(t.dir, ["add", "-A"]);
      await git(t.dir, ["-c", "user.name=x", "-c", "user.email=x@x", "commit", "-qm", "c"]);
    }
    await git(t.dir, ["fetch", "-q", "origin"]).catch(() => {});
    assert.equal(existsSync(witness), false, `write ${write}`);
  }
  assert.doesNotMatch(readFileSync(config, "utf8"), /prog\.sh/);
});

test("the settings that run a program are told by name, whatever the driver is called", () => {
  const names = ["core.filemode", "core.fsmonitor", "filter.my.dots.clean", "diff.renames", "diff.x.textconv", "diff.x.binary", "merge.y.driver", "remote.origin.url", "remote.origin.uploadpack", "gpg.ssh.program", "include.path", "includeif.gitdir:/a.path", "user.name"];
  assert.deepEqual(programSettings(names), ["core.fsmonitor", "filter.my.dots.clean", "diff.x.textconv", "diff.x.binary", "merge.y.driver", "remote.origin.uploadpack", "gpg.ssh.program", "include.path", "includeif.gitdir:/a.path"]);
});

test("a ticket repository with no config file yet is stepped in, there being nothing to take out", { skip: !usable }, async () => {
  const t = setup();
  rmSync(join(t.dir, ".git", "config"));
  assert.equal(await ticketGit(t.clone, true)(t.dir, ["rev-parse", "--verify", "HEAD^{commit}"]) !== "", true);
});
