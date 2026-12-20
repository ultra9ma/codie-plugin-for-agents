# Fork patches

The bundled upstream sources are unavailable. Keep both plugin bundles in sync using these checked replacements.

- `agent-select.mjs`: upstream v48 → agent-select v1048.
- `request-diagnostics.mjs`: agent-select v1048 → diagnostics v1049. Apply after agent-select, not twice to an already patched tree.

```sh
node patches/agent-select.mjs /path/to/upstream-copy
node patches/request-diagnostics.mjs /path/to/upstream-copy
node patches/diagnostic-endpoint.mjs /path/to/upstream-copy
node patches/turn-end-voice.mjs /path/to/upstream-copy
node --test patches/*.test.mjs
UNDER_TEST=codex/dist/agentd.mjs node --test patches/agent-select.test.mjs
```

## Agent routing and follow-ups

Use `agent` to select Claude or Codex. `target` identifies a session/project only with `mode: "session"`; it is never an agent name or output directory.

For example, saving the previous Codex result:

```json
{
  "prompt": "Save the previous Vite migration memo as a Markdown file in Downloads.",
  "agent": "codex",
  "mode": "continue"
}
```

A rejected invalid-target call should be corrected and retried. Do not claim delivery before the tool returns accepted. Argument validation remains strict; routing and null defaults are unchanged.

## Diagnostics

`[agents] ask_agent` log entries distinguish `received`, `rejected`, `duplicate`, and `dispatch`. Invocation IDs and task IDs correlate entries. Routing metadata records agent/mode and whether a nonempty target exists; it excludes prompt text, target contents and credentials. Invalid agent/mode values are represented by type only. `dispatch` means routing has started, not that the task has completed.

A rejected call or a duplicate can now be distinguished from a request that was never received, during a controlled reproduction. These logs cannot reconstruct previously unlogged calls.

## Activation

These scripts only update repository files. They do not install plugins or restart the shared service. The daemon and both server bundles use v1049 so an activated updated server can replace v1048. Both plugin manifests, packages and the marketplace entry use 0.10.11-agent.2 for cache deployment. After deployment/restart, check `codie_doctor` reports v1049 and perform a voice follow-up save test. Both plugins share the daemon, so coordinate activation with ongoing tasks.

## Read-only diagnostic endpoint

Apply `node patches/diagnostic-endpoint.mjs /path/to/upstream-copy` after `request-diagnostics.mjs` (before running the tests above). This adds `GET /diagnostics/requests` to the existing loopback IPC server, requiring the daemon's bearer token. Third-party client tokens cannot read it. It adds no listener, task submission route, or voice notification.

After activation, from the repository run:

```sh
node scripts/request-diagnostics.mjs
```

The helper reads the token internally from `~/.codie/agentd.json` (or `CODIE_HOME`) and never prints it. Before activation it reports that the endpoint is unavailable.

The response includes `startedAt`, `capacity: 100` and the last 100 event records, oldest first. Each record has an epoch-millisecond timestamp, stage, bounded invocation/task IDs, agent/mode and hasTarget. Rejections include a reason code: invalid_arguments, unavailable or busy. No prompt or target text is retained. The buffer resets on daemon restart and reads do not consume it. `dispatch` indicates routing began, not successful delivery or file creation. Requests absent from the bounded history cannot be assumed never received, especially after eviction/restart. Existing delivery/error logs remain necessary to confirm the later outcome.

The endpoint patch rejects repeat application before writing any bundle. A v1049 version number alone does not confirm endpoint activation; use the helper to check. An isolated received event can also indicate an exception inside the handler: consult agentd.log, not just this buffer.

## Turn-end voice

Apply `node patches/turn-end-voice.mjs /path/to/upstream-copy` after the diagnostic endpoint patch. This raises both daemon and launcher bundles to v1050 and both plugin versions to 0.10.11-agent.3.

With full detail, eligible turn-end reminders speak up to 200 characters of the Markdown-cleaned reply. Brief reminders and replies with no speakable text use the localized fixed reminder. The summary is sent through `tts/utterances` (not `agent/results`), so it is spoken after the device is idle but is not recorded in the Codie chat history and does not grow the conversation model's input. Existing notification mode and duplicate suppression still apply.
