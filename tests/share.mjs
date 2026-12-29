/*
  Share link checks, on the built site (render first):
  - every kind of link leads back to its image: an id, a gallery and place,
    a number. Opened in a new tab, it shows the same image;
  - the address follows the image while stepping, and closing or Back leaves
    the page's own address and position, also from a page opened by a link;
  - a reload keeps the image open, a link pasted on the open page opens it,
    and a link to no image leaves the page alone;
  - the button copies the link, says so, and falls back to the older way to
    copy without `navigator.clipboard`; it is hidden for an image that no
    link leads to;
  - slides: the link is in the query, the slide stays in the hash, and it opens
    once the slides are ready;
  - the toolbar fits a 320 px phone.

  Usage, from tests/:
    npm run share
*/
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { settle, until } from "./still.mjs";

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
const go = async (url, size) => {
  const p = await browser.newPage();
  await p.setViewport(size || { width: 1200, height: 800 });
  p.on("pageerror", (e) => check(`script error on ${url}`, false, e.message));
  await p.goto(url, { waitUntil: "load" });
  await settle(p);
  return p;
};
const state = (p) =>
  p.evaluate(() => {
    const o = document.querySelector(".panzoom-overlay.open");
    return {
      open: !!o,
      src: o?.querySelector("img").src ?? null,
      counter: o?.querySelector(".panzoom-counter").textContent ?? null,
      url: location.href,
      y: Math.round(scrollY),
    };
  });
// Opens the nth marked image that shows on the page, as Enter does.
const openNth = async (p, n) => {
  await p.evaluate((n) => {
    const all = [...document.querySelectorAll("img.panzoom")].filter(
      (x) =>
        x.checkVisibility() &&
        !x.closest(".panzoom-overlay") &&
        (!x.closest("a[href]") || x.closest("a.panzoom-link")),
    );
    const el = all.at(n);
    el.scrollIntoView({ block: "center", behavior: "instant" });
    window.QuartoPanzoom.open(el);
  }, n);
  await settle(p);
};

// Each link opens its image in a new tab.
const kinds = { id: 0, gallery: 0, number: 0 };
const pages = [
  "index.html",
  "examples/b-mixed-r.html",
  "examples/f-cell-options-r.html",
  "examples/g-captions-r.html",
  "examples/s-renderings-r.html",
];
await Promise.all(
  pages.map(async (name) => {
    const p = await go(base + name);
    for (const n of [0, 2, -1]) {
      await openNth(p, n);
      const here = await state(p);
      const params = new URLSearchParams(new URL(here.url).hash.slice(1));
      const key = params.get("panzoom");
      check(`${name} ${n}: link in the address`, here.open && key, here);
      kinds[
        params.has("slide") ? "gallery" : /^\d+$/.test(key) ? "number" : "id"
      ]++;
      const q = await go(here.url);
      const there = await state(q);
      check(
        `${name} ${n}: the link opens the same image`,
        there.open && there.src === here.src && there.counter === here.counter,
        { here, there },
      );
      await q.close();
      await p.keyboard.press("Escape");
      await settle(p);
      const after = await state(p);
      check(
        `${name} ${n}: closed, the address is the page's`,
        !after.open && after.url === base + name && after.y === here.y,
        { here, after },
      );
    }
    await p.close();
  }),
);
check(
  "all kinds of link seen",
  kinds.id && kinds.gallery && kinds.number,
  kinds,
);

// Stepping, reloading, closing, and Back, from a page opened by a link.
const F = `${base}examples/f-cell-options-r.html`;
let page = await go(`${F}#panzoom=waves&slide=2`);
let s = await state(page);
check("gallery link: second image", s.open && s.counter === "2 / 3", s);
await page.keyboard.press("ArrowRight");
await settle(page);
s = await state(page);
const third = s.url;
check(
  "stepping changes the address",
  s.counter === "3 / 3" && third !== `${F}#panzoom=waves&slide=2`,
  s,
);
await page.reload({ waitUntil: "load" });
await settle(page);
s = await state(page);
check("a reload keeps the image", s.counter === "3 / 3" && s.url === third, s);
await page.goBack();
await settle(page);
s = await state(page);
check("Back closes it", !s.open && s.url === F, s);
check(
  "focus is on the image, in view",
  await page.evaluate(() => {
    const at = document.activeElement,
      r = at.getBoundingClientRect();
    return (
      at.matches("img.panzoom, a.panzoom-link") &&
      r.top >= 0 &&
      r.bottom <= innerHeight
    );
  }),
);
// Pasted on the open page, with the viewer closed and open.
for (const slide of [1, 3]) {
  await page.evaluate((h) => {
    location.hash = h;
  }, `panzoom=waves&slide=${slide}`);
  await until(
    page,
    (n) =>
      document.querySelector(".panzoom-overlay.open .panzoom-counter")
        ?.textContent === `${n} / 3`,
    slide,
  );
  await settle(page);
  s = await state(page);
  check(`pasted link, image ${slide}`, s.counter === `${slide} / 3`, s);
}
await page.keyboard.press("Escape");
await settle(page);
s = await state(page);
check("closed after a pasted link", !s.open && s.url === F, s);
await page.close();
for (const bad of [
  "panzoom=nothing-here",
  "panzoom=waves&slide=99",
  "panzoom=0",
]) {
  page = await go(`${F}#${bad}`);
  s = await state(page);
  check(`${bad}: the page only`, !s.open && s.url === F, s);
  await page.close();
}
// An ordinary anchor is back after the viewer.
page = await go(`${F}#quarto-document-content`);
await openNth(page, 0);
await page.keyboard.press("Escape");
await settle(page);
s = await state(page);
check("the anchor comes back", s.url === `${F}#quarto-document-content`, s);

// The button.
const copies = async (p) => {
  await p.click(".panzoom-share");
  await until(
    p,
    () =>
      document.querySelector(".panzoom-status").textContent === "Link copied",
  );
  return p.evaluate(() => ({
    copied: window.__copied,
    said: document.querySelector(".panzoom-status").textContent,
    url: location.href,
  }));
};
await page.evaluate(() => {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: async (t) => {
        window.__copied = t;
      },
    },
  });
});
await openNth(page, 0);
let c = await copies(page);
check(
  "button: copies the link",
  c.copied === c.url && c.said === "Link copied",
  c,
);
await until(
  page,
  () => document.querySelector(".panzoom-status").textContent === "",
);
c = await page.$eval(".panzoom-status", (x) => x.textContent);
check("button: the message goes", c === "", c);
await page.evaluate(() => {
  window.__copied = null;
  Object.defineProperty(navigator, "clipboard", { value: undefined });
  document.addEventListener("copy", () => {
    window.__copied = document.activeElement.value;
  });
});
c = await copies(page);
check(
  "button: copies without navigator.clipboard",
  c.copied === c.url && c.said === "Link copied",
  c,
);
check(
  "button: keeps focus",
  await page.evaluate(() => document.activeElement.matches(".panzoom-share")),
);
await page.evaluate(() => {
  const i = new Image();
  i.src = document.querySelector("img.panzoom").src;
  window.QuartoPanzoom.open(i);
});
await settle(page);
check(
  "button: hidden for an image with no link",
  await page.$eval(".panzoom-share", (b) => b.hidden),
);
await page.close();

// Slides.
const R = `${base}formats/revealjs-slides.html`;
page = await go(R);
// Reveal writes the slide into the address in its own time.
const atFirst = await page.evaluate(() => location.hash);
await page.evaluate(() => {
  const el = document.querySelector("img.panzoom");
  const at = window.Reveal.getIndices(el.closest("section"));
  window.Reveal.slide(at.h, at.v);
});
await until(page, (hash) => location.hash !== hash, atFirst);
await settle(page);
await page.evaluate(() => {
  Object.defineProperty(navigator, "clipboard", {
    value: {
      writeText: async (t) => {
        window.__copied = t;
      },
    },
  });
  window.QuartoPanzoom.open(document.querySelector("img.panzoom"));
});
await settle(page);
const slide = await state(page);
c = await copies(page);
check(
  "slides: link in the query, slide in the hash",
  new URL(c.copied).searchParams.has("panzoom") &&
    new URL(c.copied).hash === new URL(slide.url).hash &&
    !slide.url.includes("panzoom="),
  { c, slide },
);
await page.close();
page = await go(c.copied);
await until(page, () => document.querySelector(".panzoom-overlay.open"));
await settle(page);
s = await state(page);
check("slides: the link opens the image", s.open && s.src === slide.src, s);
await page.keyboard.press("Escape");
await settle(page);
s = await state(page);
check("slides: closed on the same slide", !s.open && s.url === slide.url, {
  s,
  slide,
});
await page.close();

// The same link, with slides that get ready only after the page has loaded, as
// with a slow plugin: it opens then.
page = await browser.newPage();
await page.setViewport({ width: 1200, height: 800 });
page.on("pageerror", (e) =>
  check("script error on slow slides", false, e.message),
);
await page.evaluateOnNewDocument(() => {
  let reveal;
  Object.defineProperty(window, "Reveal", {
    get: () => reveal,
    set: (r) => {
      reveal = r;
      const initialize = r.initialize;
      const slow = {
        id: "slow",
        init: () =>
          new Promise((done) => {
            window.goOn = done;
          }),
      };
      r.initialize = (o) =>
        initialize.call(r, { ...o, plugins: [...(o.plugins || []), slow] });
    },
  });
});
await page.goto(c.copied, { waitUntil: "load" });
await settle(page);
const early = {
  ...(await state(page)),
  waiting: await page.evaluate(() => !!window.goOn && !window.Reveal.isReady()),
};
check("slow slides: closed until ready", early.waiting && !early.open, early);
await page.evaluate(() => window.goOn?.());
await until(page, () => document.querySelector(".panzoom-overlay.open"));
await settle(page);
s = await state(page);
check(
  "slow slides: the link opens the image",
  s.open && s.src === slide.src,
  s,
);
await page.close();

// A small phone.
page = await go(`${base}index.html`, { width: 320, height: 568 });
await openNth(page, 0);
const box = await page.evaluate(() => {
  const all = [...document.querySelectorAll(".panzoom-toolbar button")]
    .filter((b) => b.checkVisibility())
    .map((b) => b.getBoundingClientRect());
  return {
    left: Math.min(...all.map((r) => r.left)),
    right: Math.max(...all.map((r) => r.right)),
    rows: new Set(all.map((r) => Math.round(r.top))).size,
    n: all.length,
  };
});
check(
  "phone: the toolbar fits",
  box.left >= 0 && box.right <= 320 && box.rows === 1 && box.n === 7,
  box,
);

await browser.close();
server.close();
console.log(failed ? `share: ${failed} FAILED` : "share ok");
if (failed) process.exitCode = 1;
