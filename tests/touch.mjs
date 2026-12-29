/*
  Touch checks: the viewer on an emulated phone, driven with real
  multi-finger touch events (Chrome DevTools' Input.dispatchTouchEvent,
  which Chrome turns into pointer events, as on a phone).

  On a 390 × 844 touch screen, with the rendered site (render first):
  - tap: a tap on a marked image opens the viewer;
  - pinch: two fingers spreading apart zoom in, and the image stays on
    screen (its edges at the screen's, less the margin, where it is
    larger; whole where it is smaller);
  - drag: one finger pans a zoomed image;
  - pinch with a resting finger: a pinch whose other finger rests on the
    background, lifted first, must not close the viewer;
  - swipe: a sideways swipe on a gallery image at its opening size shows
    the next image; a swipe right on the first image stays there, even
    with `loop`; a swipe down closes the viewer;
  - double-tap: zooms in 2 times at the opening view, at the spot tapped,
    and returns a zoomed image to its opening view;
  - tap the background: closes the viewer;
  - toolbar: a tap on + zooms in and one on reset goes back; with no input
    for 3 s it fades out, and a tap on it then only brings it back; a
    button with keyboard focus keeps it;
  - hint: a viewer opened by a tap has a hint line that names the touch
    gestures, and a tap on the hint button hides it; one opened with the
    mouse names the mouse controls.
  - the list of all controls takes at most half the screen, with the image
    whole in the space above it, and the image goes back when it closes;
  - copy link: from the list and from the toolbar, it copies and the message
    shows, not covered by the list; a tap on the message leaves the list open;
  - caption position: a caption set beside the image (desc-position left
    or right) shows below it, as lightbox does on narrow screens.

  Emulation can't show quirks of real devices (Safari on iOS especially):
  check on a phone too.

  Usage, from tests/:
    npm run touch
*/
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { settle, steady, until } from "./still.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.resolve(HERE, "..", "docs");
const CHROME =
  process.env.CHROME ||
  path.join(
    os.homedir(),
    ".local/share/quarto/chrome-headless-shell/chrome-headless-shell-linux64/chrome-headless-shell",
  );
const PHONE = {
  width: 390,
  height: 844,
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
};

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

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Touch input. `fingers` are the points down after the event, by id; a
// touchEnd with fewer points lifts the missing ones.
async function touch(cdp, type, fingers) {
  await cdp.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: fingers.map((f) => ({
      x: f.x,
      y: f.y,
      id: f.id,
      radiusX: 4,
      radiusY: 4,
      force: 1,
    })),
  });
}
async function tap(cdp, x, y) {
  await touch(cdp, "touchStart", [{ id: 1, x, y }]);
  await wait(40);
  await touch(cdp, "touchEnd", []);
}
// Moves the fingers from `from` to `to` (same ids) in `steps` steps.
async function move(cdp, from, to, steps = 10) {
  for (let i = 1; i <= steps; i++) {
    await touch(
      cdp,
      "touchMove",
      from.map((f, k) => ({
        id: f.id,
        x: f.x + ((to[k].x - f.x) * i) / steps,
        y: f.y + ((to[k].y - f.y) * i) / steps,
      })),
    );
    await wait(16);
  }
}

// The viewer's state: open, gallery counter, scale, the image's box and
// the space it is shown in (the screen above the caption band, as
// panzoom.js's area()).
async function state(page) {
  return page.evaluate(() => {
    const o = document.querySelector(".panzoom-overlay.open");
    if (!o) return { open: false };
    const img = o.querySelector("img"),
      r = img.getBoundingClientRect();
    const m = /scale\(([-\d.e]+)\)/.exec(img.style.transform);
    const c = o.querySelector(".panzoom-counter");
    const h = o.clientHeight - o.querySelector(".panzoom-panel").offsetHeight;
    return {
      open: true,
      counter: c.hidden ? "" : c.textContent,
      scale: m ? +m[1] : null,
      left: r.left,
      right: r.right,
      top: r.top,
      bottom: r.bottom,
      w: o.clientWidth,
      h,
      margin: 0.025 * Math.min(o.clientWidth, h),
    };
  });
}
// On screen, as the viewer keeps it: where the image is larger than the
// space along an axis, it covers it to within the margin; where smaller,
// it is wholly inside.
function contained(s) {
  const tol = 1.5;
  const axis = (lo, hi, size, m) =>
    hi - lo > size
      ? lo <= m + tol && hi >= size - m - tol
      : lo >= -tol && hi <= size + tol;
  return (
    axis(s.left, s.right, s.w, s.margin) && axis(s.top, s.bottom, s.h, s.margin)
  );
}

async function openImage(page, cdp, selector) {
  const handle = await page.$(selector);
  if (!handle) throw new Error(`no image ${selector}`);
  await steady(page, selector);
  const b = await handle.boundingBox();
  await tap(cdp, b.x + b.width / 2, b.y + b.height / 2);
  await until(page, () => document.querySelector(".panzoom-overlay.open"));
  await settle(page);
  return state(page);
}

// The message in the middle of the viewer, whether nothing covers it, and
// what was copied. Taps can go through it, so it takes them for a moment
// here, to be found at its place.
async function message(page) {
  return page.evaluate(() => {
    const m = document.querySelector(".panzoom-status"),
      r = m.getBoundingClientRect(),
      x = r.left + r.width / 2,
      y = r.top + r.height / 2;
    m.style.pointerEvents = "auto";
    const onTop = r.width > 0 && document.elementFromPoint(x, y) === m;
    m.style.pointerEvents = "";
    return { text: m.textContent, onTop, x, y, copied: !!window.__copied };
  });
}

// A point on the background: below the image, above the caption band,
// or failing that above it (clear of the counter and close button).
// Checked in the page: what is at the point must be the overlay itself.
async function background(page, s) {
  const p =
    s.h - s.bottom > 30
      ? { x: s.w / 2, y: (s.bottom + s.h) / 2 }
      : { x: s.w / 2, y: Math.max(70, s.top / 2) };
  const hit = await page.evaluate(
    (x, y) => {
      const el = document.elementFromPoint(x, y);
      return el?.classList.contains("panzoom-overlay");
    },
    p.x,
    p.y,
  );
  if (!hit)
    throw new Error(
      `no background at ${Math.round(p.x)}, ${Math.round(p.y)}: the image covers it`,
    );
  return p;
}
// Back to the opening view (the 0 key; a phone would double-tap).
async function reset(page) {
  await page.keyboard.press("0");
  await settle(page);
  return state(page);
}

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
  await page.setViewport(PHONE);
  const cdp = await page.createCDPSession();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  // A standard plot (page B, case 9): tap, pinch, drag, double-tap, tap outside.
  await page.goto(`${base}b-mixed-r.html`, { waitUntil: "networkidle0" });
  let s = await openImage(page, cdp, "section[data-number='9'] img.panzoom");
  check(
    "tap opens the viewer",
    s.open,
    s.open ? `scale ${s.scale?.toFixed(3)}` : "viewer not open",
  );
  const opening = s.scale;
  const cx = s.w / 2,
    cy = (s.top + s.bottom) / 2;

  // At the opening view, a double-tap zooms in 2 times, and the image point
  // under the finger stays there. Wait past the double-tap time first, so
  // the tap that opened the viewer doesn't count.
  {
    const tx = cx + 30,
      ty = cy + 10;
    const fx = (tx - s.left) / (s.right - s.left),
      fy = (ty - s.top) / (s.bottom - s.top);
    await wait(400);
    await tap(cdp, tx, ty);
    await wait(120);
    await tap(cdp, tx, ty);
    await settle(page);
    const z = await state(page);
    const drift = Math.hypot(
      z.left + fx * (z.right - z.left) - tx,
      z.top + fy * (z.bottom - z.top) - ty,
    );
    check(
      "double-tap zooms in at the opening view",
      z.open &&
        opening != null &&
        z.scale != null &&
        Math.abs(z.scale - 2 * opening) < 1e-3 &&
        drift < 3,
      `scale ${opening?.toFixed(3)} -> ${z.scale?.toFixed(3)}, point moved ${drift.toFixed(1)} px`,
    );
    await wait(400);
    await reset(page);
  }

  // The toolbar: a tap on + zooms in 1.25 times, a tap on reset goes back.
  {
    const middle = (sel) =>
      page.$eval(sel, (e) => {
        const r = e.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });
    const zin = await middle(".panzoom-zoom-in");
    await tap(cdp, zin.x, zin.y);
    await settle(page);
    const z = await state(page);
    const rb = await middle(".panzoom-reset");
    await tap(cdp, rb.x, rb.y);
    await settle(page);
    const back = await state(page);
    check(
      "toolbar zooms in and resets",
      z.open &&
        opening != null &&
        Math.abs(z.scale - 1.25 * opening) < 1e-3 &&
        Math.abs(back.scale - opening) < 1e-3,
      `scale ${opening?.toFixed(3)} -> ${z.scale?.toFixed(3)} -> ${back.scale?.toFixed(3)}`,
    );

    // With no input for --panzoom-toolbar-fade-delay (3 s), the toolbar
    // fades out. A tap on + then only brings it back, and the next one
    // zooms in.
    const faded = () =>
      page.$eval(".panzoom-overlay", (o) => ({
        faded: o.classList.contains("panzoom-toolbar-faded"),
        opacity: getComputedStyle(o.querySelector(".panzoom-toolbar")).opacity,
      }));
    const fade = () =>
      page.waitForFunction(
        () =>
          document.querySelector(".panzoom-toolbar-faded") &&
          !document
            .querySelector(".panzoom-toolbar")
            .getAnimations()
            .some((a) => a.playState === "running"),
        { polling: "raf", timeout: 6000 },
      );
    await fade();
    const f0 = await faded();
    await tap(cdp, zin.x, zin.y);
    await settle(page);
    await until(
      page,
      () =>
        getComputedStyle(document.querySelector(".panzoom-toolbar")).opacity ===
        "1",
    );
    const f1 = await faded(),
      s1 = await state(page);
    await tap(cdp, zin.x, zin.y);
    await settle(page);
    const s2 = await state(page);
    check(
      "toolbar fades, and a tap only brings it back",
      f0.faded &&
        f0.opacity === "0" &&
        !f1.faded &&
        f1.opacity === "1" &&
        Math.abs(s1.scale - opening) < 1e-3 &&
        Math.abs(s2.scale - 1.25 * opening) < 1e-3,
      `faded ${f0.faded} (opacity ${f0.opacity}), after a tap ${f1.faded} (opacity ${f1.opacity}); scale ${s1.scale?.toFixed(3)} -> ${s2.scale?.toFixed(3)}`,
    );
    // A button with keyboard focus keeps the toolbar, faded or not.
    await page.keyboard.press("Shift");
    await page.focus(".panzoom-zoom-in");
    await fade();
    const f2 = await faded();
    check(
      "keyboard focus keeps the toolbar",
      f2.faded && f2.opacity === "1",
      `faded ${f2.faded}, opacity ${f2.opacity}`,
    );
    // Shown that way, a tap on reset works the first time.
    await tap(cdp, rb.x, rb.y);
    await settle(page);
    const s3 = await state(page);
    check(
      "a tap on the toolbar kept by focus works",
      Math.abs(s3.scale - opening) < 1e-3,
      `scale ${s2.scale?.toFixed(3)} -> ${s3.scale?.toFixed(3)}`,
    );
  }
  await touch(cdp, "touchStart", [
    { id: 1, x: cx - 30, y: cy },
    { id: 2, x: cx + 30, y: cy },
  ]);
  await move(
    cdp,
    [
      { id: 1, x: cx - 30, y: cy },
      { id: 2, x: cx + 30, y: cy },
    ],
    [
      { id: 1, x: cx - 150, y: cy },
      { id: 2, x: cx + 150, y: cy },
    ],
  );
  await touch(cdp, "touchEnd", []);
  await settle(page);
  s = await state(page);
  check(
    "pinch zooms in",
    s.open && opening != null && s.scale != null && s.scale > opening * 1.5,
    `scale ${opening?.toFixed(3)} -> ${s.scale?.toFixed(3)}`,
  );
  check(
    "pinch keeps the image on screen",
    s.open && contained(s),
    `image ${Math.round(s.left)}..${Math.round(s.right)} × ${Math.round(s.top)}..${Math.round(s.bottom)} in ${s.w} × ${Math.round(s.h)}`,
  );

  const before = s;
  await touch(cdp, "touchStart", [{ id: 1, x: cx, y: cy }]);
  await move(
    cdp,
    [{ id: 1, x: cx, y: cy }],
    [{ id: 1, x: cx + 80, y: cy + 40 }],
  );
  await touch(cdp, "touchEnd", []);
  await settle(page);
  s = await state(page);
  const dx = s.left - before.left,
    dy = s.top - before.top;
  check(
    "one-finger drag pans",
    s.open && (Math.abs(dx) > 20 || Math.abs(dy) > 20) && contained(s),
    `moved ${Math.round(dx)}, ${Math.round(dy)} px`,
  );

  await tap(cdp, cx, cy);
  await wait(120);
  await tap(cdp, cx, cy);
  await settle(page);
  s = await state(page);
  check(
    "double-tap resets",
    s.open &&
      s.scale != null &&
      opening != null &&
      Math.abs(s.scale - opening) < 1e-3,
    `scale ${s.scale?.toFixed(3)}, opening ${opening?.toFixed(3)}`,
  );

  // Pinch with one finger resting on the background, lifted first.
  s = await reset(page);
  const rest = await background(page, s);
  const a0 = { id: 2, x: cx, y: cy },
    a1 = { id: 2, x: cx, y: Math.max(rest.y < cy ? cy + 120 : cy - 120, 10) };
  await touch(cdp, "touchStart", [{ id: 1, ...rest }]);
  await touch(cdp, "touchStart", [{ id: 1, ...rest }, a0]);
  await move(cdp, [{ id: 1, ...rest }, a0], [{ id: 1, ...rest }, a1]);
  await touch(cdp, "touchEnd", [a1]);
  await wait(60);
  await touch(cdp, "touchEnd", []);
  await settle(page);
  s = await state(page);
  check(
    "pinch with a resting finger (down first) keeps the viewer open",
    s.open,
    s.open ? `scale ${s.scale?.toFixed(3)}` : "the viewer closed",
  );

  // The same, the resting finger down second: the viewer tracks the last
  // finger down, so this is the order that could read as a tap outside.
  if (!s.open)
    s = await openImage(page, cdp, "section[data-number='9'] img.panzoom");
  s = await reset(page);
  await background(page, s);
  await touch(cdp, "touchStart", [a0]);
  await touch(cdp, "touchStart", [a0, { id: 1, ...rest }]);
  await move(cdp, [a0, { id: 1, ...rest }], [a1, { id: 1, ...rest }]);
  await touch(cdp, "touchEnd", [a1]);
  await wait(60);
  await touch(cdp, "touchEnd", []);
  await settle(page);
  s = await state(page);
  check(
    "pinch with a resting finger (down second) keeps the viewer open",
    s.open,
    s.open ? `scale ${s.scale?.toFixed(3)}` : "the viewer closed",
  );

  if (!s.open)
    s = await openImage(page, cdp, "section[data-number='9'] img.panzoom");
  s = await reset(page);
  // Open before the tap, or the check below would pass on its own.
  const tapFromOpen = s.open;
  const bg = await background(page, s);
  await tap(cdp, bg.x, bg.y);
  await settle(page);
  s = await state(page);
  check(
    "tap on the background closes",
    tapFromOpen && !s.open,
    tapFromOpen
      ? s.open
        ? "still open"
        : "closed"
      : "not open before the tap",
  );

  // A gallery (page B, case 4: subfigures): swipe left at the opening size.
  s = await openImage(page, cdp, "section[data-number='4'] img.panzoom");
  const first = s.counter;
  // Clear of the previous and next buttons at the screen's sides.
  const y = (s.top + s.bottom) / 2,
    x0 = s.w * 0.75,
    x1 = s.w * 0.25;
  await touch(cdp, "touchStart", [{ id: 1, x: x0, y }]);
  await move(cdp, [{ id: 1, x: x0, y }], [{ id: 1, x: x1, y }], 8);
  await touch(cdp, "touchEnd", []);
  await settle(page);
  s = await state(page);
  check(
    "swipe shows the next image",
    s.open && /^1 \//.test(first) && /^2 \//.test(s.counter),
    `${first} -> ${s.counter}`,
  );

  // Back on the first image, a swipe right stays there, though page B sets
  // `loop` (as lightbox: only the buttons and keys wrap).
  await page.click(".panzoom-prev");
  await settle(page);
  await touch(cdp, "touchStart", [{ id: 1, x: x1, y }]);
  await move(cdp, [{ id: 1, x: x1, y }], [{ id: 1, x: x0, y }], 8);
  await touch(cdp, "touchEnd", []);
  await settle(page);
  s = await state(page);
  check(
    "swipe right on the first image stays there",
    s.open && s.counter === first,
    `${first} -> ${s.counter}`,
  );

  // A swipe down of more than 30% of the screen height closes the viewer
  // (as lightbox).
  const y1 = y + 0.35 * PHONE.height;
  // Open before the swipe, or the check below would pass on its own.
  const swipeFromOpen = s.open;
  await touch(cdp, "touchStart", [{ id: 1, x: s.w / 2, y }]);
  await move(
    cdp,
    [{ id: 1, x: s.w / 2, y }],
    [{ id: 1, x: s.w / 2, y: y1 }],
    8,
  );
  await touch(cdp, "touchEnd", []);
  await settle(page);
  s = await state(page);
  check(
    "swipe down closes the viewer",
    swipeFromOpen && !s.open,
    swipeFromOpen
      ? s.open
        ? "still open"
        : "closed"
      : "not open before the swipe",
  );

  // Records what the viewer copies, in place of the clipboard.
  const recordCopies = () =>
    page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (t) => {
            window.__copied = t;
          },
        },
      });
    });
  // The hint line (page F, "Default hint", which has it): the touch
  // gestures after a tap, the mouse controls after a mouse click.
  const hintText = () =>
    page.evaluate(() => {
      const h = document.querySelector(".panzoom-overlay.open .panzoom-hint");
      return h && !h.hidden ? h.textContent : "";
    });
  await page.goto(`${base}f-cell-options-r.html`, {
    waitUntil: "networkidle0",
  });
  // Without the link button in the toolbar, "Copy link" is in the list.
  await page.evaluate(() => {
    window.PANZOOM_OPTIONS = {
      ...window.PANZOOM_OPTIONS,
      toolbarButtons: ["zoom", "reset", "caption", "help"],
    };
  });
  s = await openImage(page, cdp, "section#default-hint img.panzoom");
  const tapped = await hintText();
  check(
    "touch hint line after a tap",
    s.open && tapped.includes("pinch to zoom") && !tapped.includes("Esc"),
    s.open ? tapped || "hidden" : "viewer not open",
  );
  // A tap on the hint button lists all controls, with the touch gestures and
  // no keys, along the bottom of the screen. A tap on a row does what it
  // says. A tap outside closes the list, not the viewer.
  const at = (sel) =>
    page.$eval(sel, (e) => {
      const r = e.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
  const list = () =>
    page.evaluate(() => {
      const o = document.querySelector(".panzoom-overlay.open"),
        x = o?.querySelector(".panzoom-sheet");
      if (!x || x.hidden) return { viewer: !!o, list: false };
      const r = x.getBoundingClientRect();
      return {
        viewer: true,
        list: true,
        text: x.textContent,
        keys: [...x.querySelectorAll("kbd")].some((k) => k.checkVisibility()),
        across: r.left === 0 && Math.abs(r.right - o.clientWidth) < 1,
        atBottom: Math.abs(r.bottom - o.clientHeight) < 1,
        room: r.top > 100,
      };
    });
  let p = await at(".panzoom-hint-toggle");
  await tap(cdp, p.x, p.y);
  await settle(page);
  const listed = await list();
  check(
    "hint button tap lists the controls and gestures",
    listed.list &&
      listed.text.includes("Pinch to zoom") &&
      !listed.keys &&
      listed.across &&
      listed.atBottom &&
      listed.room,
    JSON.stringify(listed),
  );
  const scale0 = (await state(page)).scale;
  p = await at(".panzoom-sheet-rows button");
  await tap(cdp, p.x, p.y);
  await settle(page);
  const scale1 = (await state(page)).scale;
  check(
    "a tap on Zoom in zooms, list still open",
    scale1 > scale0 && (await list()).list,
    `${scale0} to ${scale1}`,
  );
  // The image lies above the list, also after a turn, and goes back to its
  // opening view when the list closes.
  const above = () =>
    page.evaluate(() => {
      const q = (x) => document.querySelector(x).getBoundingClientRect();
      const i = q(".panzoom-overlay > img"),
        x = q(".panzoom-sheet");
      return {
        ok: i.top >= 0 && i.bottom <= x.top + 1 && i.height > 50,
        image: [i.top, i.bottom].map(Math.round),
        list: Math.round(x.top),
        half: x.height <= innerHeight / 2 + 1,
      };
    });
  await page.keyboard.press("0");
  await settle(page);
  const lies = await above();
  await page.keyboard.press("r");
  await settle(page);
  const turnedLies = await above();
  await page.keyboard.press("0");
  await settle(page);
  check(
    "the list takes half the screen, the image lies above it",
    lies.ok && lies.half && turnedLies.ok,
    JSON.stringify({ lies, turnedLies }),
  );
  // On a small phone on its side, "Link copied" shows over the list, and a tap
  // on it reaches the row below it, so the list stays open.
  await page.setViewport({ ...PHONE, width: 568, height: 320 });
  await settle(page);
  await recordCopies();
  p = await page.evaluate(() => {
    const b = [...document.querySelectorAll(".panzoom-sheet-rows button")].find(
      (x) => x.textContent.startsWith("Copy link"),
    );
    b.scrollIntoView({ block: "center" });
    const r = b.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await tap(cdp, p.x, p.y);
  await until(
    page,
    () => document.querySelector(".panzoom-status").textContent !== "",
  );
  const told = await message(page);
  check(
    "Copy link in the list copies, with the message over the list",
    told.copied && told.text === "Link copied" && told.onTop,
    JSON.stringify(told),
  );
  await tap(cdp, told.x, told.y);
  await settle(page);
  check(
    "a tap on the message leaves the list open",
    told.text !== "" && (await list()).list,
    JSON.stringify(await list()),
  );
  await page.setViewport(PHONE);
  await settle(page);
  await page.keyboard.press("0");
  await settle(page);
  await tap(cdp, 60, 60);
  await settle(page);
  const outside = await list();
  check(
    "a tap outside closes the list, not the viewer",
    outside.viewer && !outside.list,
    JSON.stringify(outside),
  );
  const scale2 = (await state(page)).scale;
  check(
    "the image is back at its opening view after the list",
    Math.abs(scale2 - scale0) < 1e-4,
    `${scale0}, then ${scale2}`,
  );
  // The same from the default toolbar, which has the button.
  await page.keyboard.press("Escape");
  await settle(page);
  await page.reload({ waitUntil: "networkidle0" });
  await recordCopies();
  await openImage(page, cdp, "section#default-hint img.panzoom");
  p = await at(".panzoom-share");
  await tap(cdp, p.x, p.y);
  await until(
    page,
    () => document.querySelector(".panzoom-status").textContent !== "",
  );
  const toldBare = await message(page);
  check(
    "Copy link in the toolbar copies and says so",
    toldBare.copied && toldBare.text === "Link copied" && toldBare.onTop,
    JSON.stringify(toldBare),
  );
  await page.keyboard.press("Escape");
  await settle(page);
  await page.click("section#default-hint img.panzoom");
  await settle(page);
  const clicked = await hintText();
  check(
    "mouse hint line after a mouse click",
    clicked.includes("scroll to zoom"),
    clicked || "hidden",
  );
  await page.keyboard.press("Escape");
  await settle(page);

  // A caption set beside the image (page F, "Caption beside the image":
  // `desc-position: right`) shows below it on a phone, as lightbox does on
  // narrow screens.
  s = await openImage(
    page,
    cdp,
    "section#caption-beside-the-image img.panzoom",
  );
  const side = await page.evaluate(() => {
    const o = document.querySelector(".panzoom-overlay.open");
    const f = o?.querySelector(".panzoom-panel").getBoundingClientRect();
    return (
      o && {
        bottom: o.classList.contains("panzoom-desc-bottom"),
        atBottom: Math.abs(f.bottom - o.clientHeight) < 1,
      }
    );
  });
  check(
    "caption below the image on a phone",
    s.open && side.bottom && side.atBottom,
    s.open
      ? side.bottom && side.atBottom
        ? "below"
        : "not below"
      : "viewer not open",
  );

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
    ? `${failed} of ${results.length} touch checks FAILED`
    : `all ${results.length} touch checks ok`,
);
process.exit(failed ? 1 : 0);
