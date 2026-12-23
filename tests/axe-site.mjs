/*
  Accessibility check of the whole site, for a release: reads the axe report
  Quarto puts on each page of `quarto render --profile axe` (_quarto-axe.yml:
  WCAG 2.2 AAA plus axe's best practices), in light and dark mode, and fails
  on any violation not named in EXCEPTIONS. An exception that matches nothing
  fails too, so the list stays current.

  axe only checks that an image has alt text. A figure whose alt text is just
  its caption again (Quarto copies the caption when there is no `fig-alt`)
  fails as "alt-repeats-caption": a screen reader reads the same sentence
  twice, and neither describes the image.

  The viewer only exists once an image is opened, so Quarto's report never
  covers it; a11y.mjs does.

  Usage, from the repo root:
    quarto render --profile axe
    (cd tests && npm run axe-site)
*/
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

// Violations that are not this site's to fix. `page` and `target` are
// patterns; `help` is axe's text for the rule, as the report shows it.
const EXCEPTIONS = [
  {
    why: "Quarto's collapsed callout header",
    page: /examples\/[pq]-/,
    help: "Elements must only use supported ARIA attributes",
    target: /\.collapsed$/,
  },
  {
    why: "reactable's table roles",
    page: /examples\/p-/,
    help: "Certain ARIA roles must contain particular children",
    target: /\.reactable/,
  },
  {
    why: "Quarto's code line number links in slides",
    page: /formats\/revealjs-slides/,
    help: "Elements must only use permitted ARIA attributes",
    target: /^a\[aria-label="\d+"\]$/,
  },
  {
    why: "Quarto's dashboard header inside a site",
    page: /formats\/v-dashboard/,
    help: "Banner landmark should not be contained in another landmark",
    target: /^#quarto-dashboard-header$/,
  },
  {
    why: "Quarto's dashboard header inside a site",
    page: /formats\/v-dashboard/,
    help: "Document should not have more than one banner landmark",
    target: /^#quarto-header$/,
  },
  {
    why: "Quarto's dashboard header inside a site",
    page: /formats\/v-dashboard/,
    help: "Landmarks should have a unique role or role/label/title (i.e. accessible name) combination",
    target: /^#quarto-header$/,
  },
  {
    why: "Quarto's dashboard header inside a site",
    page: /formats\/v-dashboard/,
    help: "Page should contain a level-one heading",
    target: /^html$/,
  },
];

// Slides have no light and dark mode, so they are checked once.
const ONE_SCHEME = /^formats\/revealjs-slides\.html$/;

const SITE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "_site-axe",
);
const CHROME =
  process.env.CHROME ||
  path.join(
    os.homedir(),
    ".local/share/quarto/chrome-headless-shell/chrome-headless-shell-linux64/chrome-headless-shell",
  );

if (!fs.existsSync(path.join(SITE, "index.html"))) {
  console.error(`No site in ${SITE}; run quarto render --profile axe first.`);
  process.exit(1);
}
const PAGES = fs
  .readdirSync(SITE, { recursive: true })
  .map((f) => f.split(path.sep).join("/"))
  .filter(
    (f) => f.endsWith(".html") && !/(^|\/)(site_libs|\w[\w-]*_files)\//.test(f),
  )
  .sort();

const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
};
// The site under /panzoom/, as on GitHub Pages: 404.html links to its files
// from there.
const BASE = "/panzoom/";
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  const f = path.join(SITE, p.slice(BASE.length));
  if (
    !p.startsWith(BASE) ||
    !f.startsWith(SITE + path.sep) ||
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
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}${BASE}`;

// The report's violations, one entry per element.
function readReport() {
  return [...document.querySelectorAll(".quarto-axe-violation-help")].flatMap(
    (help) =>
      [
        ...help.parentElement.querySelectorAll(
          ".quarto-axe-violation-selector",
        ),
      ].map((s) => ({ help: help.textContent, target: s.textContent })),
  );
}

// Figures in the page whose image's alt text is the caption again.
function altRepeatsCaption() {
  const norm = (t) =>
    (t || "").replace(/\s+/g, " ").trim().replace(/\.$/, "").toLowerCase();
  const hits = [];
  for (const fig of document.querySelectorAll("main figure")) {
    const img = fig.querySelector(
      ":scope > div > img, :scope > div > a > img, :scope > p > img, :scope > p > a > img, :scope > img",
    );
    const cap = fig.querySelector(":scope > figcaption");
    if (!img || !cap) continue;
    const alt = norm(img.getAttribute("alt"));
    if (alt && alt === norm(cap.textContent))
      hits.push({
        help: "alt-repeats-caption",
        target: img.getAttribute("src").split("/").pop(),
      });
  }
  return hits;
}

const used = new Set();

async function checkPage(browser, file, dark) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  await page.evaluateOnNewDocument((d) => {
    try {
      localStorage.setItem("quarto-color-scheme", d ? "alternate" : "default");
    } catch {}
  }, dark);
  const problems = [];
  let excepted = 0;
  const scheme = dark ? "dark" : "light";
  try {
    const res = await page.goto(base + file, { waitUntil: "load" });
    if (!res?.ok()) throw new Error(`HTTP ${res?.status()}`);
    // Quarto sets the attribute when the scan ends, even when it failed, so
    // the report itself is required too.
    await page.waitForSelector("body[data-quarto-axe-complete]", {
      timeout: 60000,
    });
    if (!(await page.$(".quarto-axe-report")))
      throw new Error("the scan ended without a report");
    const shown = await page.evaluate(() =>
      document.body.classList.contains("quarto-dark") ? "dark" : "light",
    );
    if (shown !== scheme) throw new Error(`shown in ${shown} mode`);
    const found = [
      ...(await page.evaluate(readReport)),
      ...(await page.evaluate(altRepeatsCaption)),
    ];
    for (const v of found) {
      const e = EXCEPTIONS.find(
        (x) =>
          x.page.test(file) && x.help === v.help && x.target.test(v.target),
      );
      if (e) {
        used.add(e);
        excepted++;
      } else problems.push(`${v.help}: ${v.target}`);
    }
  } catch (e) {
    problems.push(`NOT CHECKED: ${e.message}`);
  }
  await page.close();
  const status = problems.length ? `${problems.length} FAILED` : "ok";
  const text = [
    `${file} (${scheme}): ${status}${excepted ? `, ${excepted} excepted` : ""}`,
    ...problems.map((p) => `  ${p}`),
  ].join("\n");
  return { failed: problems.length > 0, text };
}

// Pages at once, each check in its own Chrome, as in a11y.mjs.
const WORKERS =
  Number(process.env.WORKERS) || Math.min(2, os.availableParallelism());
const checks = PAGES.flatMap((file) =>
  (ONE_SCHEME.test(file) ? [false] : [false, true]).map((dark) => ({
    file,
    dark,
  })),
);
const results = new Array(checks.length);
const browsers = [];
let failed = 0;
try {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(WORKERS, checks.length) }, async () => {
      const browser = await puppeteer.launch({
        executablePath: CHROME,
        headless: true,
        args: ["--no-sandbox", "--disable-gpu"],
      });
      browsers.push(browser);
      while (next < checks.length) {
        const i = next++;
        results[i] = await checkPage(browser, checks[i].file, checks[i].dark);
      }
    }),
  );
  for (const r of results) {
    console.log(r.text);
    if (r.failed) failed++;
  }
} finally {
  await Promise.all(browsers.map((b) => b.close()));
  server.close();
}
const stale = EXCEPTIONS.filter((e) => !used.has(e));
for (const e of stale)
  console.log(`UNUSED EXCEPTION, remove it: ${e.why} (${e.help})`);
console.log(
  failed
    ? `${failed} of ${checks.length} page checks FAILED`
    : `all ${checks.length} page checks ok`,
);
process.exit(failed || stale.length ? 1 : 0);
