/*
  Text contrast checks for the test site, in light and dark mode.

  Opens each rendered page in headless Chrome, once per color scheme
  (Quarto's toggle, set through its localStorage key before the page
  loads), and measures the WCAG contrast ratio of every visible piece of
  text in the page content and, with the first marked image opened, in
  the viewer and its list of all controls: the text color against the
  background behind it, found by stacking the background colors of the
  element and its ancestors (alpha included). Text below 4.5:1 (3:1 for
  large text: 24 px, or 18.66 px bold) is reported, grouped by element
  and colors.

  The viewer must also follow the page's theme, as Quarto's lightbox
  does: its caption band takes the page's background and text colors
  (`theme ok`; `THEME FAILED` names the colors that differ).

  The list has a gradient over its background color, for the shadows at its
  ends, so axe can't tell its contrast (panel.mjs); here it is measured against
  that color.

  Not measured: text over images or other gradients, typeset math (MathJax,
  KaTeX), and Quarto's page chrome (navbar, sidebar, footer).

  Usage: render first, then from tests/:
    npm run contrast                                  # the front page, Reference, Changelog, the examples, U, and V
    node contrast.mjs ../docs/examples/h-wide-and-tall-r.html ...
*/
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const SITE = path.join(ROOT, "docs");
const CHROME =
  process.env.CHROME ||
  path.join(
    os.homedir(),
    ".local/share/quarto/chrome-headless-shell/chrome-headless-shell-linux64/chrome-headless-shell",
  );
// The .html files in `dir`, or `dir` itself when it is missing, so the check
// that every page exists asks to render first instead of failing here.
const htmlIn = (dir) =>
  fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter((f) => f.endsWith(".html"))
        .map((f) => path.join(dir, f))
    : [dir];
const PAGES =
  process.argv.length > 2
    ? process.argv.slice(2).map((p) => path.resolve(p))
    : [
        path.join(SITE, "index.html"),
        path.join(SITE, "reference.html"),
        path.join(SITE, "changelog.html"),
        ...htmlIn(path.join(SITE, "examples")),
        // The Formats pages; the slides they frame are checked by formats.mjs.
        path.join(SITE, "formats", "u-revealjs-r.html"),
        path.join(SITE, "formats", "v-dashboard-r.html"),
      ];

// Minimal static file server for the rendered site, as in browser.mjs.
const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};
function serve(root) {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    if (p.endsWith("/")) p += "index.html";
    const f = path.join(root, p);
    if (
      !f.startsWith(root + path.sep) ||
      !fs.existsSync(f) ||
      !fs.statSync(f).isFile()
    ) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, {
      "Content-Type": TYPES[path.extname(f)] || "application/octet-stream",
    });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve(server)),
  );
}

// Runs in the page: low-contrast text under `root`, grouped.
function measure(rootSelector) {
  // rgb()/rgba() in 0-255, or color(srgb r g b / a) in 0-1 (what color-mix() computes to).
  const parse = (s) => {
    const v = (s.match(/[\d.]+/g) || [0, 0, 0, 0]).map(Number);
    const k = s.startsWith("color(") ? 255 : 1;
    return { c: v.slice(0, 3).map((x) => x * k), a: v.length > 3 ? v[3] : 1 };
  };
  const over = (top, bottom) =>
    bottom.map((x, i) => x * (1 - top.a) + top.c[i] * top.a);
  const lum = (rgb) => {
    const f = (v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
  };
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const background = (el) => {
    const chain = [];
    for (let e = el; e; e = e.parentElement) chain.unshift(e);
    let bg = [255, 255, 255];
    for (const e of chain)
      bg = over(parse(getComputedStyle(e).backgroundColor), bg);
    return bg;
  };
  const name = (el) =>
    el.tagName.toLowerCase() +
    [...el.classList]
      .slice(0, 2)
      .map((c) => `.${c}`)
      .join("") +
    (el.parentElement
      ? ` in ${el.parentElement.tagName.toLowerCase()}${[
          ...el.parentElement.classList,
        ]
          .slice(0, 1)
          .map((c) => `.${c}`)
          .join("")}`
      : "");
  const groups = new Map();
  let checked = 0;
  for (const root of document.querySelectorAll(rootSelector)) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent.trim();
      const el = n.parentElement;
      if (
        !text ||
        !el ||
        el.closest(
          "mjx-container, .katex, math, svg, script, style, noscript, [hidden], .panzoom-desc",
        )
      )
        continue;
      const cs = getComputedStyle(el);
      if (
        cs.visibility === "hidden" ||
        cs.display === "none" ||
        !el.getClientRects().length
      )
        continue;
      checked++;
      const color = parse(cs.color);
      const bg = background(el);
      const r = ratio(over(color, bg), bg);
      const size = parseFloat(cs.fontSize),
        bold = parseInt(cs.fontWeight, 10) >= 700;
      const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
      if (r >= need) continue;
      const key = `${name(el)}: ${cs.color} on rgb(${bg.map(Math.round).join(", ")})`;
      const g = groups.get(key) || {
        key,
        ratio: r,
        need,
        count: 0,
        sample: text.slice(0, 40),
      };
      g.count++;
      g.ratio = Math.min(g.ratio, r);
      groups.set(key, g);
    }
  }
  return { checked, low: [...groups.values()] };
}

async function checkPage(browser, base, file, dark) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  await page.evaluateOnNewDocument((d) => {
    try {
      localStorage.setItem("quarto-color-scheme", d ? "alternate" : "default");
    } catch {}
  }, dark);
  const res = await page.goto(
    base + path.relative(SITE, file).split(path.sep).join("/"),
    { waitUntil: "networkidle0" },
  );
  if (!res?.ok()) throw new Error(`${file}: HTTP ${res?.status()}`);
  const scheme = await page.evaluate(() =>
    document.body.classList.contains("quarto-dark") ? "dark" : "light",
  );
  // The page content: <main>, or on a dashboard, which has none, the element
  // with its role.
  const root = await page.evaluate(() =>
    document.querySelector("main") ? "main" : '[role="main"]',
  );
  const main = await page.evaluate(measure, root);
  const found = main.low.map((g) => ({ ...g, where: "page" }));
  const checked = { page: main.checked, viewer: 0, list: null };
  let theme = null;
  // null: no image to open on this page.
  let opened = null;
  // The viewer, on the first image that opens it: not the rendering Quarto
  // hides in this color mode (`renderings: [light, dark]`).
  const hidden = scheme === "dark" ? ".light-content" : ".dark-content";
  const img = await page.$(`img.panzoom:not(.nopanzoom, ${hidden} img)`);
  if (img) {
    await img.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await img.click();
    opened = !!(await page
      .waitForSelector(".panzoom-overlay.open", { timeout: 5000 })
      .catch(() => null));
    if (opened) {
      const viewer = await page.evaluate(measure, ".panzoom-overlay.open");
      // The caption band in the page's colors (what the viewer shows over
      // the page, not the band's own declared value).
      theme = await page.evaluate(() => {
        // Pages that restyle the viewer (panzoom's color options, or their own
        // --panzoom-* rules) are not expected to follow the theme.
        const restyled = [...document.styleSheets].some((sheet) => {
          try {
            return [...sheet.cssRules].some(
              (r) =>
                r.selectorText &&
                // The defaults of the viewer, and the gallery panel, which passes
                // its own colors on.
                r.selectorText !== ":where(.panzoom-overlay)" &&
                r.selectorText !== ".panzoom-gallery" &&
                [...(r.style || [])].some((p) => p.startsWith("--panzoom-")),
            );
          } catch {
            return false;
          }
        });
        if (restyled) return "restyled";
        const cs = (sel) => getComputedStyle(document.querySelector(sel));
        const body = cs("body"),
          band = cs(".panzoom-overlay.open .panzoom-panel");
        const cap = cs(".panzoom-overlay.open .panzoom-caption");
        const diffs = [];
        if (band.backgroundColor !== body.backgroundColor)
          diffs.push(
            `band ${band.backgroundColor}, page ${body.backgroundColor}`,
          );
        if (cap.color !== body.color)
          diffs.push(`caption ${cap.color}, page text ${body.color}`);
        return diffs;
      });
      checked.viewer = viewer.checked;
      found.push(...viewer.low.map((g) => ({ ...g, where: "viewer" })));
      // The list of all controls, where the toolbar has its button.
      const listed = await page.evaluate(() => {
        const button = document.querySelector(".panzoom-hint-toggle");
        if (!button.checkVisibility()) return false;
        button.click();
        return true;
      });
      if (listed) {
        const list = await page.evaluate(
          measure,
          ".panzoom-overlay.open .panzoom-sheet",
        );
        checked.list = list.checked;
        found.push(...list.low.map((g) => ({ ...g, where: "list" })));
      }
    }
  }
  await page.close();
  return {
    name: path.relative(ROOT, file),
    scheme,
    checked,
    found,
    theme,
    opened,
  };
}

// Every page must exist: a missing one would load the empty 404 page.
for (const file of PAGES) {
  if (!file.startsWith(SITE + path.sep) || !fs.existsSync(file)) {
    console.error(
      `${file} is not a file inside ${SITE}; render first (quarto render).`,
    );
    process.exit(1);
  }
}
const server = await serve(SITE);
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--no-sandbox", "--disable-gpu"],
});
// Waits on one page and turns a thrown error into a result, so a page that
// fails (an HTTP error, say) is reported with the rest and the browser still
// closes, instead of rejecting while an earlier page is awaited.
const settle = (file, run) =>
  run.catch((error) => ({ name: path.relative(ROOT, file), error }));
let failed = 0;
try {
  for (const dark of [false, true]) {
    const runs = PAGES.map((f) => settle(f, checkPage(browser, base, f, dark)));
    for (const run of runs) {
      const result = await run;
      if (result.error) {
        failed++;
        console.log(`${result.name}: ERROR ${result.error.message}`);
        continue;
      }
      const { name, scheme, checked, found, theme, opened } = result;
      // A page with no text measured was not checked at all.
      failed +=
        found.length +
        (Array.isArray(theme) && theme.length ? 1 : 0) +
        (opened === false ? 1 : 0) +
        (checked.page === 0 ? 1 : 0) +
        (checked.list === 0 ? 1 : 0);
      const themeNote =
        theme === null
          ? ""
          : theme === "restyled"
            ? ", theme n/a (restyled)"
            : theme.length
              ? `, THEME FAILED (${theme.join("; ")})`
              : ", theme ok";
      console.log(
        `${name} (${scheme}): ${checked.page ? `${checked.page} text runs on the page` : "NO TEXT CHECKED on the page"}, ${opened === false ? "VIEWER DID NOT OPEN" : `${checked.viewer} in the viewer`}${checked.list === null ? "" : checked.list ? `, ${checked.list} in the list` : ", NO TEXT CHECKED in the list"}${themeNote}, ` +
          (found.length ? `${found.length} LOW CONTRAST` : "ok"),
      );
      for (const g of found.sort((a, b) => a.ratio - b.ratio)) {
        console.log(
          `  ${g.where}: ${g.key}, ${g.ratio.toFixed(2)}:1 (needs ${g.need}), ${g.count}x, e.g. "${g.sample}"`,
        );
      }
    }
  }
} finally {
  await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
