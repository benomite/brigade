// The sample project's proof tool, as a project writes one: `draw.sh --gallery <dir>` draws the app's home screen with the Chromium of
// @sparticuz/chromium (it unpacks itself, its libraries and its fonts in TMPDIR) and writes <dir>/home.png. A failure says its step first.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const fail = (step, text) => {
  process.stderr.write(`${step}: ${text}\n`);
  process.exit(3);
};
const [flag, gallery] = process.argv.slice(2);
if (flag !== "--gallery" || gallery === undefined) fail("usage", "draw.sh --gallery <dir>");
setTimeout(() => fail("browser", "no screen after 90 s"), 90_000).unref();

// A tool that needs a screen gets one from the pass: a display whose socket is there.
const display = /^:(\d+)/.exec(process.env.DISPLAY ?? "")?.[1];
if (display === undefined || !existsSync(`/tmp/.X11-unix/X${display}`)) fail("display", `no display (DISPLAY=${process.env.DISPLAY ?? ""})`);

// Its libraries (nss…) and fonts are unpacked beside the browser, as on a box that has none; its fonts.conf names /tmp/fonts.
process.env.AWS_EXECUTION_ENV ??= "AWS_Lambda_nodejs22.x";
const chromium = await import("@sparticuz/chromium").then((one) => one.default, (error) => fail("dependencies", error.message));
const { label } = await import(pathToFileURL(join(process.cwd(), "app", "packages", "ui", "index.js")).href).catch((error) => fail("modules", error.message));

const bin = await chromium.executablePath();
const args = ["--headless=shell", "--no-sandbox", "--no-zygote", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--remote-debugging-pipe", `--user-data-dir=${mkdtempSync(join(tmpdir(), "profile-"))}`];
const quiet = ["--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND", "--disable-background-networking", "--hide-scrollbars", "--font-render-hinting=none", "--force-device-scale-factor=1", "--window-size=400,120", "about:blank"];
const child = spawn(bin, [...args, ...quiet], { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] });
const waiting = new Map();
let said = "", buffer = "", id = 0;
child.stderr.on("data", (chunk) => (said = (said + chunk).slice(-1000)));
child.on("exit", (code) => fail("browser", `it stopped (${code}): ${said}`));
child.stdio[4].on("data", (chunk) => {
  buffer += chunk;
  for (let end = buffer.indexOf("\0"); end !== -1; end = buffer.indexOf("\0")) {
    const message = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    waiting.get(message.id)?.(message);
  }
});
const send = (method, params = {}, sessionId) =>
  new Promise((done) => {
    waiting.set(++id, (message) => (message.error ? fail("browser", `${method}: ${message.error.message}`) : done(message.result)));
    child.stdio[3].write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`);
  });

const { targetInfos } = await send("Target.getTargets");
const { sessionId } = await send("Target.attachToTarget", { targetId: targetInfos.find((one) => one.type === "page").targetId, flatten: true });
const text = label("1.2.3");
await send("Runtime.evaluate", { expression: `document.body.style = "margin:0;background:#fff;font:32px sans-serif"; document.body.textContent = ${JSON.stringify(text)}` }, sessionId);
// Text drawn with no font leaves no ink: the browser found none of its fonts.
const ink = `(() => { const x = document.createElement("canvas").getContext("2d"); x.font = "32px sans-serif"; x.fillText(${JSON.stringify(text)}, 0, 40); return x.getImageData(0, 0, 300, 60).data.filter((v, i) => i % 4 === 3 && v > 0).length; })()`;
if ((await send("Runtime.evaluate", { expression: ink, returnByValue: true }, sessionId)).result.value === 0) fail("fonts", `the browser draws “${text}” with no ink: it found no font (FONTCONFIG_PATH=${process.env.FONTCONFIG_PATH})`);
const { data } = await send("Page.captureScreenshot", { format: "png" }, sessionId);
mkdirSync(gallery, { recursive: true });
writeFileSync(join(gallery, "home.png"), Buffer.from(data, "base64"));
child.removeAllListeners("exit");
child.kill("SIGKILL");
