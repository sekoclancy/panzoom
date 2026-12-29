/*
  The `toolbar-buttons` option, on the front page (render first), set as the
  filter would set it (options.mjs checks the filter):
  - the default, and lists of any order, show the buttons named, in the
    toolbar's own order, with a divider only between two groups;
  - the ? button always stays, and the panel has every control, but for "Copy
    link" and "Full screen" while the toolbar shows their buttons;
  - the hint line names the ? key only without a toolbar;
  - the rotate and flip buttons work, and flip shows its state;
  - the caption and hint buttons say "Hide" or "Show" by what they do now, and
    on a phone the hint button is only in the list by default;
  - with every button, the toolbar stays on a phone's screen for each place,
    clear of the close button and the counter;
  - on a wide screen the counter is clear of the toolbar and the caption, for
    each place of both;
  - the focus ring has the outline of the icons, if set.

  Usage, from tests/:
    npm run toolbar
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
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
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

const go = async (
  buttons,
  size,
  place,
  file = "index.html",
  sel = "img.panzoom",
  side = null,
) => {
  const page = await browser.newPage();
  await page.setViewport(size || { width: 1200, height: 800 });
  page.on("pageerror", (e) => check("script error", false, e.message));
  await page.goto(base + file, { waitUntil: "load" });
  await page.evaluate(
    (toolbarButtons, toolbar, sel, side) => {
      window.PANZOOM_OPTIONS = { ...window.PANZOOM_OPTIONS };
      if (toolbarButtons)
        window.PANZOOM_OPTIONS.toolbarButtons = toolbarButtons;
      if (toolbar) window.PANZOOM_OPTIONS.toolbar = toolbar;
      const img = document.querySelector(sel);
      if (side) img.dataset.panzoomDescPosition = side;
      window.QuartoPanzoom.open(img);
    },
    buttons,
    place,
    sel,
    side,
  );
  await page.waitForSelector(".panzoom-overlay.open img[data-fit]");
  await wait(150);
  return page;
};
// The buttons shown, with "|" for each divider shown.
const shown = (page) =>
  page.$eval(".panzoom-toolbar", (t) =>
    [...t.querySelectorAll("button, .panzoom-toolbar-sep")]
      .filter((e) => e.checkVisibility())
      .map((e) => e.getAttribute("aria-label") || "|")
      .join(", "),
  );
const ALL = [
  "zoom",
  "reset",
  "rotate",
  "flip",
  "caption",
  "hint",
  "help",
  "link",
  "full-screen",
];
const ZOOM = "Zoom out, Zoom in",
  ROWS =
    "Zoom in, Zoom out, Reset view, Rotate right, Rotate left, Flip, Captions, Hint line, Copy link, Full screen".split(
      ", ",
    );
const checkList = async ([list, want, place]) => {
  const p = await go(list, null, place);
  const got = await shown(p);
  const name = place ? `toolbar ${place}` : list;
  check(`buttons for ${name}`, got === want, got);
  const hint = await p.$eval(".panzoom-hint-keys", (h) => h.textContent);
  check(
    `the hint line and the ? key for ${name}`,
    hint.includes("to pan") &&
      hint.includes("? for all controls") === (place === "none"),
    hint,
  );
  if (place === "none") await p.keyboard.press("?");
  else await p.click(".panzoom-hint-toggle");
  const rows = await p.$$eval(".panzoom-sheet-rows button", (l) =>
    l
      .filter((b) => b.checkVisibility())
      .map((b) => b.querySelector(".panzoom-sheet-name").textContent)
      .join(", "),
  );
  const left = ROWS.filter(
    (r) =>
      !["Copy link", "Full screen"].includes(r) ||
      !want.split(", ").includes(r),
  ).join(", ");
  check(`the controls in the panel for ${name}`, rows === left, rows);
  await p.close();
};
await Promise.all(
  [
    [
      null,
      `${ZOOM}, Reset view, |, Hide caption, Hide hint, All controls, |, Copy link, Full screen`,
    ],
    [
      ALL,
      `${ZOOM}, Reset view, |, Rotate left, Rotate right, Flip, |, Hide caption, Hide hint, All controls, |, Copy link, Full screen`,
    ],
    [
      ["zoom", "reset", "rotate", "help"],
      `${ZOOM}, Reset view, |, Rotate left, Rotate right, |, All controls`,
    ],
    [
      ["link", "flip", "zoom"],
      `${ZOOM}, |, Flip, |, All controls, |, Copy link`,
    ],
    [["full-screen"], "All controls, |, Full screen"],
    [[], "All controls"],
    [null, "", "none"],
  ].map(checkList),
);

// The buttons work.
const p = await go(ALL);
const way = () =>
  p.$eval(".panzoom-overlay img", (i) => {
    const m = new DOMMatrix(getComputedStyle(i).transform),
      s = Math.hypot(m.a, m.b);
    return [m.a, m.b, m.c, m.d].map((x) => Math.round(x / s) + 0).join(" ");
  });
const press = async (cls) => {
  await p.click(cls);
  await wait(400);
  return way();
};
let w = await press(".panzoom-rotate-right");
check("rotate right button", w === "0 1 -1 0", w);
w = await press(".panzoom-rotate-left");
check("rotate left button", w === "1 0 0 1", w);
w = await press(".panzoom-flip");
const pressed = () =>
  p.$eval(".panzoom-flip", (b) => b.getAttribute("aria-pressed"));
check("flip button", w === "-1 0 0 1" && (await pressed()) === "true", w);
w = await press(".panzoom-flip");
check("flip button again", w === "1 0 0 1" && (await pressed()) === "false", w);
const keys = await p.$$eval(".panzoom-toolbar button", (l) =>
  l
    .map((b) => b.getAttribute("aria-keyshortcuts"))
    .filter((k) => /r|f/i.test(k || "")),
);
check("their keys", keys.join() === "Shift+r,r,f", keys);

// The caption and hint buttons name what a click does, in the tooltip too, and
// follow the keys.
const part = (cls, what) =>
  p.evaluate(
    (cls, what) => {
      const b = document.querySelector(cls);
      return {
        name: b.getAttribute("aria-label"),
        tip: getComputedStyle(b, "::before").content,
        marked: b.classList.contains("panzoom-on"),
        pressed: b.hasAttribute("aria-pressed"),
        shown: !document.querySelector(what).hidden,
      };
    },
    cls,
    what,
  );
for (const [cls, what, name, key] of [
  [".panzoom-caption-toggle", ".panzoom-caption", "caption", "c"],
  [".panzoom-hint-line", ".panzoom-hint", "hint", "h"],
]) {
  const is = (r, on) =>
    r.shown === on &&
    r.marked === on &&
    !r.pressed &&
    r.name === `${on ? "Hide" : "Show"} ${name}` &&
    r.tip.includes(`${r.name}`) &&
    r.tip.includes(`(${key})`);
  let r = await part(cls, what);
  check(`${name} button at first`, is(r, true), r);
  await p.click(cls);
  r = await part(cls, what);
  check(`${name} button hides it`, is(r, false), r);
  await p.keyboard.press(key);
  r = await part(cls, what);
  check(`${name} button after the key`, is(r, true), r);
}
await p.close();

// On a phone the hint button is only in the list, unless the page asks for it.
for (const [list, want] of [
  [null, false],
  [["zoom", "hint", "help"], true],
]) {
  const q = await go(list, {
    width: 390,
    height: 760,
    hasTouch: true,
    isMobile: true,
  });
  const got = await q.$eval(".panzoom-hint-line", (b) => b.checkVisibility());
  check(`hint button on a phone for ${list}`, got === want, got);
  const rows = await q.$eval(
    ".panzoom-toolbar",
    (t) =>
      new Set(
        [...t.querySelectorAll("button")]
          .filter((b) => b.checkVisibility())
          .map((b) => Math.round(b.getBoundingClientRect().top)),
      ).size,
  );
  check(`one row on a phone for ${list}`, rows === 1, rows);
  await q.close();
}

// The focus ring of a button takes the outline of bare icons, if set.
{
  const q = await go();
  const ring = async (color) => {
    await q.$eval(
      ".panzoom-overlay",
      (o, c) => o.style.setProperty("--panzoom-toolbar-outline", c),
      color,
    );
    await q.keyboard.press("Shift");
    await q.focus(".panzoom-zoom-in");
    return q.$eval(
      ".panzoom-zoom-in",
      (b) => getComputedStyle(b).boxShadow.match(/rgba?\([^)]*\)/g) || [],
    );
  };
  const quarto = "rgb(255, 255, 255)"; // Quarto's own, in the page color
  let r = await ring("rgba(0, 0, 0, 0.8)");
  const dark = "rgba(0, 0, 0, 0.8)";
  check("outlined focus ring", r.join() === [dark, dark, quarto].join(), r);
  r = await ring("transparent");
  const none = "rgba(0, 0, 0, 0)";
  check("no outline by default", r.join() === [none, none, quarto].join(), r);
  await q.close();
}

// Every button on a phone, in a gallery (with a counter), for each place.
const PLACES = [
  "bottom-right",
  "bottom-left",
  "bottom",
  "top-right",
  "top-left",
  "top",
];
const checkPhone = async (width, height, place) => {
  const q = await go(
    ALL,
    { width, height, hasTouch: true, isMobile: true },
    place,
    "examples/b-mixed-r.html",
    "section[data-number='4'] #fig-md-a img",
  );
  const r = await q.evaluate(() => {
    const box = (s) =>
      document.querySelector(`.panzoom-overlay ${s}`).getBoundingClientRect();
    const t = box(".panzoom-toolbar");
    const hits = (o) =>
      o.width > 0 &&
      t.left < o.right &&
      o.left < t.right &&
      t.top < o.bottom &&
      o.top < t.bottom;
    const buttons = [
      ...document.querySelectorAll(".panzoom-toolbar button"),
    ].map((b) => b.getBoundingClientRect());
    return {
      box: [t.left, t.top, t.right, t.bottom].map(Math.round),
      on: buttons.every(
        (b) =>
          b.left >= 0 &&
          b.right <= innerWidth &&
          b.top >= 0 &&
          b.bottom <= innerHeight,
      ),
      size: Math.min(...buttons.filter((b) => b.width).map((b) => b.width)),
      close: hits(box(".panzoom-close")),
      counter: hits(box(".panzoom-counter")),
      band: hits(box(".panzoom-panel")),
    };
  });
  check(
    `${place} on ${width} by ${height}`,
    r.on && !r.close && !r.counter && !r.band && r.size > 43,
    r,
  );
  await q.close();
};
for (const [width, height] of [
  [390, 760],
  [320, 568],
])
  await Promise.all(PLACES.map((place) => checkPhone(width, height, place)));

// The counter on a wide screen, for each place of the toolbar and side of the
// caption: clear of the toolbar and the caption.
const checkCounter = async (place, side) => {
  const q = await go(
    ALL,
    null,
    place,
    "examples/b-mixed-r.html",
    "section[data-number='4'] #fig-md-a img",
    side,
  );
  const r = await q.evaluate((side) => {
    const o = document.querySelector(".panzoom-overlay");
    const box = (s) => o.querySelector(s).getBoundingClientRect();
    const c = box(".panzoom-counter");
    const hits = (b) =>
      b.width > 0 &&
      c.left < b.right &&
      b.left < c.right &&
      c.top < b.bottom &&
      b.top < c.bottom;
    return {
      side: o.classList.contains(`panzoom-desc-${side}`),
      shown: c.width > 0,
      toolbar: hits(box(".panzoom-toolbar")),
      band: hits(box(".panzoom-panel")),
    };
  }, side);
  check(
    `counter with the toolbar at ${place}, caption ${side}`,
    r.side && r.shown && !r.toolbar && !r.band,
    r,
  );
  await q.close();
};
for (const side of ["bottom", "top", "left", "right"])
  await Promise.all(PLACES.map((place) => checkCounter(place, side)));

await browser.close();
server.close();
console.log(failed ? `toolbar: ${failed} FAILED` : "toolbar ok");
if (failed) process.exitCode = 1;
