import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const delay = 180_000;
const maxGap = 90_000;

export function observe(previous, now, eligible) {
  if (previous.attempted) return previous;
  if (!eligible) return {};
  const continuous = previous.last <= now && now - previous.last <= maxGap;
  return { since: continuous ? previous.since : now, last: now };
}

const home = path.join(os.homedir(), ".codie");
const stateFile = path.join(home, "daemon-recovery.json");
const read = async (file) => JSON.parse(await fs.readFile(path.join(home, file), "utf8"));
async function save(state) {
  const temporary = stateFile + ".tmp";
  await fs.writeFile(temporary, JSON.stringify(state) + "\n", { mode: 0o600 });
  await fs.rename(temporary, stateFile);
}

async function status() {
  const connection = await read("agentd.json");
  const { port, token, pid } = connection;
  if (!Number.isInteger(port) || !Number.isInteger(pid) || typeof token !== "string") {
    throw new Error("Invalid daemon connection record");
  }
  const response = await fetch(`http://127.0.0.1:${port}/status`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(3000)
  });
  if (!response.ok) throw new Error(`Daemon status HTTP ${response.status}`);
  const result = await response.json();
  if (result.pid !== pid) throw new Error("Daemon PID changed during status check");
  return { connection, result };
}

async function apiResponds(device) {
  try {
    const response = await fetch(`http://${device.host}:${device.port}/v1/api/data/user/ai/backend`, {
      redirect: "error", signal: AbortSignal.timeout(3000)
    });
    return response.ok || response.status === 401;
  } catch {
    return false;
  }
}

async function recover() {
  const homeState = await read(path.basename(stateFile)).catch((error) => {
    if (error.code === "ENOENT") return {};
    throw error;
  });
  let snapshot;
  try {
    snapshot = await status();
  } catch (error) {
    if (!homeState.attempted) await save({});
    throw error;
  }

  const { result, connection } = snapshot;
  if (result.devices?.length !== 1) {
    if (!homeState.attempted) await save({});
    return;
  }
  const device = result.devices[0];
  if (device.online === true) {
    if (Object.keys(homeState).length) await save({});
    return;
  }
  if (homeState.attempted) return;

  const [pairing] = (await read("pairing.json")).filter((entry) => entry.deviceId === device.deviceId);
  const eligible = device.online === false && result.tasks === 0 &&
    pairing?.host === "192.168.50.110" && pairing.port === 8081 && await apiResponds(pairing);
  const now = Date.now();
  const next = observe(homeState, now, eligible);
  await save(next);
  if (!eligible || now - next.since < delay) return;

  const server = new URL("../claude/dist/server.mjs", import.meta.url);
  const daemon = new URL("../claude/dist/agentd.mjs", import.meta.url);
  await fs.access(daemon);
  const parts = (await fs.readFile(server, "utf8")).split("\nawait runSession({");
  if (parts.length !== 2) throw new Error("Cannot identify packaged daemon launcher");
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "codie-recovery-"));
  try {
    const moduleFile = path.join(directory, "launcher.mjs");
    await fs.writeFile(moduleFile, parts[0] + "\nexport { ensureAgentd, shutdownAndWait };\n");
    const { ensureAgentd, shutdownAndWait } = await import(pathToFileURL(moduleFile));
    const latest = await status();
    if (latest.connection.pid !== connection.pid || latest.result.tasks !== 0 ||
        latest.result.devices?.length !== 1 || latest.result.devices[0].online !== false ||
        latest.result.devices[0].deviceId !== device.deviceId) {
      await save({});
      return;
    }
    await save({ attempted: true });
    console.log(new Date().toISOString(), "Restarting offline Codie daemon", connection.pid);
    await shutdownAndWait(latest.connection);
    const daemonPath = fileURLToPath(daemon);
    const restarted = await ensureAgentd({ home, agentdPath: daemonPath });
    if (restarted.pid === connection.pid) throw new Error("Daemon PID did not change");
    console.log(new Date().toISOString(), "Codie daemon restarted", restarted.pid);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await recover().catch((error) => {
    console.error(new Date().toISOString(), "Codie recovery check failed:", error.message);
    process.exitCode = 1;
  });
}
