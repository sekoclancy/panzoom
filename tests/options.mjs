/*
  Checks panzoom's option errors: renders each page in options/*.qmd with
  `quarto render <page>.qmd --to html` and compares what panzoom reports
  with the page's `expect-errors:` list, line by line and in order (the
  "property name ...", "Field ..." and "ℹ ..." lines Quarto's own YAML
  errors also have). A page that expects errors must fail to render; one
  with `expect-errors: []` must render with none.

    valid.qmd          every option with a valid value
    document.qmd       mistakes in the document's panzoom: map
    top-level.qmd      a panzoom: value that isn't true, false, auto or a map
    cells-r.qmd        mistakes in knitr cells' #| panzoom:, and a div's panzoom=
    cells-python.qmd   the same in Jupyter cells
    keys.qmd           mistakes in keys:
    header.qmd         `--`, quotes and other characters that markdown changes,
                       in the page's options
    keys-defaults.qmd  a key that is the default of an action left out
    aliases.qmd        British spellings (panel-colour) and brand colors,
                       which render
    descriptions-r.qmd, descriptions-python.qmd
                       descriptions with quotes, commas, braces, and text
                       like `, "hint":`, which must come through whole,
                       and with dollar signs and equations over several
                       lines
    descriptions-math-r.qmd, descriptions-math-python.qmd
                       TeX commands that start with n (\norm, \nu), and lines
                       that start with letters which would make one after \n
    filter-before-r.qmd, filter-before-python.qmd,
    filter-after-r.qmd, filter-after-python.qmd
                       another filter (_upper.lua), listed before or after
                       panzoom, which must reach the descriptions either way
    unreadable.qmd     another filter (_unreadable.lua) that makes a cell with
                       options panzoom can't read
    annotations-r.qmd  a description on a cell with code annotations, which
                       must keep working
    nopanzoom-figure.qmd
                       a labeled `.nopanzoom` figure in a `.panzoom` div
    nested-group.qmd   a `.panzoom` div and a tabset with a group, in a div with
                       another
    linked-image.qmd   an image with a link in a `.panzoom` div, with
                       lightbox on, which must keep the link
    rotated-photos.qmd JPEGs that their EXIF data turns on their side (in
                       both byte orders, and after 64 KB of other data) or
                       upside down, or that turns only their thumbnail, which
                       must keep the place of the photo as shown
    toolbar-buttons.qmd, toolbar-names.qmd
                       toolbar-buttons: without `help`, which renders with a
                       warning, and with names it doesn't know
  A page can also list `expect-warnings:`, the warnings about
  toolbar-buttons, and `expect-descriptions:`, the text of each description
  in the rendered page, in order (Quarto's curly quotes included).
  `expect-html:` and `expect-no-html:` list text the rendered page must and
  must not have in its HTML.

  options/_extensions is a symlink to the repo's _extensions/, as for
  standalone/. Usage, from tests/: node options.mjs
*/
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.join(HERE, "options");
const PAGES = fs
  .readdirSync(DIR)
  .filter((f) => f.endsWith(".qmd"))
  .sort();
// The Python page uses the repo's venv, as the site does (_environment).
const PYTHON = path.join(HERE, "..", ".venv", "bin", "python");
const env = fs.existsSync(PYTHON)
  ? { ...process.env, QUARTO_PYTHON: PYTHON }
  : process.env;

// A list in the page's header, such as `expect-errors:`: YAML strings,
// single-quoted ('' is a quote) or double-quoted (backslash escapes, as in
// JSON), as panache writes them.
function expected(page, key = "expect-errors") {
  const head =
    fs.readFileSync(path.join(DIR, page), "utf8").split(/^---$/m)[1] || "";
  const m = new RegExp(`^${key}:(.*)$`, "m").exec(head);
  if (!m) return null;
  if (m[1].trim() === "[]") return [];
  const rest = head.slice(m.index + m[0].length).split("\n");
  const lines = [];
  for (const l of rest.slice(1)) {
    const single = /^\s+- '(.*)'\s*$/.exec(l);
    const double = /^\s+- (".*")\s*$/.exec(l);
    if (single) lines.push(single[1].replace(/''/g, "'"));
    else if (double) lines.push(JSON.parse(double[1]));
    else break;
  }
  return lines;
}

function render(page) {
  return new Promise((resolve) => {
    const p = spawn("quarto", ["render", page, "--to", "html"], {
      cwd: DIR,
      env,
    });
    let log = "";
    p.stdout.on("data", (d) => (log += d));
    p.stderr.on("data", (d) => (log += d));
    p.on("close", (code) =>
      resolve({ page, code, log: stripVTControlCharacters(log) }),
    );
  });
}

let failed = 0;

// The default keys, and which of them give way to a page's own, are written
// twice: in the filter, which checks a page's keys, and in the viewer.
{
  const EXT = path.join(HERE, "..", "_extensions", "sekoclancy", "panzoom");
  const lua = fs.readFileSync(path.join(EXT, "panzoom.lua"), "utf8");
  const js = fs.readFileSync(path.join(EXT, "panzoom.js"), "utf8");
  const words = (s) => [...s.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const table = (text, start, end, row) =>
    [...text.split(start)[1].split(end)[0].matchAll(row)]
      .map((m) => `${m[1]}: ${words(m[2]).join(" ")}`)
      .sort();
  const inLua = [
    ...table(
      lua,
      "local DEFAULT_KEYS = {",
      "\n}",
      /\["([\w-]+)"\] = \{(.*)\}/g,
    ),
    ...words(lua.split("local YIELDS = {")[1].split("}")[0]).sort(),
  ];
  const inJs = [
    ...table(js, "const KEYS = {", "\n  };", /"?([\w-]+)"?: \[(.*)\]/g),
    ...words(js.split("const YIELDS = [")[1].split("]")[0]).sort(),
  ];
  const same = inLua.length > 10 && inLua.join("|") === inJs.join("|");
  if (!same) failed++;
  console.log(
    same
      ? "default keys: the same in panzoom.lua and panzoom.js"
      : `default keys: DIFFERENT, ${inLua.join(", ")} and ${inJs.join(", ")}`,
  );
}

for (const { page, code, log } of await Promise.all(PAGES.map(render))) {
  const want = expected(page);
  if (want === null) {
    failed++;
    console.log(`${page}: NO expect-errors LIST`);
    continue;
  }
  const got = log
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => /^(property name |Field "|ℹ )/.test(l));
  const problems = [];
  if (want.length === 0 && code !== 0)
    problems.push(`render failed (exit ${code})`);
  if (want.length > 0 && code === 0)
    problems.push("rendered, but should have failed");
  for (let i = 0; i < Math.max(want.length, got.length); i++) {
    if (want[i] !== got[i])
      problems.push(
        `line ${i + 1}: expected ${want[i] === undefined ? "nothing" : `"${want[i]}"`}, got ${got[i] === undefined ? "nothing" : `"${got[i]}"`}`,
      );
  }
  const warned = log
    .split("\n")
    .map((l) => /panzoom: (toolbar-buttons .*)/.exec(l)?.[1])
    .filter(Boolean)
    .join("\n");
  const warnings = (expected(page, "expect-warnings") || []).join("\n");
  if (warned !== warnings)
    problems.push(`expected warnings "${warnings}", got "${warned}"`);
  const descs = expected(page, "expect-descriptions");
  const html =
    code === 0
      ? fs.readFileSync(path.join(DIR, page.replace(/\.qmd$/, ".html")), "utf8")
      : "";
  if (code === 0) {
    for (const t of expected(page, "expect-html") || [])
      if (!html.includes(t)) problems.push(`not in the page: ${t}`);
    for (const t of expected(page, "expect-no-html") || [])
      if (html.includes(t)) problems.push(`in the page: ${t}`);
  }
  if (descs && code === 0) {
    const text = (h) =>
      h
        .replace(/<[^>]+>/g, "")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&")
        .replace(/\s+/g, " ")
        .trim();
    const shown = [
      ...html.matchAll(/<div[^>]*class="panzoom-desc"[^>]*>([\s\S]*?)<\/div>/g),
    ].map((m) => text(m[1]));
    for (let i = 0; i < Math.max(descs.length, shown.length); i++) {
      if (descs[i] !== shown[i])
        problems.push(
          `description ${i + 1}: expected ${descs[i] === undefined ? "nothing" : `"${descs[i]}"`}, got ${shown[i] === undefined ? "nothing" : `"${shown[i]}"`}`,
        );
    }
  }
  if (problems.length) {
    failed++;
    console.log(`${page}: FAILED\n  ${problems.join("\n  ")}`);
    // Stopped by something else than the mistakes in the page: show what.
    if (code !== 0 && !want.some((l) => got.includes(l))) console.log(log);
  } else {
    console.log(
      `${page}: ${want.length ? `${((n) => `${n} error${n === 1 ? "" : "s"}`)(got.filter((l) => !l.startsWith("ℹ")).length)} reported, as expected; render stopped` : "rendered, no errors"}`,
    );
  }
}
if (failed) process.exit(1);
