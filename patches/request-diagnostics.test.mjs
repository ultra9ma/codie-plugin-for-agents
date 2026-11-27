import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codie-diagnostics-"));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
for (const plugin of ["claude", "codex"]) {
  const source = fs.readFileSync(new URL(`../${plugin}/dist/agentd.mjs`, import.meta.url), "utf8");
  const file = path.join(dir, `${plugin}.mjs`);
  const hostPosition = source.indexOf("const link = new AgentsHost({");
  const routePosition = source.indexOf("...requestDiagnosticsRoutes(link)");
  assert.ok(hostPosition >= 0 && routePosition > hostPosition, "production route uses the initialized AgentsHost");
  // Expose the invocation entry only in this isolated test copy; never start a service.
  const invokeMarker = "  async #invoke(deviceId, call2) {";
  assert.equal(source.split(invokeMarker).length - 1, 1, "one invocation entry required");
  assert.equal((source.match(/^await runAgentd\(\);$/gm) ?? []).length, 1, "one daemon entry required");
  const isolated = source.replace(invokeMarker, "  invokeForTest(...args) { return this.#invoke(...args); }\n" + invokeMarker)
    .replace(/^await runAgentd\(\);$/m, "export { AgentsHost, askRequest, AGENT_TOOLS, createIpcServer, requestDiagnosticsRoutes };");
  assert.doesNotMatch(isolated, /^await runAgentd\(\);$/m);
  fs.writeFileSync(file, isolated);
  const { AgentsHost, askRequest, AGENT_TOOLS, createIpcServer, requestDiagnosticsRoutes } = await import(file);

  test(`${plugin}: invalid target is actionable; save follow-up preserves context`, () => {
    const bad = askRequest({ prompt: "save", agent: "codex", mode: "continue", target: "Downloads" });
    assert.match(bad.error, /preserving the intended agent and mode/);
    for (const agent of [undefined, "claude", "codex"]) {
      const args = { prompt: "save", ...(agent ? { agent } : {}), mode: "auto", target: "Downloads" };
      assert.ok(askRequest(args).error);
      delete args.target;
      assert.deepEqual(askRequest(args), { text: "save", ...(agent ? { agent } : {}) });
    }
    assert.deepEqual(askRequest({ prompt: "save in Downloads", agent: "codex", mode: "continue" }),
      { text: "save in Downloads", agent: "codex", routing: { mode: "continue" } });
    assert.deepEqual(askRequest({ prompt: "x", agent: null }), { text: "x" });
    assert.match(AGENT_TOOLS.find(t => t.name === "ask_agent").parameters.properties.target.description, /output\/save directory/);
  });

  test(`${plugin}: receipt, rejection, dispatch, duplicate and busy are logged without content`, async () => {
    const logs = [], results = [], dispatched = [];
    let busy = false, refusal = null;
    const host = new AgentsHost({
      refuse: () => refusal,
      tasks: { begin: () => busy ? null : { taskId: "task" } },
      onMessage: e => dispatched.push(e),
      log: (...args) => logs.push(args.join(" ")),
    });
    host.links.set("device", { record: { name: "Codie" }, link: { sendResult: (...args) => results.push(args), stop() {} } });
    const call = (invocation_id, args, turn_id) => host.invokeForTest("device", {
      name: "ask_agent", invocation_id, turn_id, arguments: { prompt: "PRIVATE_CONTENT", ...args }
    });
    try {
      await call("invalid", { agent: "codex", mode: "continue", target: "/PRIVATE_PATH" }, "turn");
      assert.equal(results.at(-1)[1].data.status, "rejected");
      assert.equal(dispatched.length, 0);
      await call("ok", { agent: "codex", mode: "continue" }, "turn");
      await call("duplicate", { agent: "codex" }, "turn");
      assert.deepEqual(dispatched, [{ taskId: "task", deviceId: "device", deviceName: "Codie",
        text: "PRIVATE_CONTENT", agent: "codex", routing: { mode: "continue" } }]);
      assert.ok(logs.includes('[agents] ask_agent received ok {"agent":"codex","mode":"continue","hasTarget":false}'));
      assert.ok(logs.includes('[agents] ask_agent dispatch ok task task {"agent":"codex","mode":"continue","hasTarget":false}'));
      assert.ok(logs.includes('[agents] ask_agent duplicate duplicate task task'));
      assert.equal(results.at(-1)[1].data.task_id, "task");
      busy = true;
      await call("busy", { agent: "codex" });
      busy = false;
      refusal = "no receiver";
      await call("refused", { agent: "codex" });
      assert.equal(results.at(-1)[1].data.message, "no receiver");
      assert.ok(logs.includes('[agents] ask_agent rejected refused {"agent":"codex","mode":"auto","hasTarget":false} no receiver'));
      assert.equal(dispatched.length, 1);
      for (const label of ["received", "rejected", "dispatch", "duplicate"])
        assert.ok(logs.some(l => l.includes(`ask_agent ${label}`)), label);
      assert.ok(logs.some(l => l.includes("previous task still waiting")));
      assert.ok(logs.every(l => !l.includes("PRIVATE_CONTENT") && !l.includes("PRIVATE_PATH")));
      await call("invalid-agent", { agent: "PRIVATE_CONTENT" });
      assert.ok(logs.every(l => !l.includes("PRIVATE_CONTENT")));
      const events = host.requestDiagnostics().events;
      assert.deepEqual(events.map(e => e.stage), ["received", "rejected", "received", "dispatch", "received", "duplicate", "received", "rejected", "received", "rejected", "received", "rejected"]);
      assert.deepEqual(events.filter(e => e.stage === "rejected").map(e => e.reason), ["invalid_arguments", "busy", "unavailable", "invalid_arguments"]);
      assert.equal(events.find(e => e.stage === "dispatch").taskId, "task");
      assert.ok(!JSON.stringify(events).includes("PRIVATE_CONTENT"));
      assert.ok(!JSON.stringify(events).includes("PRIVATE_PATH"));
    } finally { host.close(); }
  });
  test(`${plugin}: diagnostic endpoint requires daemon token and is bounded/read-only`, async () => {
    const host = new AgentsHost({ now: () => 123 });
    for (let i = 0; i < 101; i++) host.recordRequest("received", { invocation_id: `id-${i}`, arguments: { prompt: "secret" } });
    const snapshot = host.requestDiagnostics();
    assert.equal(snapshot.events.length, 100);
    assert.equal(snapshot.events[0].invocationId, "id-1");
    snapshot.events[0].stage = "changed";
    assert.equal(host.requestDiagnostics().events[0].stage, "received");
    host.recordRequest("received", { invocation_id: "a\nb" + "x".repeat(200), arguments: {} });
    const last = host.requestDiagnostics().events.at(-1);
    assert.equal(last.invocationId.length, 128);
    assert.ok(!last.invocationId.includes("\n"));
    const server = createIpcServer({ token: "daemon-test-token", routes: requestDiagnosticsRoutes(host),
      resolveClient: token => token === "client-test-token" ? { id: "client" } : undefined });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${server.address().port}/diagnostics/requests`;
    try {
      for (const token of [null, "wrong", "client-test-token"]) {
        const response = await fetch(url, { headers: token ? { authorization: `Bearer ${token}` } : {} });
        assert.equal(response.status, 401);
        await response.text();
      }
      const response = await fetch(url, { headers: { authorization: "Bearer daemon-test-token" } });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), host.requestDiagnostics());
      const response2 = await fetch(url, { headers: { authorization: "Bearer daemon-test-token" } });
      assert.deepEqual(await response2.json(), host.requestDiagnostics());
    } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  });

}

test("helper hides malformed connection settings", () => {
  const home = path.join(dir, "bad-config");
  fs.mkdirSync(home);
  fs.writeFileSync(path.join(home, "agentd.json"), '{"token":"SECRET_FRAGMENT", bad json');
  const result = spawnSync(process.execPath, [fileURLToPath(new URL("../scripts/request-diagnostics.mjs", import.meta.url))],
    { env: { ...process.env, CODIE_HOME: home }, encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.equal(result.stderr.trim(), "Cannot read local daemon connection settings");
  assert.ok(!result.stdout.includes("SECRET_FRAGMENT"));
});

test("helper hides invalid header token values", () => {
  const home = path.join(dir, "bad-token");
  fs.mkdirSync(home);
  for (const token of ["SECRET\u0000X", "SECRET\nX", "SECRET日本語"]) {
    fs.writeFileSync(path.join(home, "agentd.json"), JSON.stringify({ port: 1, token }));
    const result = spawnSync(process.execPath, [fileURLToPath(new URL("../scripts/request-diagnostics.mjs", import.meta.url))],
      { env: { ...process.env, CODIE_HOME: home }, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.equal(result.stderr.trim(), "Invalid local daemon connection settings");
    assert.ok(!result.stdout.includes("SECRET"));
  }
});
