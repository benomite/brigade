import assert from "node:assert/strict";
import { test } from "node:test";
import { globSync } from "node:fs";
import { delimiter, join } from "node:path";
import { linuxOnly, posixOnly, seulementSur, windowsOnly } from "./plateforme.ts";
import { compterLesImages, enPlus, environnement, fichiersDeTest, part } from "./windows.ts";

test("a Linux-only test is skipped on win32 and darwin, with its reason", () => {
  assert.equal(linuxOnly("requires POSIX permissions", "linux"), false);
  assert.equal(linuxOnly("requires POSIX permissions", "win32"), "skipped on win32: requires POSIX permissions");
  assert.equal(linuxOnly("needs /proc", "darwin"), "skipped on darwin: needs /proc");
});

test("a Windows-only test is skipped on linux and darwin", () => {
  assert.equal(windowsOnly("reads Windows ACLs", "win32"), false);
  assert.equal(windowsOnly("reads Windows ACLs", "linux"), "skipped on linux: reads Windows ACLs");
  assert.equal(windowsOnly("reads Windows ACLs", "darwin"), "skipped on darwin: reads Windows ACLs");
});

test("a POSIX-only test plays on linux and darwin, not on win32", () => {
  assert.equal(posixOnly("x", "linux"), false);
  assert.equal(posixOnly("x", "darwin"), false);
  assert.equal(posixOnly("requires POSIX permissions", "win32"), "skipped on win32: requires POSIX permissions");
});

test("the guard follows the real platform by default", () => {
  assert.equal(seulementSur([process.platform], "x"), false);
  assert.equal(seulementSur([], "x"), `skipped on ${process.platform}: x`);
});

test("the Windows job plays every test file of the runtime, none set aside", () => {
  const tous = fichiersDeTest();
  assert.ok(tous.includes("test/support/plateforme.test.ts"));
  assert.ok(tous.includes("test/kitchen/kitchen.test.ts"));
  assert.deepEqual(tous, [...tous].sort());
  assert.equal(tous.length, globSync("test/**/*.test.ts", { cwd: join(import.meta.dirname, "../..") }).length);
});

// Un fichier joué en plusieurs parts l'est en tranches de ses tests (#5169) : windows.test.ts les compte.
test("the Windows job's parts together play every test file, each exactly once", () => {
  const tous = fichiersDeTest();
  const parts = [1, 2, 3, 4].map((i) => part(tous, `${i}/4`));
  const entiers = parts.flat().filter((m) => m.tranche === undefined).map((m) => m.fichier);
  const coupes = new Set(parts.flat().filter((m) => m.tranche !== undefined).map((m) => m.fichier));
  assert.deepEqual([...entiers, ...coupes].sort(), tous);
  assert.equal(new Set(entiers).size, entiers.length);
  assert.deepEqual(part(["a", "b", "c"], "1/1").map((m) => m.fichier), ["a", "b", "c"]);
  for (const demande of ["", "0/4", "5/4", "2", "1/0", "a/b"]) assert.throws(() => part(tous, demande), /expected <i>\/<n>/, demande);
});

test("the Windows job puts git's tools first in the PATH, under the case the variable already has", () => {
  const surWindows = environnement({ Path: "C:\\Windows", NODE_COMPILE_CACHE: "cache" }, "C:\\Git\\libexec\\git-core");
  assert.equal(surWindows.Path, `C:\\Git\\libexec\\git-core${delimiter}C:\\Windows`);
  assert.equal("PATH" in surWindows, false);
  assert.equal(environnement({ PATH: "/usr/bin", NODE_COMPILE_CACHE: "cache" }, undefined).PATH, "/usr/bin");
});

test("the Windows job names the processes a part leaves behind, counted against the start", () => {
  const avant = compterLesImages('"System","4","Services","0","144 K"\r\n"bash.exe","100","Console","1","5 000 K"\r\n"node.exe","200","Console","1","40 000 K"\r\n');
  const apres = compterLesImages('"System","4","Services","0","144 K"\r\n"bash.exe","100","Console","1","5 000 K"\r\n"BASH.EXE","300","Console","1","5 000 K"\r\n"sleep.exe","301","Console","1","1 000 K"\r\n"bash.exe","302","Console","1","5 000 K"\r\n"node.exe","200","Console","1","40 000 K"\r\nINFO: rien\r\n');
  assert.deepEqual(enPlus(avant, apres), ["bash.exe ×2", "sleep.exe ×1"]);
  assert.deepEqual(enPlus(apres, avant), []);
});
