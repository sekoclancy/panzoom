/*
  Renders the standalone test pages, standalone/*.qmd, in place: each with
  `quarto render <page>.qmd --to html`, as a plain document with its
  options in its own YAML header.

  They aren't part of the website: standalone/ isn't in the project's
  `render:` list, so Quarto renders them without its layout. Quarto looks
  for the extension next to such a page, so standalone/_extensions is a
  symlink to the repo's _extensions/. Files starting with `_` are the
  shared page bodies the pages include.

    self-contained.qmd        embed-resources: true
    self-contained-math.qmd   ... plus self-contained-math: true (MathJax)
    self-contained-katex.qmd  ... with KaTeX
    self-contained-mathml.qmd ... with MathML
    self-contained-lightbox.qmd  self-contained.qmd with Quarto's lightbox
    math-<method>.qmd         each html-math-method
    switch-<value>.qmd        panzoom: true, auto or false
    css-class.qmd             css-class and the viewer's CSS variables
    desc-position.qmd         desc-position: document, image, gallery
    keys.qmd                  keys: rebound, added, and switched-off keys
    no-alt.qmd                an image with no alt text ("Open image")
    other-formats.qmd         also rendered to docx, epub, and gfm: no
                              warnings, and plain images in the gfm output

  Usage, from tests/:
    node standalone.mjs              # render
    node standalone.mjs --offline    # render with no network access (Linux:
                                     # in a new network namespace, `unshare -rn`)
  then check them with
    node browser.mjs standalone/*.html

  Quarto's warnings (for example a resource it couldn't fetch) are printed.
*/
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";

const DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "standalone",
);
const OFFLINE = process.argv.includes("--offline");
const PAGES = fs
  .readdirSync(DIR)
  .filter((f) => f.endsWith(".qmd") && !f.startsWith("_"))
  .sort();

if (OFFLINE && spawnSync("unshare", ["-rn", "true"]).status !== 0) {
  console.error(
    "--offline needs `unshare -rn` (Linux, with unprivileged user namespaces).",
  );
  process.exit(1);
}

// The command for a quarto call, in a namespace with no network with
// --offline.
const quarto = (args) =>
  OFFLINE ? ["unshare", ["-rn", "quarto", ...args]] : ["quarto", args];

// Each page has its own output and _files folder, so they render in parallel.
function render(page) {
  const [cmd, argv] = quarto(["render", page, "--to", "html"]);
  return new Promise((resolve) => {
    const p = spawn(cmd, argv, { cwd: DIR });
    let log = "";
    p.stdout.on("data", (d) => (log += d));
    p.stderr.on("data", (d) => (log += d));
    p.on("close", (code) => resolve({ page, code, log }));
  });
}

let failed = false;
for (const { page, code, log } of await Promise.all(PAGES.map(render))) {
  if (code !== 0) {
    failed = true;
    console.log(`${page}: RENDER FAILED (exit ${code})\n${log}`);
    continue;
  }
  const warnings = log
    .split("\n")
    .filter((l) => /WARN/.test(l))
    .map((l) => stripVTControlCharacters(l).trim());
  console.log(
    `${page}: rendered${OFFLINE ? " offline" : ""}, ${warnings.length} warnings` +
      warnings.map((w) => `\n  ${w}`).join(""),
  );
}
// Formats without JavaScript leave the images alone. All in one call, which
// takes a fifth of the time of one each. The files of an earlier run go first,
// so each one there is from this run.
const OTHER = "other-formats.qmd";
const FORMATS = { docx: "docx", epub: "epub", gfm: "md" };
const outputOf = (to) => path.join(DIR, `other-formats.${FORMATS[to]}`);
for (const to in FORMATS) fs.rmSync(outputOf(to), { force: true });
const r = spawnSync(
  ...quarto(["render", OTHER, "--to", Object.keys(FORMATS).join()]),
  { cwd: DIR, encoding: "utf8" },
);
const log = (r.stdout || "") + (r.stderr || "");
if (r.status !== 0 || /WARN|ERROR/.test(log)) {
  failed = true;
  console.log(`${OTHER}: FAILED (exit ${r.status})\n${log}`);
}
for (const to in FORMATS) {
  if (!fs.existsSync(outputOf(to))) {
    failed = true;
    console.log(`${OTHER} to ${to}: FAILED, no file`);
    continue;
  }
  if (to === "gfm") {
    const md = fs.readFileSync(outputOf(to), "utf8");
    const imgs = (md.match(/<img /g) || []).length;
    const ok =
      imgs === 3 && !/panzoom-link|panzoom\.js|PANZOOM_OPTIONS/.test(md);
    if (!ok) failed = true;
    console.log(
      `${OTHER} to ${to}: rendered, ${imgs} plain images${ok ? "" : ", FAILED"}`,
    );
  } else {
    console.log(`${OTHER} to ${to}: rendered`);
  }
}
if (failed) process.exit(1);
