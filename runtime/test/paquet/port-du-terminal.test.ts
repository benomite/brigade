import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { test } from "node:test";
import { DEFAULT_PORT, portOf } from "../../src/terminal/publication.ts";

const UNITS = join(import.meta.dirname, "../../paquet/systemd");
const valuesOf = (unit: string, key: string) => [...readFileSync(join(UNITS, unit), "utf8").matchAll(new RegExp(`^${key}=(.*)$`, "gm"))].map((m) => m[1]);

test("the terminal port is let in by a socket unit outside the filter, while the station unit keeps its egress filter", () => {
  assert.deepEqual(valuesOf("brigade-station-terminal.socket", "ListenStream"), [String(DEFAULT_PORT)]);
  assert.deepEqual(valuesOf("brigade-station-terminal.socket", "Service"), ["brigade-station.service"]);
  assert.deepEqual(valuesOf("brigade-station-terminal.socket", "IPAddressDeny"), []);
  assert.deepEqual(valuesOf("brigade-station-terminal.socket", "WantedBy"), ["sockets.target"]);
  assert.deepEqual(valuesOf("brigade-station.service", "IPAddressDeny"), ["any"]);
  assert.deepEqual(valuesOf("brigade-station.service", "IPAddressAllow"), ["localhost"]);
  assert.ok(valuesOf("brigade-station.service", "Wants").includes("brigade-station-terminal.socket"));
  assert.ok(valuesOf("brigade-station.service", "After").includes("brigade-station-terminal.socket"));
});

test("the station takes the socket systemd passes to it, only when it is meant for this process", () => {
  assert.deepEqual(portOf({ LISTEN_PID: "10", LISTEN_FDS: "1" }, 10), { fd: 3 });
  assert.equal(portOf({ LISTEN_PID: "11", LISTEN_FDS: "1" }, 10), DEFAULT_PORT);
  assert.equal(portOf({ LISTEN_PID: "10", LISTEN_FDS: "0" }, 10), DEFAULT_PORT);
  assert.equal(portOf({}, 10), DEFAULT_PORT);
});

const SERVER_ON_THE_PASSED_SOCKET = `
import { portOf } from "./src/terminal/publication.ts";
import { terminalServer } from "./src/terminal/server.ts";
const server = terminalServer({
  certificate: { key: "", cert: "" },
  port: portOf({ LISTEN_PID: String(process.pid), LISTEN_FDS: "1" }),
  served: () => [],
  stationAccount: async () => 1,
  accountOfToken: async () => null,
  commandOf: () => ({ command: "", args: [], env: {} }),
  openPty: () => { throw new Error("unused"); },
  say: () => {},
});
process.stdout.write("port " + (await server.listen()) + "\\n");
setInterval(() => {}, 1000);
`;

test("the terminal server listens on the descriptor passed to it and reports that socket's port", { skip: process.platform === "win32" && "systemd passes the socket as descriptor 3, which Windows cannot inherit into a child process" }, async (t) => {
  const holder = createServer();
  await new Promise<void>((done) => holder.listen(0, "127.0.0.1", done));
  t.after(() => holder.close());
  const child = spawn(process.execPath, ["--input-type=module", "-e", SERVER_ON_THE_PASSED_SOCKET], { cwd: join(import.meta.dirname, "../.."), stdio: ["ignore", "pipe", "inherit", (holder as unknown as { _handle: { fd: number } })._handle.fd] });
  t.after(() => child.kill());
  const [line] = await once(child.stdout!, "data");
  assert.equal(String(line).trim(), `port ${(holder.address() as { port: number }).port}`);
});
