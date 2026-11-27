// Apply after agent-select.mjs, to the agent.1 bundles. No running service is restarted.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
const root = process.argv[2] ?? fileURLToPath(new URL("..", import.meta.url));
const edits = [
  [
    "var AGENTD_VERSION = 1048;",
    "var AGENTD_VERSION = 1049;"
  ],
  [
    "version: \"v8\",",
    "version: \"v9\","
  ],
  [
    "Only with mode session: the exact session or project the user named. Never invent one.",
    "Only with mode session: the exact session or project the user named. Never put the agent name (codex/claude) or an output/save directory here; use agent to select the agent and prompt to specify the save location. Omit target for auto, idle and continue. Example: only if the user explicitly chose Codex, an unnamed follow-up uses agent codex, mode continue, and no target. Correct rejected arguments and retry; do not claim delivery until accepted. Never invent a session."
  ],
  [
    "claude works only with mode auto.",
    "claude works only with mode auto. Preserve the agent explicitly selected by the user when correcting arguments; do not switch agents to resolve a target error."
  ],
  [
    "Only session routing may specify a target session.",
    "Only mode session may specify target. Remove target while preserving the intended agent and mode; put any save location in prompt. Correct the arguments and retry."
  ],
  [
    "function askRequest(args) {",
    "// Keep request text and target paths out of diagnostic logs.\nfunction requestRoutingLog(args) {\n  const value = (v, allowed, fallback) => v == null ? fallback : allowed.includes(v) ? v : \"invalid:\" + typeof v;\n  return JSON.stringify({\n    agent: value(args?.agent, [\"any\", \"claude\", \"codex\"], \"any\"),\n    mode: value(args?.mode, [\"auto\", \"idle\", \"continue\", \"session\"], \"auto\"),\n    hasTarget: typeof args?.target === \"string\" && !!args.target.trim()\n  });\n}\nfunction askRequest(args) {"
  ],
  [
    "      const turnKey = call2.turn_id ? `${deviceId}/${call2.turn_id}` : null;",
    "      const routingLog = requestRoutingLog(call2.arguments);\n      this.log(\"[agents] ask_agent received\", call2.invocation_id, routingLog);\n      const turnKey = call2.turn_id ? `${deviceId}/${call2.turn_id}` : null;"
  ],
  [
    "      if (same) {\n        reply(same.data",
    "      if (same) {\n        this.log(\"[agents] ask_agent duplicate\", call2.invocation_id, \"task\", same.taskId);\n        reply(same.data"
  ],
  [
    "      if (request.error) {\n        reply({ status: \"rejected\", message: request.error });",
    "      if (request.error) {\n        this.log(\"[agents] ask_agent rejected\", call2.invocation_id, routingLog, request.error);\n        reply({ status: \"rejected\", message: request.error });"
  ],
  [
    "      if (!task) {\n        reply({ status: \"rejected\", message: refusal || \"The previous task is still running. Please try again later.\" });",
    "      if (!task) {\n        this.log(\"[agents] ask_agent rejected\", call2.invocation_id, routingLog, refusal || \"previous task still waiting\");\n        reply({ status: \"rejected\", message: refusal || \"The previous task is still running. Please try again later.\" });"
  ],
  [
    "      this.onMessage({ taskId: task.taskId, deviceId, deviceName: record.name, ...request });",
    "      this.log(\"[agents] ask_agent dispatch\", call2.invocation_id, \"task\", task.taskId, routingLog);\n      this.onMessage({ taskId: task.taskId, deviceId, deviceName: record.name, ...request });"
  ]
];
// Validate every replacement before writing any bundle.
const outputs = [];
for (const plugin of ["claude", "codex"]) {
  for (const bundle of ["agentd", "server"]) {
    const file = `${root}/${plugin}/dist/${bundle}.mjs`;
    let source = fs.readFileSync(file, "utf8");
    for (const [from, to] of bundle === "agentd" ? edits : edits.slice(0, 1)) {
      if (source.split(from).length !== 2) throw new Error(`${file}: expected one match: ${from.slice(0, 70)}`);
      source = source.replace(from, () => to);
    }
    outputs.push([file, source]);
  }
}
for (const [file, source] of outputs) fs.writeFileSync(file, source);
