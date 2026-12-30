/*
  Loading checks: the viewer while an image is slow to load, or fails.
  The test server holds back or refuses chosen images, and the browser
  cache is off, so every open really loads the image.

  On page B (render first):
  - slow: a slow image shows "Loading image" (the last image doesn't show
    in its place), and fits once it arrives;
  - closed: an image that arrives after the viewer closed does nothing;
  - stale: in a gallery, an image that arrives after another was shown
    doesn't replace it;
  - failed: an image that fails shows an error message, the viewer still
    closes with Esc and gives focus back, and the image opens again later.
  On page H, the image with `full-size`:
  - the page loads only the small file, and the viewer opens the larger one;
  - with the larger file refused, the small one opens, with no error.
  In a gallery of five photos made on page M:
  - once the open image is there, the next and previous ones load, and no
    others; they wrap around with `loop`;
  - a step to one of them shows it with no new request;
  - closing the viewer stops them, and with "save data" on, none load.

  Usage, from tests/:
    npm run loading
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

// Paths the server holds back (until release()) or refuses with a 404.
const held = new Map(),
  refused = new Set();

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
    const p = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    const f = path.join(root, p);
    if (
      refused.has(p) ||
      !f.startsWith(root + path.sep) ||
      !fs.existsSync(f) ||
      !fs.statSync(f).isFile()
    ) {
      res.writeHead(404);
      return res.end();
    }
    const send = () => {
      res.writeHead(200, {
        "Content-Type": TYPES[path.extname(f)] || "application/octet-stream",
      });
      fs.createReadStream(f).pipe(res);
    };
    if (held.has(p)) held.get(p).push(send);
    else send();
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve(server)),
  );
}

const hold = (p) => held.set(p, []);
function release(p) {
  const waiting = held.get(p) || [];
  held.delete(p);
  waiting.forEach((send) => {
    send();
  });
  return waiting.length;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// The viewer's state.
async function state(page) {
  return page.evaluate(() => {
    const o = document.querySelector(".panzoom-overlay");
    const img = o?.querySelector("img");
    const a = document.activeElement;
    return {
      open: !!o?.classList.contains("open"),
      loading: !!o?.classList.contains("panzoom-loading"),
      error: !!o?.classList.contains("panzoom-error"),
      status: o?.querySelector(".panzoom-status")?.textContent || "",
      imgShown: !!img && getComputedStyle(img).visibility === "visible",
      fit: img?.dataset.fit || null,
      transform: img?.style.transform || "",
      src: img?.getAttribute("src")
        ? decodeURIComponent(new URL(img.src).pathname)
        : null,
      counter: o?.querySelector(".panzoom-counter")?.textContent || "",
      focusIn: !!o?.contains(a),
      focusOn: a?.dataset?.testId || null,
    };
  });
}

// Waits until the viewer has fitted an image (or gives up after `ms`).
async function fitted(page, ms = 3000) {
  await page
    .waitForFunction(
      () => {
        const o = document.querySelector(".panzoom-overlay.open");
        return (
          o &&
          !o.classList.contains("panzoom-loading") &&
          o.querySelector("img").dataset.fit
        );
      },
      { timeout: ms },
    )
    .catch(() => {});
  await wait(100);
  return state(page);
}

async function open(page, selector) {
  await page.$eval(selector, (el) => {
    el.scrollIntoView({ block: "center" });
    document.querySelectorAll("[data-test-id]").forEach((x) => {
      delete x.dataset.testId;
    });
    (el.closest("a.panzoom-link") || el).dataset.testId = "opened";
  });
  await page.click(selector);
  await wait(50);
}

async function close(page) {
  await page.keyboard.press("Escape");
  await wait(50);
}

const srcOf = (page, selector) =>
  page.$eval(selector, (el) =>
    decodeURIComponent(new URL(el.currentSrc || el.src).pathname),
  );

const results = [];
const check = (name, ok, detail) => results.push({ name, ok, detail });

const server = await serve(SITE);
const base = `http://127.0.0.1:${server.address().port}/examples/`;
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--no-sandbox", "--disable-gpu"],
});
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${base}b-mixed-r.html`, { waitUntil: "networkidle0" });
  // Load the page's lazy images too, before the cache goes off: the viewer
  // then requests each image itself, and only that request is held back or
  // refused.
  await page.evaluate(async () => {
    for (const i of document.images) i.loading = "eager";
    await Promise.all(
      [...document.images].map((i) => i.decode().catch(() => {})),
    );
  });
  await page.setCacheEnabled(false);

  // The page keeps each image it has shown in memory and doesn't request it
  // again, so each check that holds back or refuses an image opens one the
  // viewer hasn't shown yet.
  const PLOT = "section[data-number='9'] img.panzoom",
    SUB_A = "section[data-number='4'] #fig-md-a img",
    SUB_B = "section[data-number='4'] #fig-md-b img";
  const plot = await srcOf(page, PLOT),
    subA = await srcOf(page, SUB_A),
    subB = await srcOf(page, SUB_B);
  const others = await page.$$eval(
    "section.level2 img",
    (imgs, taken) => {
      const seen = new Set(taken),
        out = [];
      for (const el of imgs) {
        const link = el.closest("a[href]");
        if (
          !el.matches("img.panzoom:not(.nopanzoom)") ||
          (link && !link.classList.contains("panzoom-link"))
        )
          continue;
        const p = decodeURIComponent(new URL(el.currentSrc || el.src).pathname);
        if (seen.has(p)) continue;
        seen.add(p);
        el.dataset.testPick = out.length;
        out.push(p);
      }
      return out;
    },
    [plot, subA, subB],
  );
  if (others.length < 2) throw new Error("page B needs two more marked images");
  const LATE = '[data-test-pick="0"]',
    BROKEN = '[data-test-pick="1"]';
  const late = others[0],
    broken = others[1];

  // Slow: loading shows, then the image fits.
  hold(plot);
  await open(page, PLOT);
  await wait(500);
  let s = await state(page);
  check(
    "a slow image shows that it is loading",
    s.open && s.loading && /Loading/.test(s.status) && !s.imgShown,
    `loading ${s.loading}, status "${s.status}", image shown ${s.imgShown}`,
  );
  release(plot);
  s = await fitted(page);
  check(
    "...and fits once it arrives",
    s.open && !s.loading && !!s.fit && !!s.transform && s.imgShown && !s.status,
    `fit ${s.fit}, status "${s.status}"`,
  );
  await close(page);

  // Closed: an image that arrives after the viewer closed.
  hold(late);
  await open(page, LATE);
  await close(page);
  const sent = release(late);
  await wait(500);
  s = await state(page);
  // With nothing requested, nothing arrived late to test.
  check(
    "an image arriving after the viewer closed does nothing",
    sent > 0 && !s.open && !s.fit && !s.transform && !s.loading,
    `${sent ? "" : "(nothing was requested) "}open ${s.open}, fit ${s.fit}, transform "${s.transform}"`,
  );

  // Stale: in the gallery, Sub B is slow; next, then back to Sub A.
  hold(subB);
  await open(page, SUB_A);
  await fitted(page);
  await page.click(".panzoom-next");
  await wait(100);
  await page.click(".panzoom-prev");
  s = await fitted(page);
  const sentB = release(subB);
  await wait(500);
  s = await state(page);
  check(
    "a gallery image arriving late doesn't replace the one shown",
    sentB > 0 &&
      s.open &&
      /^1 \//.test(s.counter) &&
      s.src === subA &&
      !!s.fit &&
      !s.loading,
    `${sentB ? "" : "(nothing was requested) "}counter ${s.counter}, showing ${path.basename(s.src || "none")}`,
  );
  await close(page);

  // Failed: an error shows; Esc closes and gives focus back; opens later.
  refused.add(broken);
  await open(page, BROKEN);
  await wait(500);
  s = await state(page);
  check(
    "a failed image shows an error",
    s.open &&
      s.error &&
      !s.loading &&
      /could not be loaded/.test(s.status) &&
      !s.imgShown,
    `error ${s.error}, status "${s.status}"`,
  );
  check(
    "...and focus stays in the viewer",
    s.focusIn,
    s.focusIn ? "in the viewer" : "left the viewer",
  );
  await close(page);
  s = await state(page);
  check(
    "...Esc closes and focus returns",
    !s.open && s.focusOn === "opened",
    `open ${s.open}, focus on ${s.focusOn || "something else"}`,
  );
  refused.delete(broken);
  await open(page, BROKEN);
  s = await fitted(page);
  check(
    "...and the image opens again later",
    s.open && !s.error && !!s.fit && !s.status,
    `error ${s.error}, fit ${s.fit}`,
  );
  await close(page);

  // A larger file (`full-size`): requested only when the viewer opens.
  const FULL = "#sec-larger-file img.panzoom";
  const asked = [];
  page.on("request", (r) => asked.push(new URL(r.url()).pathname));
  await page.goto(`${base}h-wide-and-tall-r.html`, {
    waitUntil: "networkidle0",
  });
  const small = await srcOf(page, FULL);
  const large = await page.$eval(FULL, (el) =>
    decodeURIComponent(new URL(el.closest("a.panzoom-link").href).pathname),
  );
  const early = asked.includes(large);
  await open(page, FULL);
  s = await fitted(page);
  check(
    "a full-size file loads only when the viewer opens",
    small !== large && !early && s.open && s.src === large && !!s.fit,
    `${early ? "loaded with the page, " : ""}showing ${path.basename(s.src || "none")}`,
  );
  await close(page);
  refused.add(large);
  await page.reload({ waitUntil: "networkidle0" });
  await open(page, FULL);
  s = await fitted(page);
  check(
    "...and the image on the page opens when it fails",
    s.open && !s.error && !s.status && s.src === small && !!s.fit,
    `error ${s.error}, showing ${path.basename(s.src || "none")}`,
  );
  await close(page);
  refused.delete(large);

  // The next and previous images, loaded early.
  const PHOTOS = [
    "mv-0.jpg",
    "mv-1.jpg",
    "mv-2.jpg",
    "mv-3.jpg",
    "mv-4.jpg",
  ].map((f) => `/images/${f}`);
  const photos = () =>
    asked
      .filter((p) => PHOTOS.includes(p))
      .map((p) => PHOTOS.indexOf(p) + 1)
      .sort()
      .join(" ");
  const stopped = [];
  page.on("requestfailed", (r) => stopped.push(new URL(r.url()).pathname));
  // Opens image `i` (from 1) on a fresh page; its photos are full-size files,
  // so nothing else on the page asks for them.
  const gallery = async (i, loop, saveData) => {
    await page.goto(`${base}m-figures-python.html`, {
      waitUntil: "networkidle0",
    });
    asked.length = stopped.length = 0;
    await page.evaluate(
      (files, i, loop, saveData) => {
        window.PANZOOM_OPTIONS = { ...window.PANZOOM_OPTIONS, loop };
        Object.defineProperty(navigator, "connection", {
          value: { saveData },
        });
        const small = document.querySelector("img.panzoom").src;
        const all = files.map((f) => {
          const img = document.createElement("img");
          img.src = small;
          img.className = "panzoom";
          img.dataset.panzoomGroup = "near";
          img.dataset.panzoomFullSize = f;
          document.querySelector("main").append(img);
          return img;
        });
        window.QuartoPanzoom.open(all[i - 1]);
      },
      PHOTOS,
      i,
      loop,
      saveData,
    );
  };
  hold(PHOTOS[2]);
  await gallery(3, false);
  await wait(300);
  const alone = photos();
  release(PHOTOS[2]);
  await fitted(page);
  await wait(200);
  check(
    "the next and previous images load after the open one",
    alone === "3" && photos() === "2 3 4",
    `first ${alone}, then ${photos()}`,
  );
  await page.keyboard.press("ArrowRight");
  s = await fitted(page);
  await wait(200);
  check(
    "...a step shows one with no new request, and loads the next",
    s.src === PHOTOS[3] && photos() === "2 3 4 5",
    `showing ${s.src}, requested ${photos()}`,
  );
  for (const [i, loop, want] of [
    [1, false, "1 2"],
    [1, true, "1 2 5"],
    [5, false, "4 5"],
    [5, true, "1 4 5"],
  ]) {
    await gallery(i, loop);
    await fitted(page);
    await wait(200);
    check(
      `...from the ${i === 1 ? "first" : "last"} image, loop ${loop}`,
      photos() === want,
      `requested ${photos()}`,
    );
  }
  hold(PHOTOS[1]);
  await gallery(1, false);
  await fitted(page);
  await wait(200);
  await close(page);
  await wait(200);
  check(
    "...closing the viewer stops them",
    stopped.join() === PHOTOS[1],
    `stopped ${stopped.join() || "none"}`,
  );
  release(PHOTOS[1]);
  await gallery(3, true, true);
  await fitted(page);
  await wait(200);
  check("...none with save data on", photos() === "3", `requested ${photos()}`);

  check("no page errors", errors.length === 0, errors.join("; ") || "none");
} finally {
  await browser.close();
  server.close();
}

let failed = 0;
for (const r of results) {
  if (!r.ok) failed++;
  console.log(`${r.ok ? "ok    " : "FAILED"}  ${r.name}: ${r.detail}`);
}
console.log(
  failed
    ? `${failed} of ${results.length} loading checks FAILED`
    : `all ${results.length} loading checks ok`,
);
process.exit(failed ? 1 : 0);
