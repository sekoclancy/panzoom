/*
  No-JavaScript fallback checks for the panzoom extension.

  Quarto's lightbox wraps each image in a link to the image file, so with
  JavaScript off (blocked, broken, or not loaded yet) a click still shows
  the full image. panzoom does the same with an `a.panzoom-link` wrapper
  that the viewer intercepts when JavaScript runs.

  Opens each rendered page in headless Chrome with JavaScript disabled and
  checks every image the viewer would open (`img.panzoom`, not
  `.nopanzoom`):
    - it sits in an `a.panzoom-link` whose href is the image's own file
      (or its larger one, with `full-size`),
      or in an author's link, which is left alone;
    - panzoom's link has a name for screen readers (the image's alt text,
      or `aria-label` when it has none);
    - clicking it (pages served over http) goes to that file, or to the
      author's link target.
  Quarto's lightbox images (`a.lightbox`) are counted for comparison.
  Nothing leaves this machine: a click to another site gets an empty page
  in its place, and other requests to other sites fail.

  Usage: render first, then from tests/:
    npm run nojs                                  # the test pages and standalone pages
    node nojs.mjs ../docs/examples/b-mixed-r.html ...

  Self-contained pages (embed-resources) are opened from file:// and only
  their links are checked: Chrome won't open a data: URL from a link click.
  There the image is embedded but the link still points at the deleted
  `*_files/` copy, as Quarto's lightbox links do (panzoom.lua can't tell
  the page is self-contained). Such dead links are reported, for panzoom
  and lightbox images alike, but don't fail the run.
*/
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import puppeteer from "puppeteer-core";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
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
        ...htmlIn(path.join(ROOT, "docs", "examples")),
        ...htmlIn(path.join(HERE, "standalone")),
      ];

// Same test as browser.mjs: no script or stylesheet files of its own.
function selfContained(file) {
  return !/<(script|link)\b[^>]*\s(src|href)="(?!data:|https?:|\/\/|#)/i.test(
    fs.readFileSync(file, "utf8"),
  );
}

// Minimal static file server for the repo, as in browser.mjs.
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

// A file:// link to a file that doesn't exist.
const dead = (href) =>
  href.startsWith("file:") && !fs.existsSync(fileURLToPath(href));

const short = (u) => (u && u.length > 80 ? `${u.slice(0, 80)}...` : u);

async function checkPage(browser, base, file) {
  const url = selfContained(file)
    ? pathToFileURL(file).href
    : base + path.relative(ROOT, file).split(path.sep).join("/");
  const page = await browser.newPage();
  await page.setJavaScriptEnabled(false);
  // A click on an author link to another site lands on an empty page, so
  // the URL it went to is checked without waiting on that site. Other
  // requests to other sites fail, as with no internet.
  await page.setRequestInterception(true);
  page.on("request", (req) => {
    const u = req.url();
    if (
      /^(data|blob|about|file):/.test(u) ||
      new URL(u).hostname === "127.0.0.1"
    )
      req.continue();
    else if (req.isNavigationRequest())
      req.respond({ status: 200, contentType: "text/html", body: "" });
    else req.abort("internetdisconnected");
  });
  const res = await page.goto(url, { waitUntil: "load" });
  if (!url.startsWith("file:") && !res?.ok())
    throw new Error(`${file}: HTTP ${res?.status()}`);

  // Runs through DevTools, so it works with the page's scripts disabled.
  const images = await page.evaluate(() => {
    const marked = [
      ...document.querySelectorAll("img.panzoom:not(.nopanzoom)"),
    ];
    marked.forEach((img, i) => {
      img.dataset.nojsIdx = i;
    });
    return {
      // `panzoom: false`: the filter is off, so marked images get no link
      // (and the page has no panzoom options script).
      off: ![...document.scripts].some((s) =>
        s.textContent.includes("PANZOOM_OPTIONS"),
      ),
      lightbox: [...document.querySelectorAll("a.lightbox")]
        .filter((a) => a.querySelector("img"))
        .map((a) => a.href),
      marked: marked.map((img, i) => {
        const a = img.closest("a[href]");
        const sec = img.closest("section[id]");
        return {
          idx: i,
          where: sec ? sec.id : "",
          src: img.src,
          file: img.dataset.panzoomFullSize
            ? new URL(img.dataset.panzoomFullSize, location.href).href
            : img.src,
          wrapper: !a
            ? "none"
            : a.classList.contains("panzoom-link")
              ? "panzoom-link"
              : a.classList.contains("lightbox")
                ? "lightbox"
                : "author",
          href: a ? a.href : null,
          // What a screen reader announces for the link.
          named:
            !!a &&
            !!(
              a.getAttribute("aria-label") ||
              a.textContent.trim() ||
              img.getAttribute("alt")
            ),
        };
      }),
    };
  });

  const results = [];
  for (const img of images.marked) {
    const r = { ...img, problems: [] };
    if (images.off) {
      if (img.wrapper === "panzoom-link")
        r.problems.push("linked, though panzoom is off");
      results.push(r);
      continue;
    }
    if (img.wrapper === "none") r.problems.push("no link");
    else if (img.wrapper === "panzoom-link" && !img.named)
      r.problems.push("link has no accessible name");
    else if (img.wrapper === "lightbox") r.problems.push("in a lightbox link");
    else if (img.wrapper === "panzoom-link" && img.href !== img.file) {
      // Self-contained: the image is a data: URL, the link its source file,
      // which may or may not still exist next to the page.
      if (url.startsWith("file:") && img.src.startsWith("data:"))
        r.dead = dead(img.href);
      else r.problems.push("href is not the image");
    }

    // Click it and see where the browser goes.
    if (!url.startsWith("file:") && img.wrapper !== "none") {
      await page.goto(url, { waitUntil: "load" });
      const handle = await page.$(`img[data-nojs-idx="${img.idx}"]`);
      if (!handle) {
        // The index is set by evaluate() above, and lost on reload: set it again.
        await page.evaluate(() =>
          document
            .querySelectorAll("img.panzoom:not(.nopanzoom)")
            .forEach((el, i) => {
              el.dataset.nojsIdx = i;
            }),
        );
      }
      const h = await page.$(`img[data-nojs-idx="${img.idx}"]`);
      await h.evaluate((el) => el.scrollIntoView({ block: "center" }));
      const box = await h.boundingBox();
      if (!box || box.width < 2) {
        r.clicked = "not visible";
      } else {
        const [resp] = await Promise.all([
          page.waitForNavigation({ timeout: 3000 }).catch(() => null),
          page.mouse.click(box.x + box.width / 2, box.y + box.height / 2),
        ]);
        r.clicked = page.url() === url ? "nothing" : page.url();
        if (resp === null && r.clicked === "nothing")
          r.problems.push("click did nothing");
        else if (r.clicked !== img.href)
          r.problems.push("click went elsewhere");
      }
    }
    results.push(r);
  }
  await page.close();
  const lightboxDead = url.startsWith("file:")
    ? images.lightbox.filter(dead).length
    : 0;
  return {
    name: path.relative(ROOT, file),
    off: images.off,
    lightbox: images.lightbox.length,
    lightboxDead,
    results,
  };
}

// Every page must exist: a missing one would load the empty 404 page.
for (const file of PAGES) {
  if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file)) {
    console.error(
      `${file} is not a file inside ${ROOT}; render first (quarto render, node standalone.mjs).`,
    );
    process.exit(1);
  }
}
const server = await serve(ROOT);
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--no-sandbox", "--disable-gpu", "--allow-file-access-from-files"],
});
// Waits on one page and turns a thrown error into a result, so a page that
// fails (an HTTP error, say) is reported with the rest and the browser still
// closes, instead of rejecting while an earlier page is awaited.
const settle = (file, run) =>
  run.catch((error) => ({ name: path.relative(ROOT, file), error }));
let failed = 0;
try {
  const runs = PAGES.map((f) => settle(f, checkPage(browser, base, f)));
  for (const run of runs) {
    const result = await run;
    if (result.error) {
      failed++;
      console.log(`${result.name}: ERROR ${result.error.message}`);
      continue;
    }
    const { name, off, lightbox, lightboxDead, results } = result;
    const bad = results.filter((r) => r.problems.length);
    failed += bad.length;
    const counts = {};
    for (const r of results) counts[r.wrapper] = (counts[r.wrapper] || 0) + 1;
    const deadNote =
      results.some((r) => r.dead) || lightboxDead
        ? `, dead links (self-contained, as Quarto's lightbox): ${results.filter((r) => r.dead).length} panzoom, ${lightboxDead} lightbox`
        : "";
    console.log(
      `${name}: ${results.length} panzoom images ${JSON.stringify(counts)}${off ? " (panzoom off: no links expected)" : ""}, ${lightbox} lightbox images${deadNote}, ` +
        (bad.length ? `${bad.length} FAILED` : "ok"),
    );
    for (const r of bad) {
      console.log(
        `  #${r.where} ${short(r.src.split("/").pop())}: ${r.problems.join(", ")}` +
          (r.clicked ? ` (went to ${short(r.clicked)})` : ""),
      );
    }
  }
} finally {
  await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
