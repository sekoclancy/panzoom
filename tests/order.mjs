/*
  Checks the order of `#|` cell options in every .qmd of the repo, so the
  examples read alike: the option being demonstrated (panzoom, lightbox,
  classes) on the first line, then the label, how the cell runs, the figure
  settings, the layout, and the alt text and captions last. Markdown
  examples written as ```{{r}} count as cells too, and so do the options
  of ```show-source and ```source blocks. A key with continuation
  lines (a nested map, a >- block, a list) counts as one option.

  Also checks the markdown examples (```show-source and ```source blocks,
  _filters/show-source.lua): a page with any lists the filter under
  `filters:`, at pre-ast, before panzoom, and no fence names a marker as a
  class, which the filter would not see. browser.mjs checks the rendered
  blocks.

  Reads the sources, so no render is needed. Usage, from tests/:
    npm run order
*/
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { markerBlocks, markerClasses } from "./show-source.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const ORDER = `panzoom lightbox classes
  label lst-label echo code-fold code-summary code-overflow code-line-numbers
  include output error cache
  fig-width fig-height fig-dpi dev dev.args fig-ext
  out-width fig-align fig-link fig-show animation.hook interval
  renderings column layout layout-ncol layout-nrow
  fig-alt fig-cap fig-subcap fig-cap-location lst-cap`.split(/\s+/);
const RANK = new Map(ORDER.map((k, i) => [k, i]));
const KEY = /^#\|\s?([A-Za-z][\w.-]*):/;
const FENCE = /^```+(\{\{?(r|python)|[ \t]*(show-source|source)\s*$)/;

const files = execFileSync("git", ["ls-files", "*.qmd"], {
  cwd: ROOT,
  encoding: "utf8",
})
  .split("\n")
  .filter(Boolean);
let failed = 0;
let examples = 0;
for (const file of files) {
  const source = fs.readFileSync(path.join(ROOT, file), "utf8");
  const lines = source.split("\n");
  for (const line of markerClasses(source)) {
    console.log(`${file}:${line}: marker as a class: write \`\`\`show-source`);
    failed++;
  }
  if (markerBlocks(source).length) {
    examples++;
    // The YAML header, as lines: the filter entry, then `at: pre-ast`, and
    // panzoom after them.
    const end = lines[0] === "---" ? lines.indexOf("---", 1) : -1;
    const header = lines.slice(1, end);
    const at = header.findIndex((l) =>
      /^\s*- path: \S*show-source\.lua\s*$/.test(l),
    );
    const pz = header.findIndex((l) => /^\s*- panzoom\s*$/.test(l));
    if (
      at < 0 ||
      !/^\s+at: pre-ast\s*$/.test(header[at + 1] || "") ||
      (pz >= 0 && pz < at)
    ) {
      console.log(
        `${file}: markdown examples need show-source.lua first under filters:, at pre-ast`,
      );
      failed++;
    }
  }
  for (let i = 0; i < lines.length; i++) {
    if (!FENCE.test(lines[i])) continue;
    const start = i + 2;
    const keys = [];
    while (lines[i + 1]?.startsWith("#|")) {
      const m = lines[++i].match(KEY);
      if (m) keys.push(m[1]);
    }
    const unknown = keys.filter((k) => !RANK.has(k));
    const ranks = keys.map((k) => RANK.get(k));
    if (unknown.length) {
      console.log(
        `${file}:${start}: not in the order list: ${unknown.join(", ")}`,
      );
      failed++;
    } else if (ranks.some((r, j) => j && r < ranks[j - 1])) {
      const want = [...keys].sort((a, b) => RANK.get(a) - RANK.get(b));
      console.log(
        `${file}:${start}: ${keys.join(", ")}\n  expected ${want.join(", ")}`,
      );
      failed++;
    }
  }
}
console.log(
  failed
    ? `${failed} problems`
    : `option order ok (${files.length} files), show-source setup ok (${examples} pages)`,
);
if (failed) process.exitCode = 1;
