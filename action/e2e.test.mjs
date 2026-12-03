// End-to-end test: runs review-pr.mjs against local fake GitHub and Anthropic servers,
// so the whole flow is checked without network access or API cost.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("./review-pr.mjs", import.meta.url));

const COMPONENT = `export function List({ items }) {
  return items.map((item, i) => <Row key={i} item={item} />);
}`;

const PATCH = "@@ -0,0 +1,3 @@\n+export function List({ items }) {\n+  return items.map((item, i) => <Row key={i} item={item} />);\n+}";

function listen(handler) {
  return new Promise((resolve) => {
    const server = createServer(handler);
    server.listen(0, "127.0.0.1", () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
  });
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => resolve(data ? JSON.parse(data) : null));
  });
}

function run(env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT], { env: { PATH: process.env.PATH, ...env } });
    let out = "";
    child.stdout.on("data", (c) => (out += c));
    child.stderr.on("data", (c) => (out += c));
    child.on("close", (code) => resolve({ code, out }));
  });
}

async function setup({ existingComment = false } = {}) {
  const calls = { claude: [], posted: null, patched: null };

  const github = await listen(async (req, res) => {
    const url = new URL(req.url, "http://x");
    const json = (data) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(data));
    };
    if (url.pathname === "/repos/me/app/pulls/7/files") {
      return json([
        { filename: "src/List.tsx", status: "added", patch: PATCH },
        { filename: "src/utils.ts", status: "modified", patch: "@@ -1 +1 @@\n-a\n+b" },
      ]);
    }
    if (url.pathname === "/repos/me/app/contents/src/List.tsx") {
      assert.equal(url.searchParams.get("ref"), "deadbeefcafe");
      return res.end(COMPONENT);
    }
    if (url.pathname === "/repos/me/app/issues/7/comments" && req.method === "GET") {
      return json(existingComment ? [{ id: 99, body: "<!-- perflens-review -->\nold" }] : [{ id: 1, body: "LGTM" }]);
    }
    if (url.pathname === "/repos/me/app/issues/7/comments" && req.method === "POST") {
      calls.posted = (await readBody(req)).body;
      return json({ id: 100 });
    }
    if (url.pathname === "/repos/me/app/issues/comments/99" && req.method === "PATCH") {
      calls.patched = (await readBody(req)).body;
      return json({ id: 99 });
    }
    res.statusCode = 404;
    res.end("{}");
  });

  const anthropic = await listen(async (req, res) => {
    const body = await readBody(req);
    calls.claude.push(body);
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        id: "msg_test",
        type: "message",
        role: "assistant",
        model: body.model,
        stop_reason: "end_turn",
        stop_details: null,
        content: [{ type: "text", text: "1. **High** `L2` index keys on a list that can reorder. Use `item.id`." }],
        usage: { input_tokens: 10, output_tokens: 10 },
      }),
    );
  });

  const dir = mkdtempSync(join(tmpdir(), "perflens-"));
  const eventPath = join(dir, "event.json");
  writeFileSync(
    eventPath,
    JSON.stringify({ pull_request: { number: 7, head: { sha: "deadbeefcafe", repo: { full_name: "me/app" } } } }),
  );

  const env = {
    ANTHROPIC_API_KEY: "test-key",
    ANTHROPIC_BASE_URL: anthropic.url,
    GITHUB_TOKEN: "test-token",
    GITHUB_API_URL: github.url,
    GITHUB_REPOSITORY: "me/app",
    GITHUB_EVENT_PATH: eventPath,
  };
  const close = () => {
    github.server.close();
    anthropic.server.close();
  };
  return { calls, env, close };
}

test("reviews changed React files and posts one comment", async () => {
  const { calls, env, close } = await setup();
  try {
    const { code, out } = await run(env);
    assert.equal(code, 0, out);

    assert.equal(calls.claude.length, 1, "only the .tsx file is reviewed");
    const request = calls.claude[0];
    assert.equal(request.model, "claude-opus-5-5");
    assert.match(request.messages[0].content, /File: src\/List.tsx\nChanged lines: 1-3/);
    assert.match(request.messages[0].content, /2 \|\s+return items.map/);

    assert.match(calls.posted, /^<!-- perflens-review -->/);
    assert.match(calls.posted, /Reviewed 1 React file at `deadbee` · 1 high/);
    assert.match(calls.posted, /### `src\/List.tsx` · 1 high/);
    assert.equal(calls.patched, null);
  } finally {
    close();
  }
});

test("edits the existing PerfLens comment instead of adding another", async () => {
  const { calls, env, close } = await setup({ existingComment: true });
  try {
    const { code, out } = await run(env);
    assert.equal(code, 0, out);
    assert.equal(calls.posted, null);
    assert.match(calls.patched, /### `src\/List.tsx` · 1 high/);
  } finally {
    close();
  }
});

test("skips with a warning when no API key is set", async () => {
  const { calls, env, close } = await setup();
  try {
    const { code, out } = await run({ ...env, ANTHROPIC_API_KEY: "" });
    assert.equal(code, 0);
    assert.match(out, /::warning::PerfLens skipped/);
    assert.equal(calls.claude.length, 0);
    assert.equal(calls.posted, null);
  } finally {
    close();
  }
});
