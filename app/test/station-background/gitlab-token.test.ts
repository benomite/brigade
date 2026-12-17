// After a GitLab sign-in the station's host is really stopped and started again with GITLAB_TOKEN in its environment (#5790),
// the token reaching it through a private file, never the launchd plist: a real host, a station that writes its environment.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { jusqua, repertoireTemporaire } from "../../../runtime/test/outils.ts";
import { PRINCIPAL } from "../../src/workstation/role.ts";
import { holdingOfTheStation } from "../../src/workstation/station.ts";
import { HOST, launchTheBackground } from "../../src/station-background/background.ts";
import { TOKEN_FILE, keepTheTokenForTheHost, restartTheHostWithTheToken } from "../../src/station-background/gitlab-token.ts";
import { CACHE_OF_COMPILATION } from "../helpers/cache-of-compilation.ts";

const UNDER_POSIX: string | false = process.platform === "win32" ? "on Windows a SIGTERM kills the host before it stops its station" : false;
const STATION = `import { writeFileSync } from "node:fs";
import { join } from "node:path";
writeFileSync(join(process.env.BRIGADE_STATION_DIR, "seen-token"), process.env.GITLAB_TOKEN ?? "none");
const veille = setInterval(() => {}, 60_000);
process.on("SIGTERM", () => { clearInterval(veille); process.exit(0); });
`;

function oneComputer(t: TestContext) {
  const machine = repertoireTemporaire(t);
  const runtime = join(machine, "runtime");
  mkdirSync(join(runtime, "src", "kitchen"), { recursive: true });
  writeFileSync(join(runtime, "package.json"), `${JSON.stringify({ name: "brigade-runtime", version: "1.0.0" })}\n`);
  writeFileSync(join(runtime, PRINCIPAL), STATION);
  const root = join(machine, "station");
  t.after(() => {
    const host = holdingOfTheStation(root);
    if (host !== undefined) process.kill(host, "SIGTERM");
  });
  const env = { ...process.env, ...CACHE_OF_COMPILATION };
  delete env.GITLAB_TOKEN;
  const launch = () => launchTheBackground({ node: process.execPath, embarque: join(runtime, PRINCIPAL), racine: root, env });
  return { root, launch, seen: () => (existsSync(join(root, "seen-token")) ? readFileSync(join(root, "seen-token"), "utf8") : undefined) };
}

test("the host restarted after a GitLab sign-in has GITLAB_TOKEN in its environment", { skip: UNDER_POSIX }, async (t) => {
  const c = oneComputer(t);
  c.launch();
  await jusqua(() => c.seen() !== undefined && holdingOfTheStation(c.root) !== undefined, 20_000);
  const before = holdingOfTheStation(c.root);
  assert.equal(c.seen(), "none", "no sign-in: no token");
  const why = await restartTheHostWithTheToken({ root: c.root, token: "glpat_signed_in", restart: async () => (c.launch(), undefined) });
  assert.equal(why, undefined);
  await jusqua(() => holdingOfTheStation(c.root) !== undefined && holdingOfTheStation(c.root) !== before && c.seen() === "glpat_signed_in", 20_000);
  assert.notEqual(holdingOfTheStation(c.root), before, "the host was stopped and a new one runs");
  assert.equal(statSync(join(c.root, TOKEN_FILE)).mode & 0o077, 0, "only the user reads the token file");
});

test("a host started by launchd, whose plist names no secret, reads the token kept for it", { skip: UNDER_POSIX }, async (t) => {
  const c = oneComputer(t);
  keepTheTokenForTheHost(c.root, "glpat_for_launchd");
  // launchd starts `node host.ts <root> <entry>` with no GITLAB_TOKEN in its environment: that is what runs here.
  const host = spawn(process.execPath, [HOST, c.root, join(c.root, "..", "runtime", PRINCIPAL)], { env: { ...process.env, ...CACHE_OF_COMPILATION, GITLAB_TOKEN: "" }, stdio: "ignore", detached: true });
  host.unref();
  await jusqua(() => c.seen() === "glpat_for_launchd", 20_000);
});
