// Read the local daemon diagnostics without printing its authentication token.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
class DiagnosticError extends Error {}
try {
  const home = process.env.CODIE_HOME || path.join(os.homedir(), ".codie");
  let settings;
  try { settings = JSON.parse(fs.readFileSync(path.join(home, "agentd.json"), "utf8")); }
  catch { throw new DiagnosticError("Cannot read local daemon connection settings"); }
  if (!settings || typeof settings !== "object") throw new DiagnosticError("Invalid local daemon connection settings");
  const { port, token } = settings;
  if (!Number.isInteger(port) || port < 1 || port > 65535 || typeof token !== "string" || !/^[\x21-\x7e]+$/.test(token)) {
    throw new DiagnosticError("Invalid local daemon connection settings");
  }
  const response = await fetch(`http://127.0.0.1:${port}/diagnostics/requests`, {
    headers: { authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(5000)
  });
  if (!response.ok) throw new DiagnosticError(response.status === 404
    ? "Diagnostics endpoint is unavailable. Activate the updated daemon first."
    : `Diagnostics request failed (HTTP ${response.status})`);
  console.log(JSON.stringify(await response.json(), null, 2));
} catch (error) {
  console.error(error instanceof DiagnosticError ? error.message : "Diagnostics request failed");
  process.exitCode = 1;
}
