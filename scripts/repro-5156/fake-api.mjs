// A fake Anthropic Messages API (#5156): every turn asks for one Bash command, `ticks` times, then ends; each command's
// result goes to <log>. The command is `FAKE_CMD` with N its number, or `sleep <pause>; echo tick N`.
// Usage: node fake-api.mjs <port> <log> <ticks> <pause in seconds>
import { createServer } from "node:http";
import { appendFileSync } from "node:fs";
const [port, log, ticks = "8", pause = "2"] = process.argv.slice(2);
const sse = (res, events) => {
  res.writeHead(200, { "content-type": "text/event-stream" });
  for (const [event, data] of events) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  res.end();
};
const message = (blocks, stop) => [
  ["message_start", { type: "message_start", message: { id: `msg_${Date.now()}`, type: "message", role: "assistant", model: "claude-opus-5-5", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } }],
  ...blocks.flatMap((block, index) => block.type === "text"
    ? [["content_block_start", { type: "content_block_start", index, content_block: { type: "text", text: "" } }], ["content_block_delta", { type: "content_block_delta", index, delta: { type: "text_delta", text: block.text } }], ["content_block_stop", { type: "content_block_stop", index }]]
    : [["content_block_start", { type: "content_block_start", index, content_block: { type: "tool_use", id: block.id, name: "Bash", input: {} } }], ["content_block_delta", { type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify({ command: block.command, description: "tick" }) } }], ["content_block_stop", { type: "content_block_stop", index }]]),
  ["message_delta", { type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 1 } }],
  ["message_stop", { type: "message_stop" }],
];
createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    if (!req.url.startsWith("/v1/messages") || req.url.includes("count_tokens")) {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ input_tokens: 1 }));
    }
    const request = JSON.parse(body || "{}");
    const messages = request.messages ?? [];
    // A side query (title, summary…) has no Bash tool: answer it in words.
    if (!(request.tools ?? []).some((tool) => tool.name === "Bash")) return sse(res, message([{ type: "text", text: "ok" }], "end_turn"));
    const results = messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === "tool_result");
    const last = results.at(-1);
    if (last) {
      const text = Array.isArray(last.content) ? last.content.map((c) => c.text ?? "").join("") : String(last.content);
      appendFileSync(log, `${new Date().toISOString()} result ${results.length}: ${text.replace(/\n/g, " ").slice(0, 160)}\n`);
    }
    if (results.length >= Number(ticks)) return sse(res, message([{ type: "text", text: "done" }], "end_turn"));
    sse(res, message([{ type: "tool_use", id: `toolu_${results.length + 1}`, command: process.env.FAKE_CMD ? process.env.FAKE_CMD.replaceAll("N", String(results.length + 1)) : `sleep ${pause}; echo tick ${results.length + 1}` }], "tool_use"));
  });
}).listen(Number(port), "127.0.0.1");
