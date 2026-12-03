// PerfLens GitHub Action: reviews the React files a pull request changes and
// keeps one PR comment up to date with the results.
import { readFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { PR_SYSTEM_PROMPT } from "../shared/prompts.mjs";
import {
  COMMENT_MARKER,
  MAX_FILE_CHARS,
  buildComment,
  formatRanges,
  numberLines,
  parseChangedRanges,
  selectFiles,
} from "./lib.mjs";

const env = (name, fallback = "") => process.env[name]?.trim() || fallback;

const apiKey = env("ANTHROPIC_API_KEY");
const githubToken = env("GITHUB_TOKEN");
const model = env("PERFLENS_MODEL", "claude-opus-5-5");
const maxFiles = Number(env("PERFLENS_MAX_FILES", "10"));
const extensions = env("PERFLENS_EXTENSIONS", ".jsx,.tsx")
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);
const repoSlug = env("GITHUB_REPOSITORY");
const apiUrl = env("GITHUB_API_URL", "https://api.github.com");
const CONCURRENCY = 3;

async function main() {
  if (!apiKey) {
    console.log("::warning::PerfLens skipped: no ANTHROPIC_API_KEY. Add it as a repository secret.");
    return;
  }
  if (!githubToken) throw new Error("GITHUB_TOKEN is missing.");

  const event = JSON.parse(readFileSync(env("GITHUB_EVENT_PATH"), "utf8"));
  const pr = event.pull_request;
  if (!pr) {
    console.log("::warning::PerfLens only runs on pull_request events.");
    return;
  }
  const sha = pr.head.sha;
  const headRepo = pr.head.repo?.full_name ?? repoSlug;

  const files = await github(`/repos/${repoSlug}/pulls/${pr.number}/files?per_page=100`, { paginate: true });
  const { selected, skipped } = selectFiles(files, { extensions, maxFiles });

  if (selected.length === 0 && skipped.length === 0) {
    console.log("No React files changed. Nothing to review.");
    return;
  }

  console.log(`Reviewing ${selected.length} file(s) with ${model}`);
  const client = new Anthropic({ apiKey });
  const results = await mapLimit(selected, CONCURRENCY, (file) => reviewFile(client, file, headRepo, sha));

  const body = buildComment({ results, skipped, sha });
  await upsertComment(pr.number, body);
  console.log("PerfLens comment updated.");
}

async function reviewFile(client, file, headRepo, sha) {
  const { filename } = file;
  try {
    const content = await github(
      `/repos/${headRepo}/contents/${filename.split("/").map(encodeURIComponent).join("/")}?ref=${sha}`,
      { raw: true },
    );
    if (content.length > MAX_FILE_CHARS) {
      return { filename, error: `file is over ${MAX_FILE_CHARS.toLocaleString("en-US")} characters` };
    }

    const changed = formatRanges(parseChangedRanges(file.patch));
    const response = await client.beta.messages.create({
      model,
      max_tokens: 16000,
      output_config: { effort: "medium" },
      // If a safety classifier declines, the API re-runs the request on a fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: PR_SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: `File: ${filename}\nChanged lines: ${changed || "none (only deletions)"}\n\n${numberLines(content)}`,
        },
      ],
    });

    if (response.stop_reason === "refusal") {
      return { filename, error: "the review was declined for this file" };
    }
    const review = response.content
      .filter((block) => block.type === "text")
      .map((block) => block.text)
      .join("")
      .trim();
    if (!review) return { filename, error: "the review came back empty" };
    if (response.stop_reason === "max_tokens") {
      return { filename, review: `${review}\n\n_Review cut off because it got too long._` };
    }
    return { filename, review };
  } catch (error) {
    console.log(`::warning::PerfLens could not review ${filename}: ${describeError(error)}`);
    return { filename, error: describeError(error) };
  }
}

function describeError(error) {
  if (error instanceof Anthropic.AuthenticationError) return "the Anthropic API key is invalid";
  if (error instanceof Anthropic.RateLimitError) return "rate limited by the Anthropic API, try again later";
  if (error instanceof Anthropic.APIError) return `Anthropic API error (${error.status ?? "network"})`;
  return error instanceof Error ? error.message : String(error);
}

/** Creates the PerfLens comment, or edits the existing one so a PR never gets more than one. */
async function upsertComment(prNumber, body) {
  const comments = await github(`/repos/${repoSlug}/issues/${prNumber}/comments?per_page=100`, { paginate: true });
  const existing = comments.find((c) => c.body?.startsWith(COMMENT_MARKER));
  if (existing) {
    await github(`/repos/${repoSlug}/issues/comments/${existing.id}`, { method: "PATCH", body: { body } });
  } else {
    await github(`/repos/${repoSlug}/issues/${prNumber}/comments`, { method: "POST", body: { body } });
  }
}

/** Minimal GitHub REST client: JSON by default, raw file contents, and Link-header pagination. */
async function github(path, { method = "GET", body, raw = false, paginate = false } = {}) {
  let url = `${apiUrl}${path}`;
  const items = [];

  for (;;) {
    const res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${githubToken}`,
        Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const hint = res.status === 403 ? " Check the workflow has `pull-requests: write` permission." : "";
      throw new Error(`GitHub ${method} ${path} failed with ${res.status}.${hint}`);
    }
    if (raw) return res.text();
    const data = await res.json();
    if (!paginate) return data;

    items.push(...data);
    const next = res.headers.get("link")?.match(/<([^>]+)>;\s*rel="next"/)?.[1];
    if (!next) return items;
    url = next;
  }
}

/** Runs fn over items with at most `limit` in flight, keeping the input order. */
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

main().catch((error) => {
  console.log(`::error::${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
