/*
  Lazy image checks, on the built site (render first):
  - each page's first marked image, SVGs, WebPs, and images from other websites load
    with the page, and the other marked bitmaps are `loading="lazy"`;
  - with every image held back, a lazy one already has the size it has once
    loaded, on a desktop and a phone, so the page doesn't jump;
  - a page opened at its top doesn't fetch its last image;
  - slides and the dashboard have no lazy image of panzoom's.

  Usage, from tests/:
    npm run lazy
*/
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.resolve(HERE, "..", "docs");
const CHROME =
  process.env.CHROME ||
  path.join(
    os.homedir(),
    ".local/share/quarto/chrome-headless-shell/chrome-headless-shell-linux64/chrome-headless-shell",
  );

function serve(root) {
  const TYPES = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".css": "text/css",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
    ".json": "application/json",
  };
  const server = http.createServer((req, res) => {
    const f = path.join(
      root,
      decodeURIComponent(new URL(req.url, "http://localhost").pathname),
    );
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

const server = await serve(SITE);
const base = `http://127.0.0.1:${server.address().port}/`;
let failed = 0;
function check(name, ok, got) {
  if (ok) return;
  failed++;
  console.log(`FAILED ${name}: ${JSON.stringify(got)}`);
}
const browser = await puppeteer.launch({
  executablePath: CHROME,
  args: ["--no-sandbox"],
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// The marked images: how each loads, and the size of its place.
const look = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("img.panzoom:not(.nopanzoom)")]
      .filter(
        (i) =>
          !i.closest(".panzoom-overlay") &&
          (!i.closest("a[href]") || i.closest("a.panzoom-link")),
      )
      .map((i) => {
        const r = i.getBoundingClientRect();
        return {
          src: i.getAttribute("src"),
          loading: i.getAttribute("loading"),
          shown: i.checkVisibility(),
          w: r.width,
          h: r.height,
        };
      }),
  );
const go = async (file, width, hold) => {
  const page = await browser.newPage();
  await page.setViewport({ width, height: 800 });
  const fetched = [];
  await page.setRequestInterception(true);
  page.on("request", (r) => {
    // A `data:` image is in the page itself, or its styles.
    if (r.resourceType() !== "image" || r.url().startsWith("data:"))
      return r.continue();
    fetched.push(decodeURIComponent(new URL(r.url(), base).pathname));
    // Held back: never answered, as on a very slow connection.
    if (!hold) r.continue();
  });
  await page.goto(base + file, {
    waitUntil: hold ? "domcontentloaded" : "load",
  });
  await wait(400);
  return { page, fetched };
};

const FILES = [
  "index.html",
  "examples/b-mixed-r.html",
  "examples/e-image-formats-r.html",
  "examples/i-wide-galleries-r.html",
  "examples/m-figures-python.html",
];
let lazy = 0;
await Promise.all(
  FILES.map(async (file) => {
    const { page, fetched } = await go(file, 1200, false);
    const all = await look(page);
    // The filter counts images in page order, before quarto moves any.
    check(`${file}: an image loads at once`, all[0].loading !== "lazy", all[0]);
    for (const [k, i] of all.entries()) {
      const bitmap =
        !/^(https?:)?\/\//.test(i.src) && /\.(png|jpe?g|gif)$/i.test(i.src);
      if (k > 0)
        check(
          `${file}: image ${k + 1} is ${bitmap ? "" : "not "}lazy`,
          (i.loading === "lazy") === bitmap,
          i,
        );
      if (i.loading === "lazy") lazy++;
    }
    const last = all.filter((i) => i.loading === "lazy").at(-1);
    if (last && all.length > 8) {
      const name = decodeURIComponent(last.src).split("/").at(-1);
      check(
        `${file}: the last image waits`,
        all.filter((i) => i.src === last.src).length > 1 ||
          !fetched.some((f) => f.endsWith(`/${name}`)),
        last,
      );
    }
    await page.close();
    for (const width of [1200, 390]) {
      const held = await go(file, width, true);
      const before = await look(held.page);
      await held.page.close();
      const open = await go(file, width, false);
      await open.page.evaluate(async () => {
        for (const i of document.images) i.loading = "eager";
        await Promise.all(
          [...document.images].map((i) => i.decode().catch(() => {})),
        );
      });
      const after = await look(open.page);
      await open.page.close();
      const off = before.filter(
        (b, k) =>
          b.loading === "lazy" &&
          after[k].shown &&
          (Math.abs(b.w - after[k].w) > 1 || Math.abs(b.h - after[k].h) > 1),
      );
      check(`${file} at ${width} px: places kept`, off.length === 0, off);
    }
  }),
);
check("lazy images seen", lazy > 30, lazy);
for (const file of [
  "formats/revealjs-slides.html",
  "formats/v-dashboard-r.html",
]) {
  const n = (
    fs
      .readFileSync(path.join(SITE, file), "utf8")
      .match(/<img[^>]*loading="lazy"/g) || []
  ).length;
  check(`${file}: none lazy`, n === 0, n);
}

await browser.close();
server.close();
console.log(failed ? `lazy: ${failed} FAILED` : "lazy ok");
if (failed) process.exitCode = 1;
