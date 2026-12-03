// Pure helpers for the PR review action. No network calls here, so they are easy to test.

export const COMMENT_MARKER = "<!-- perflens-review -->";
export const MAX_FILE_CHARS = 20_000;
const MAX_COMMENT_CHARS = 60_000; // GitHub's limit is 65,536
const SEVERITIES = ["High", "Medium", "Low"];

/** Line ranges in the new file that a unified-diff patch adds or changes. */
export function parseChangedRanges(patch) {
  if (!patch) return [];
  const ranges = [];
  let line = 0;
  let start = null;

  const close = () => {
    if (start !== null) ranges.push({ start, end: line - 1 });
    start = null;
  };

  for (const row of patch.split("\n")) {
    const hunk = row.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) {
      close();
      line = Number(hunk[1]);
      continue;
    }
    if (row.startsWith("+")) {
      if (start === null) start = line;
      line++;
    } else if (row.startsWith("-")) {
      // Removed lines do not exist in the new file.
    } else if (!row.startsWith("\\")) {
      close();
      line++;
    }
  }
  close();
  return ranges;
}

/** "3-5, 12" for [{start: 3, end: 5}, {start: 12, end: 12}]. */
export function formatRanges(ranges) {
  return ranges.map(({ start, end }) => (start === end ? `${start}` : `${start}-${end}`)).join(", ");
}

/** Prefix each line with its number, padded so the code stays aligned. */
export function numberLines(content) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const width = String(lines.length).length;
  return lines.map((text, i) => `${String(i + 1).padStart(width)} | ${text}`).join("\n");
}

/**
 * Picks the files worth reviewing from a pull request's file list.
 * Returns the files to review and the ones skipped, each with a reason.
 */
export function selectFiles(files, { extensions, maxFiles }) {
  const selected = [];
  const skipped = [];

  for (const file of files) {
    const matches = extensions.some((ext) => file.filename.toLowerCase().endsWith(ext));
    if (!matches) continue;
    if (file.status === "removed") continue;
    if (!file.patch) {
      skipped.push({ filename: file.filename, reason: "diff too large to show" });
    } else if (selected.length >= maxFiles) {
      skipped.push({ filename: file.filename, reason: `over the ${maxFiles}-file limit` });
    } else {
      selected.push(file);
    }
  }
  return { selected, skipped };
}

/** Counts **High**, **Medium** and **Low** tags in a review. */
export function countSeverities(text) {
  const counts = {};
  for (const level of SEVERITIES) {
    counts[level] = text.match(new RegExp(`\\*\\*${level}\\*\\*`, "g"))?.length ?? 0;
  }
  return counts;
}

function formatCounts(counts) {
  const parts = SEVERITIES.filter((level) => counts[level] > 0).map(
    (level) => `${counts[level]} ${level.toLowerCase()}`,
  );
  return parts.length ? parts.join(" · ") : "no issues";
}

/**
 * The single PR comment PerfLens keeps up to date.
 * results: [{ filename, review }] or [{ filename, error }]
 * skipped: [{ filename, reason }]
 */
export function buildComment({ results, skipped, sha }) {
  const total = { High: 0, Medium: 0, Low: 0 };
  const sections = [];

  for (const result of results) {
    if (result.error) {
      sections.push(`### \`${result.filename}\`\n\nNot reviewed: ${result.error}`);
      continue;
    }
    const counts = countSeverities(result.review);
    for (const level of SEVERITIES) total[level] += counts[level];
    sections.push(`### \`${result.filename}\` · ${formatCounts(counts)}\n\n${result.review.trim()}`);
  }

  const reviewed = results.filter((r) => !r.error).length;
  const fileWord = reviewed === 1 ? "file" : "files";
  const header = [
    COMMENT_MARKER,
    "## PerfLens performance review",
    "",
    `Reviewed ${reviewed} React ${fileWord} at \`${sha.slice(0, 7)}\` · ${formatCounts(total)}`,
  ].join("\n");

  const footer = skipped.length
    ? `\n\n<details><summary>Skipped ${skipped.length} ${skipped.length === 1 ? "file" : "files"}</summary>\n\n${skipped
        .map((s) => `- \`${s.filename}\`: ${s.reason}`)
        .join("\n")}\n\n</details>`
    : "";

  let body = `${header}\n\n${sections.join("\n\n")}${footer}`;
  if (body.length > MAX_COMMENT_CHARS) {
    body = `${body.slice(0, MAX_COMMENT_CHARS)}\n\n_Review cut short: it was longer than a GitHub comment allows._`;
  }
  return body;
}
