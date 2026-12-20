// Apply after diagnostic-endpoint.mjs. This only changes repository files.
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const root = process.argv[2] ?? fileURLToPath(new URL("..", import.meta.url));
const daemonVersion = ["var AGENTD_VERSION = 1049;", "var AGENTD_VERSION = 1050;"];
const packageVersion = ['"version": "0.10.11-agent.2"', '"version": "0.10.11-agent.3"'];
const reminder = [
  "    this.remind(ctx, TURN_END_DEDUP_MS, { mark: mark2 });\n  }\n  // Body posted by the Notification hook",
  `    const summary = this.detail() === "full" && typeof message === "string" ? toSpokenSummary(message) : FALLBACK;
    const spoken = summary === FALLBACK ? void 0 : summary;
    this.remind(ctx, TURN_END_DEDUP_MS, { message: spoken, verbatim: false, mark: mark2 });
  }
  // Body posted by the Notification hook`
];
const files = [
  [".claude-plugin/marketplace.json", packageVersion],
  ["claude/.claude-plugin/plugin.json", packageVersion],
  ["codex/.codex-plugin/plugin.json", packageVersion],
  ...["claude", "codex"].flatMap((host) => [
    [`${host}/package.json`, packageVersion],
    [`${host}/dist/server.mjs`, daemonVersion],
    [`${host}/dist/agentd.mjs`, daemonVersion, reminder]
  ])
];

const outputs = files.map(([relativePath, ...edits]) => {
  const file = `${root}/${relativePath}`;
  let source = fs.readFileSync(file, "utf8");
  for (const [from, to] of edits) {
    // The earlier patch scripts leave manifest versions at the upstream release.
    const expected = from === packageVersion[0] && !source.includes(from)
      ? '"version": "0.10.11"'
      : from;
    if (source.split(expected).length !== 2) throw new Error(`${relativePath}: expected one match for ${expected}`);
    source = source.replace(expected, () => to);
  }
  return [file, source];
});
for (const [file, source] of outputs) fs.writeFileSync(file, source);
