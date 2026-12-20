import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

for (const host of ["claude", "codex"]) {
  test(`${host}: turn-end voice through the Stop handler`, async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codie-voice-test-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, "agentd.mjs");
    const source = fs.readFileSync(new URL(`../${host}/dist/agentd.mjs`, import.meta.url), "utf8");
    const entry = /^await runAgentd\(\);$/m;
    assert.match(source, entry);
    fs.writeFileSync(file, source.replace(entry, "export { App };"));
    const { App } = await import(pathToFileURL(file));
    const spoken = [];
    const settings = { remindMode: "question", remindDetail: "full", voiceLanguage: "ja" };
    let now = 0;
    const app = new App({
      tasks: { pending: () => [] },
      store: { readSettings: () => settings },
      link: { announce: (text, options) => spoken.push({ text, verbatim: options.verbatim }) },
      now: () => now
    });
    const stop = (message) => app.onStopHook({ last_assistant_message: message }, { host });

    stop("完了しました。");
    assert.deepEqual(spoken, []);
    stop("**確認しますか？**");
    stop("確認しますか？");
    assert.deepEqual(spoken, [{ text: "確認しますか？", verbatim: false }]);

    settings.remindMode = "every_turn";
    now += 30000;
    stop("漢".repeat(201));
    assert.deepEqual(spoken.at(-1), { text: "漢".repeat(199) + "…", verbatim: false });

    for (const message of [undefined, "   ", "\`\`\`js\nsecret();\n\`\`\`"]) {
      now += 30000;
      const before = spoken.length;
      stop(message);
      assert.equal(spoken.length, before + 1);
      assert.equal(spoken.at(-1).verbatim, false);
    }
    settings.remindDetail = "brief";
    now += 30000;
    stop("本文は読み上げない。");
    assert.equal(spoken.length, 6);
    assert.equal(spoken.at(-1).verbatim, false);
    assert.equal(spoken.at(-1).text, spoken.at(-2).text);
  });
}
