/*
  Test options in every place they can be set, with values of three kinds:
  plain ones (each allowed word), text with characters that Quarto or Pandoc
  could change on the way (`--`, quotes, `$`, `_`, backslashes), and one that
  is wrong. The first two must reach the page as written, and the wrong one must
  be reported. Prints what is covered as a table: values checked, by option and
  place ("." where the option can't be set).

  The names of the options come from panzoom.lua: one without values below
  fails. The pages are written to results/everywhere/ and rendered there. The words
  of the errors are checked by options.mjs, what the options do by the others.

  Usage, from tests/:
    npm run everywhere
*/
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..");
const EXT = path.join(ROOT, "_extensions", "sekoclancy", "panzoom");
const DIR = path.join(HERE, "results", "everywhere");
const PYTHON = path.join(ROOT, ".venv", "bin", "python");
const env = fs.existsSync(PYTHON)
  ? { ...process.env, QUARTO_PYTHON: PYTHON }
  : process.env;

const POSITIONS = ["bottom", "top", "left", "right"];
const COLORS = {
  plain: ["#9cf", "navy", "rgb(230, 230, 230)"],
  odd: [
    "var(--my_color-x)",
    "color-mix(in srgb, var(--a) 50%, #fff)",
    "hsl(from var(--c) h s l / 50%)",
  ],
  wrong: "red; } body {",
};
// `page`: the option's name in window.PANZOOM_OPTIONS. `header`: more values
// for the page's header only. A value can be [value, what the page shows].
const VALUES = {
  match: { plain: ["auto"], wrong: "all" },
  "max-zoom": { plain: [6, 2.5], wrong: "lots", page: "maxZoom" },
  hint: {
    plain: [false, "hide", ["show", "show"], true],
    wrong: "maybe",
    page: "hint",
  },
  caption: { plain: [true, false], wrong: "maybe", page: "caption" },
  loop: { plain: [true, false], wrong: "maybe", page: "loop" },
  fit: {
    plain: ["auto", "contain", "height", "width"],
    wrong: "sideways",
    page: "fit",
  },
  "desc-position": { plain: POSITIONS, wrong: "middle", page: "descPosition" },
  toolbar: {
    plain: [
      "bottom-right",
      "bottom-left",
      "bottom",
      "top-right",
      "top-left",
      "top",
      "none",
    ],
    wrong: "middle",
    page: "toolbar",
  },
  "toolbar-buttons": {
    plain: [
      ["zoom", "reset", "rotate", "flip", "help"],
      ["caption", "hint", "help", "link", "full-screen"],
    ].map((v) => [v, v]),
    wrong: ["zooom"],
    page: "toolbarButtons",
  },
  keys: {
    plain: [
      [
        { caption: "k", hint: false },
        { caption: ["k"], hint: false },
      ],
    ],
    odd: ["'\"", "~$", "_*", "^@", "#<", "&|", "`\\"].map(([a, b]) => [
      { caption: a, hint: [b] },
      { caption: [a], hint: [b] },
    ]),
    wrong: { caption: "Tab" },
    page: "keys",
  },
  "css-class": {
    plain: ["mine", "one two"],
    odd: ["my--class it's_a_b", "a---b __c"],
    wrong: false,
    page: "cssClass",
  },
  group: {
    plain: ["walks", "two words"],
    odd: ['g--1 "q" it\'s', "$x$ \\nu *b* _c_", "a...b <i> &amp; é"],
    wrong: false,
  },
  description: {
    plain: ["A plain one."],
    odd: [
      ['It\'s "so" -- $\\norm{x}$', "It’s “so” – \\(\\norm{x}\\)"],
      ["Line\n\n$\\nu$ and $5", "Line \\(\\nu\\) and $5"],
    ],
    wrong: false,
  },
  "panel-color": COLORS,
  "panel-background": COLORS,
  backdrop: COLORS,
  "link-color": COLORS,
};
const VARIABLE = {
  "panel-color": "--panzoom-panel-fg",
  "panel-background": "--panzoom-panel-bg",
  backdrop: "--panzoom-backdrop",
  "link-color": "--panzoom-link",
};

let failed = 0;
function fail(text) {
  failed++;
  console.log(`FAILED ${text}`);
}

// The options panzoom.lua takes in each place.
const lua = fs.readFileSync(path.join(EXT, "panzoom.lua"), "utf8");
const names = (table) =>
  [
    ...lua
      .split(`local ${table} = {`)[1]
      .split("\n}")[0]
      .matchAll(/^ {2}(?:\["|\{ ")([\w-]+)"/gm),
  ].map((m) => m[1]);
const colors = names("COLORS"),
  style = ["css-class", ...colors],
  OPTIONS = {
    header: [...names("DOCUMENT_OPTIONS"), ...colors],
    r: [...names("CELL_OPTIONS"), ...style],
    python: [...names("CELL_OPTIONS"), ...style],
    image: [
      "desc-position",
      "toolbar",
      "hint",
      "group",
      "description",
      ...style,
    ],
    div: ["group"],
  };
for (const name of new Set(Object.values(OPTIONS).flat()))
  if (!VALUES[name]) fail(`${name}: no values in everywhere.mjs`);
for (const name in VALUES)
  if (!Object.values(OPTIONS).flat().includes(name))
    fail(`${name}: not an option in panzoom.lua`);

// Round `i` sets every option of a place at once, each to its value `i` (or its
// last), so a few cells or pages hold them all.
const all = (name) => [
  ...(VALUES[name].plain || []),
  ...(VALUES[name].odd || []),
];
const rounds = (place) =>
  Math.max(...OPTIONS[place].map((name) => all(name).length));
const pair = (v) => (Array.isArray(v) ? v : [v, v]);
const pick = (name, i) =>
  i === "wrong"
    ? VALUES[name].wrong
    : pair(all(name)[Math.min(i, all(name).length - 1)])[0];
const setting = (place, i) =>
  OPTIONS[place].map((name) => [name, pick(name, i)]);

// JSON is YAML too.
const yaml = (list, before) =>
  list.map(([k, v]) => `${before}${k}: ${JSON.stringify(v)}\n`).join("");
// Attributes can't have a blank line, and `&amp;` in them is `&`.
const attributes = (list) =>
  list
    .map(
      ([k, v]) =>
        `${k}="${String(v)
          .replace(/\s+/g, " ")
          .replace(/&/g, "&amp;")
          .replace(/([\\"])/g, "\\$1")}"`,
    )
    .join(" ");
// An image's attributes are text, so these can't be wrong on one.
const ANY_TEXT = ["group", "description", "css-class"];
const CODE = {
  r: "plot(1)",
  python: "import matplotlib.pyplot as plt\n\nplt.plot([1, 2]);",
};
const WRITE = {
  header: () => "![](x.png)\n",
  r: (i) =>
    `\`\`\`{r}\n#| panzoom:\n${yaml(setting("r", i), "#|   ")}${CODE.r}\n\`\`\`\n`,
  python: (i) =>
    `\`\`\`{python}\n#| panzoom:\n${yaml(setting("python", i), "#|   ")}${CODE.python}\n\`\`\`\n`,
  image: (i) =>
    `![](x.png){.panzoom ${attributes(setting("image", i).filter(([k]) => i !== "wrong" || !ANY_TEXT.includes(k)))}}\n`,
  div: (i) =>
    `::: {.panzoom ${attributes(setting("div", i))}}\n![](x.png)\n:::\n`,
};

const pages = [];
const page = (name, place, list) => {
  const wrong = list[0] === "wrong";
  const head =
    place === "header"
      ? `panzoom:\n${yaml(setting("header", list[0]), "  ")}`
      : "";
  const kernel = place === "python" ? "jupyter: python3\n" : "";
  fs.writeFileSync(
    path.join(DIR, `${name}.qmd`),
    `---\ntitle: ${name}\nformat: html\nfilters: [panzoom]\n${kernel}${head}---\n\n${list.map(WRITE[place]).join("\n")}`,
  );
  pages.push({ name, place, list, wrong });
};
fs.rmSync(DIR, { recursive: true, force: true });
fs.mkdirSync(DIR, { recursive: true });
fs.symlinkSync(path.join(ROOT, "_extensions"), path.join(DIR, "_extensions"));
fs.writeFileSync(
  path.join(DIR, ".Rprofile"),
  'source("../../../.Rprofile", chdir = TRUE)\n',
);
fs.writeFileSync(
  path.join(DIR, "x.png"),
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  ),
);
for (const place in OPTIONS) {
  const list = [...Array(rounds(place)).keys()];
  if (place === "header")
    for (const i of list) page(`header-${i}`, "header", [i]);
  else page(place, place, list);
  if (place !== "div") page(`${place}-wrong`, place, ["wrong"]);
}

const render = (p) =>
  new Promise((resolve) => {
    const child = spawn("quarto", ["render", `${p.name}.qmd`], {
      cwd: DIR,
      env,
    });
    let log = "";
    child.stdout.on("data", (d) => (log += d));
    child.stderr.on("data", (d) => (log += d));
    child.on("close", (code) => resolve({ ...p, code, log }));
  });

const unescaped = (html) =>
  html
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
const text = (html) =>
  unescaped(html.replace(/<[^>]+>/g, ""))
    .replace(/\s+/g, " ")
    .trim();
const counts = {}; // "option place" -> values checked
const count = (name, place) => {
  counts[`${name} ${place}`] = (counts[`${name} ${place}`] || 0) + 1;
};
const compare = (where, name, place, want, got) => {
  const [a, b] = [want, got].map((v) => JSON.stringify(v));
  if (a === b) count(name, place);
  else fail(`${where}, ${name}: expected ${a}, got ${b}`);
};

for (const p of await Promise.all(pages.map(render))) {
  if (p.wrong) {
    if (p.code === 0) fail(`${p.name}: rendered, with wrong values`);
    // The names in the lines "Field "x" has ..." and "... location panzoom:x".
    for (const name of OPTIONS[p.place]) {
      if (p.place === "image" && ANY_TEXT.includes(name)) continue;
      const said = new RegExp(`location (panzoom:)?${name}[:,. ]`).test(p.log);
      if (said) count(name, p.place);
      else fail(`${p.name}: ${name} not reported`);
    }
    continue;
  }
  if (p.code !== 0) {
    fail(`${p.name}: the render failed\n${p.log}`);
    continue;
  }
  const html = fs.readFileSync(path.join(DIR, `${p.name}.html`), "utf8");
  const images = [...html.matchAll(/<img\b(?:"[^"]*"|[^">])*>/g)].map((m) =>
    Object.fromEntries(
      [...m[0].matchAll(/([\w-]+)="([^"]*)"/g)].map((a) => [
        a[1],
        unescaped(a[2]),
      ]),
    ),
  );
  if (p.place === "header") {
    const o = JSON.parse(/PANZOOM_OPTIONS = (.*?);<\/script>/.exec(html)[1]);
    const css =
      /<style>\.panzoom-overlay \{(.*?)\}<\/style>/.exec(html)?.[1] || "";
    for (const name of OPTIONS.header) {
      const list = all(name),
        want = pair(list[Math.min(p.list[0], list.length - 1)])[1];
      if (p.list[0] >= list.length) continue;
      if (name === "match")
        compare(
          p.name,
          name,
          "header",
          true,
          /\bpanzoom\b/.test(images[0].class),
        );
      else if (VARIABLE[name])
        compare(
          p.name,
          name,
          "header",
          want,
          new RegExp(` ${VARIABLE[name]}: (.*?);`).exec(` ${css}`)?.[1],
        );
      else
        compare(
          p.name,
          name,
          "header",
          name === "hint" && want === "show" ? true : want,
          o[VALUES[name].page],
        );
    }
    continue;
  }
  if (images.length !== p.list.length)
    fail(`${p.name}: ${images.length} images for ${p.list.length} rounds`);
  for (const i of p.list)
    for (const name of OPTIONS[p.place]) {
      if (i >= all(name).length) continue;
      const want = String(pair(all(name)[i])[1]);
      let got = images[i]?.[`data-panzoom-${name}`];
      if (name === "group") got ??= images[i]?.["data-group"];
      if (name === "description") {
        const id = images[i]?.["data-panzoom-desc"];
        got = text(
          new RegExp(`<div id="${id}"[^>]*>([\\s\\S]*?)</div>`).exec(
            html,
          )?.[1] || "",
        );
      }
      compare(`${p.name}, round ${i + 1}`, name, p.place, want, got);
    }
}

const places = Object.keys(OPTIONS);
console.log(["".padEnd(18), ...places.map((x) => x.padStart(7))].join(""));
for (const name in VALUES)
  console.log(
    [
      name.padEnd(18),
      ...places.map((x) =>
        String(
          OPTIONS[x].includes(name) ? counts[`${name} ${x}`] || 0 : ".",
        ).padStart(7),
      ),
    ].join(""),
  );
console.log(failed ? `everywhere: ${failed} FAILED` : "everywhere ok");
if (failed) process.exitCode = 1;
