// Apply after request-diagnostics.mjs. Repository-only; no service is started.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
const root = process.argv[2] ?? fileURLToPath(new URL("..", import.meta.url));
const edits = [
  [
    "    this.voices = /* @__PURE__ */ new Map();",
    "    this.voices = /* @__PURE__ */ new Map();\n    this.#diagnosticsStartedAt = this.now();"
  ],
  [
    "  static serves(record) {",
    "  // Bounded, process-local metadata only; snapshots cannot mutate the buffer.\n  #requestEvents = [];\n  #diagnosticsStartedAt;\n  recordRequest(stage, call, { taskId, reason } = {}) {\n    const id = (v) => typeof v === \"string\" ? v.replace(/[\\x00-\\x1f\\x7f]/g, \"\").slice(0, 128) : null;\n    this.#requestEvents.push({ at: this.now(), stage, invocationId: id(call.invocation_id),\n      taskId: id(taskId), ...JSON.parse(requestRoutingLog(call.arguments)), ...(reason ? { reason } : {}) });\n    if (this.#requestEvents.length > 100) this.#requestEvents.shift();\n  }\n  requestDiagnostics() {\n    return { startedAt: this.#diagnosticsStartedAt, capacity: 100,\n      events: this.#requestEvents.map((event) => ({ ...event })) };\n  }\n  static serves(record) {"
  ],
  [
    "      this.log(\"[agents] ask_agent received\", call2.invocation_id, routingLog);",
    "      this.recordRequest(\"received\", call2);\n      this.log(\"[agents] ask_agent received\", call2.invocation_id, routingLog);"
  ],
  [
    "        this.log(\"[agents] ask_agent duplicate\", call2.invocation_id, \"task\", same.taskId);",
    "        this.recordRequest(\"duplicate\", call2, { taskId: same.taskId });\n        this.log(\"[agents] ask_agent duplicate\", call2.invocation_id, \"task\", same.taskId);"
  ],
  [
    "        this.log(\"[agents] ask_agent rejected\", call2.invocation_id, routingLog, request.error);",
    "        this.recordRequest(\"rejected\", call2, { reason: \"invalid_arguments\" });\n        this.log(\"[agents] ask_agent rejected\", call2.invocation_id, routingLog, request.error);"
  ],
  [
    "        this.log(\"[agents] ask_agent rejected\", call2.invocation_id, routingLog, refusal || \"previous task still waiting\");",
    "        this.recordRequest(\"rejected\", call2, { reason: refusal ? \"unavailable\" : \"busy\" });\n        this.log(\"[agents] ask_agent rejected\", call2.invocation_id, routingLog, refusal || \"previous task still waiting\");"
  ],
  [
    "      this.log(\"[agents] ask_agent dispatch\", call2.invocation_id, \"task\", task.taskId, routingLog);",
    "      this.recordRequest(\"dispatch\", call2, { taskId: task.taskId });\n      this.log(\"[agents] ask_agent dispatch\", call2.invocation_id, \"task\", task.taskId, routingLog);"
  ],
  [
    "function createIpcServer({ token:",
    "function requestDiagnosticsRoutes(host) {\n  return { \"GET /diagnostics/requests\": () => host.requestDiagnostics() };\n}\nfunction createIpcServer({ token:"
  ],
  [
    "  const routes = {\n    \"GET /status\":",
    "  const routes = {\n    ...requestDiagnosticsRoutes(link),\n    \"GET /status\":"
  ]
];
const outputs = [];
for (const plugin of ["claude", "codex"]) {
  const file = `${root}/${plugin}/dist/agentd.mjs`;
  let source = fs.readFileSync(file, "utf8");
  if (source.includes("function requestDiagnosticsRoutes(")) throw new Error(`${file}: diagnostic endpoint already applied`);
  for (const [from, to] of edits) {
    if (source.split(from).length !== 2) throw new Error(`${file}: expected one match: ${from.slice(0, 70)}`);
    source = source.replace(from, () => to);
  }
  outputs.push([file, source]);
}
for (const [file, source] of outputs) fs.writeFileSync(file, source);
