import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COMMENT_MARKER,
  buildComment,
  countSeverities,
  formatRanges,
  numberLines,
  parseChangedRanges,
  selectFiles,
} from "./lib.mjs";

test("parseChangedRanges finds added lines across hunks", () => {
  const patch = [
    "@@ -1,4 +1,5 @@",
    " import a from 'a';",
    "-const x = 1;",
    "+const x = 2;",
    "+const y = 3;",
    " export default x;",
    " ",
    "@@ -20,3 +21,4 @@ function Foo() {",
    "   return (",
    "+    <div />",
    "   );",
    "\\ No newline at end of file",
  ].join("\n");
  assert.deepEqual(parseChangedRanges(patch), [
    { start: 2, end: 3 },
    { start: 22, end: 22 },
  ]);
});

test("parseChangedRanges handles a new file and an empty patch", () => {
  assert.deepEqual(parseChangedRanges("@@ -0,0 +1,3 @@\n+a\n+b\n+c"), [{ start: 1, end: 3 }]);
  assert.deepEqual(parseChangedRanges(undefined), []);
});

test("formatRanges", () => {
  assert.equal(formatRanges([{ start: 3, end: 5 }, { start: 12, end: 12 }]), "3-5, 12");
});

test("numberLines pads numbers and normalizes line endings", () => {
  const code = Array.from({ length: 10 }, (_, i) => `line${i + 1}`).join("\r\n");
  const out = numberLines(code).split("\n");
  assert.equal(out[0], " 1 | line1");
  assert.equal(out[9], "10 | line10");
});

test("selectFiles filters by extension, skips removed files and enforces the limit", () => {
  const files = [
    { filename: "src/A.tsx", status: "modified", patch: "@@" },
    { filename: "src/util.ts", status: "modified", patch: "@@" },
    { filename: "src/Old.jsx", status: "removed", patch: "@@" },
    { filename: "src/Huge.tsx", status: "modified" },
    { filename: "src/B.JSX", status: "added", patch: "@@" },
    { filename: "src/C.tsx", status: "added", patch: "@@" },
  ];
  const { selected, skipped } = selectFiles(files, { extensions: [".jsx", ".tsx"], maxFiles: 2 });
  assert.deepEqual(
    selected.map((f) => f.filename),
    ["src/A.tsx", "src/B.JSX"],
  );
  assert.deepEqual(skipped, [
    { filename: "src/Huge.tsx", reason: "diff too large to show" },
    { filename: "src/C.tsx", reason: "over the 2-file limit" },
  ]);
});

test("countSeverities", () => {
  const review = "1. **High** `L3` ...\n2. **High** `L9` ...\n3. **Low** `L20` ...";
  assert.deepEqual(countSeverities(review), { High: 2, Medium: 0, Low: 1 });
});

test("buildComment summarizes results, errors and skipped files", () => {
  const body = buildComment({
    sha: "abc1234def",
    results: [
      { filename: "src/A.tsx", review: "1. **High** `L4` effect runs every render." },
      { filename: "src/B.tsx", review: "No performance issues found." },
      { filename: "src/C.tsx", error: "file is over 20,000 characters" },
    ],
    skipped: [{ filename: "src/D.tsx", reason: "over the 10-file limit" }],
  });
  assert.ok(body.startsWith(COMMENT_MARKER));
  assert.match(body, /Reviewed 2 React files at `abc1234` · 1 high/);
  assert.match(body, /### `src\/A.tsx` · 1 high/);
  assert.match(body, /### `src\/B.tsx` · no issues/);
  assert.match(body, /### `src\/C.tsx`\n\nNot reviewed: file is over 20,000 characters/);
  assert.match(body, /Skipped 1 file<\/summary>/);
});

test("buildComment stays under GitHub's comment limit", () => {
  const body = buildComment({
    sha: "abc1234",
    results: [{ filename: "big.tsx", review: "x".repeat(100_000) }],
    skipped: [],
  });
  assert.ok(body.length < 65_536);
  assert.match(body, /Review cut short/);
});
