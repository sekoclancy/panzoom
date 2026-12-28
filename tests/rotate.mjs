/*
  Rotate and flip, on the front page and page B (render first):
  - r and R turn the image a quarter clockwise and counterclockwise, and f
    flips it left to right, as seen on the screen, in any order;
  - on its side, the image fits the screen by its turned size, stays inside
    when panned, and zooms at the pointer;
  - zoomed in, a turn keeps the zoom and the spot in the middle;
  - reset (0 and the button) undoes the turn, a double-click keeps it;
    another image, or closing, undoes it;
  - a page that uses r, R or f for something else keeps its own;
  - the panel's rows do the same, and show the angle, and screen readers hear what happened.

  Usage, from tests/:
    npm run rotate
*/
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { still } from "./still.mjs";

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

// Whether turns and zooms glide on `page`, or are there at once.
const animate = (page, on) =>
  page.emulateMediaFeatures(
    on ? [] : [{ name: "prefers-reduced-motion", value: "reduce" }],
  );
const go = async (file, keys, sel = "img.panzoom", size) => {
  const page = await browser.newPage();
  await page.setViewport(size || { width: 1200, height: 800 });
  page.on("pageerror", (e) =>
    check(`script error on ${file}`, false, e.message),
  );
  await page.goto(base + file, { waitUntil: "load" });
  await page.evaluate(
    (sel, keys) => {
      if (keys) window.PANZOOM_OPTIONS = { ...window.PANZOOM_OPTIONS, keys };
      window.QuartoPanzoom.open(document.querySelector(sel));
    },
    sel,
    keys,
  );
  await page.waitForSelector(".panzoom-overlay.open img[data-fit]");
  await still(page);
  return page;
};
// The image as drawn: its box, and its matrix without the scale, such as
// "0 1 -1 0" for a quarter clockwise.
const look = (page) =>
  page.evaluate(() => {
    const img = document.querySelector(".panzoom-overlay.open img"),
      q = img.getBoundingClientRect(),
      m = new DOMMatrix(getComputedStyle(img).transform),
      s = Math.hypot(m.a, m.b);
    return {
      s,
      way: [m.a, m.b, m.c, m.d].map((x) => Math.round(x / s) + 0).join(" "),
      w: q.width,
      h: q.height,
      x: q.x,
      y: q.y,
      cx: q.x + q.width / 2,
      cy: q.y + q.height / 2,
      nw: img.naturalWidth,
      nh: img.naturalHeight,
      m: [m.a, m.b, m.c, m.d],
      spoken: document.querySelector(".panzoom-spoken").textContent,
      reset:
        document
          .querySelector(".panzoom-reset")
          .getAttribute("aria-disabled") !== "true",
    };
  });
const press = async (page, ...list) => {
  for (const k of list) await page.keyboard.press(k);
  await still(page);
  return look(page);
};
// The image pixel (from its center) at a screen point.
const pixel = (v, x, y) => {
  const [a, b, c, d] = v.m,
    det = a * d - b * c,
    X = x - v.cx,
    Y = y - v.cy;
  return [(d * X - c * Y) / det, (a * Y - b * X) / det];
};
const near = (p, q, by) => Math.hypot(p[0] - q[0], p[1] - q[1]) < by;

const page = await go("index.html");
// No glides on this page, for its many turns, except where one could change
// the result (three fast turns). They play on the other pages below.
await animate(page, false);
const start = await look(page);
check("upright at first", start.way === "1 0 0 1", start);
// What each key does to the image as it is on the screen.
const DOES = { r: "0 1 -1 0", R: "0 -1 1 0", f: "-1 0 0 1" };
const after = (way, key) => {
  const [a, b, c, d] = DOES[key].split(" ").map(Number),
    [e, f, g, h] = way.split(" ").map(Number);
  return [a * e + c * f, b * e + d * f, a * g + c * h, b * g + d * h]
    .map((x) => x + 0)
    .join(" ");
};
let way = start.way;
for (const keys of [
  "r",
  "r",
  "r",
  "r",
  "R",
  "Rrr",
  "f",
  "r",
  "R",
  "R",
  "f",
  "r",
  "f",
  "f",
  "R",
  "R",
]) {
  const v = await press(page, ...keys);
  for (const key of keys) way = after(way, key);
  const side = /^0/.test(way);
  check(`${keys} gives ${way}`, v.way === way, v.way);
  check(
    `${way} is whole, on the screen, in the middle`,
    v.x >= 0 &&
      v.y >= 0 &&
      v.x + v.w <= 1200 &&
      v.y + v.h <= 800 &&
      Math.abs(v.cx - 600) < 1 &&
      Math.abs(v.w - (side ? v.nh : v.nw) * v.s) < 1 &&
      Math.abs(v.h - (side ? v.nw : v.nh) * v.s) < 1,
    v,
  );
  check(
    `${way}: something to reset only if turned`,
    v.reset === (way !== start.way),
    v.reset,
  );
}
const v = await look(page);
check(
  "back as it was",
  v.way === start.way &&
    Math.abs(v.s - start.s) < 1e-6 &&
    Math.abs(v.cy - start.cy) < 0.6,
  [v, start],
);
await press(page, "r");
check(
  "turn is spoken",
  (await look(page)).spoken === "Rotated right",
  (await look(page)).spoken,
);

// On its side: the wheel zooms at the pointer, and pans stop at the ends.
const side = await look(page);
await page.mouse.move(640, 300);
for (let i = 0; i < 12; i++) await page.mouse.wheel({ deltaY: -120 });
await still(page);
let z = await look(page);
check("wheel zooms on its side", z.s > side.s * 1.5 && z.way === side.way, z);
if (z.w > 1200 && z.h > 800) {
  const before = pixel(z, 700, 350);
  await page.mouse.move(700, 350);
  await page.mouse.wheel({ deltaY: -120 });
  await still(page);
  z = await look(page);
  check(
    "the spot under the pointer stays",
    near(before, pixel(z, 700, 350), 2),
    [before, pixel(z, 700, 350)],
  );
} else check("zoomed past the screen", false, z);
for (const [key, far] of [
  ["ArrowRight", (q) => q.x + q.w > 1100 && q.x + q.w <= 1201],
  ["ArrowLeft", (q) => q.x < 100 && q.x >= -1],
  ["ArrowDown", (q) => q.y + q.h > 500 && q.y + q.h <= 801],
  ["ArrowUp", (q) => q.y < 100 && q.y >= -1],
]) {
  await page.keyboard.down("Control");
  for (let i = 0; i < 90; i++) await page.keyboard.press(key);
  await page.keyboard.up("Control");
  const q = await still(page).then(() => look(page));
  check(`panned to the end with ${key}`, far(q), q);
}
// Zoomed in, a turn keeps the zoom and the middle.
const mid = await page.evaluate(() => {
  const o = document.querySelector(".panzoom-overlay"),
    f = o.querySelector(".panzoom-panel"),
    top = f.offsetParent ? f.getBoundingClientRect().top : o.clientHeight;
  return [o.clientWidth / 2, top / 2];
});
await press(page, "0");
for (let i = 0; i < 12; i++) await page.keyboard.press("+");
await still(page);
await page.mouse.move(600, 300);
await page.mouse.down();
await page.mouse.move(560, 330, { steps: 4 });
await page.mouse.move(540, 345, { steps: 4 });
await page.mouse.up();
await still(page);
const z0 = await look(page);
for (const k of ["r", "f", "r", "f"]) {
  const a = await look(page),
    b = await press(page, k);
  check(
    `zoomed in, ${k} keeps the zoom and the middle`,
    Math.abs(a.s - b.s) < 1e-6 && near(pixel(a, ...mid), pixel(b, ...mid), 3),
    [a.s, b.s, pixel(a, ...mid), pixel(b, ...mid)],
  );
}
check("zoomed past the screen for that", z0.w > 1200 && z0.h > 800, z0);
// A double-click goes back to the opening view, still on its side; reset
// undoes the turn too, by the key and by the button, zoomed in or not.
const twice = async () => {
  await page.mouse.click(600, 300, { count: 2 });
  await still(page);
  return look(page);
};
await press(page, "0", "r", "+", "+");
z = await twice();
check(
  "a double-click keeps the turn",
  z.way === side.way && Math.abs(z.s - side.s) < 1e-6 && z.reset,
  z,
);
const isStart = (q) =>
  q.way === start.way && Math.abs(q.s - start.s) < 1e-6 && !q.reset;
for (const keys of [["r"], ["r", "r"], ["R"], ["f"], ["r", "f", "+", "+"]]) {
  await press(page, ...keys);
  z = await press(page, "0");
  check(`0 undoes ${keys.join(" ")}`, isStart(z), z);
  await press(page, ...keys);
  await page.click(".panzoom-reset");
  await still(page);
  z = await look(page);
  check(`the reset button undoes ${keys.join(" ")}`, isStart(z), z);
}
// Fast presses add up.
await animate(page, true);
z = await press(page, "r", "r", "r");
check("three fast turns", z.way === "0 -1 1 0", z.way);
z = await press(page, "0");
check("0 undoes three fast turns", isStart(z), z);
await animate(page, false);
// The panel.
await page.keyboard.press("?");
const rowOf = async (name) => {
  await page.evaluate((name) => {
    [...document.querySelectorAll(".panzoom-sheet-rows button")]
      .find((b) => b.textContent.startsWith(name))
      .click();
  }, name);
  await still(page);
  return look(page);
};
z = await rowOf("Rotate right");
check(
  "Rotate right row",
  z.way === "0 1 -1 0" && z.spoken === "Rotated right",
  z,
);
z = await rowOf("Rotate left");
check("Rotate left row", z.way === "1 0 0 1" && z.spoken === "Rotated left", z);
z = await rowOf("Flip");
const flipRow = () =>
  page.evaluate(() => {
    const b = [...document.querySelectorAll(".panzoom-sheet-rows button")].find(
      (x) => x.textContent.startsWith("Flip"),
    );
    return b.getAttribute("aria-pressed");
  });
check("Flip row", z.way === "-1 0 0 1" && (await flipRow()) === "true", z);
// The angle, on the row of its direction, and gone once reset.
const angles = () =>
  page.evaluate(() =>
    ["Rotate right", "Rotate left"]
      .map(
        (n) =>
          [...document.querySelectorAll(".panzoom-sheet-rows button")]
            .find((b) => b.textContent.startsWith(n))
            .querySelector(".panzoom-sheet-state").textContent,
      )
      .join("|"),
  );
await rowOf("Reset view");
check("no angle at first", (await angles()) === "|", await angles());
for (const [name, want] of [
  ["Rotate right", "90°|"],
  ["Rotate right", "180°|"],
  ["Rotate right", "|-90°"],
  ["Rotate right", "|"],
  ["Rotate left", "|-90°"],
  ["Rotate left", "180°|"],
  ["Reset view", "|"],
  ["Flip", "|"],
  ["Rotate right", "90°|"],
  ["Reset view", "|"],
]) {
  await rowOf(name);
  check(`${name} shows ${want}`, (await angles()) === want, await angles());
}
const kbd = await page.$$eval(".panzoom-sheet-rows button", (l) =>
  l
    .map((b) => b.querySelector("kbd").textContent)
    .filter((k) => /^(Shift.)?[rf]$/i.test(k)),
);
check("keys shown", kbd.join() === "r,Shift+r,f", kbd);
await page.keyboard.press("?");
// Closing undoes it.
await page.evaluate(() => window.QuartoPanzoom.close());
await still(page);
await page.evaluate(() => {
  window.QuartoPanzoom.open(document.querySelector("img.panzoom"));
});
await still(page);
z = await look(page);
check("upright when opened again", z.way === "1 0 0 1", z.way);
await page.close();

// Another image of the gallery.
const g = await go(
  "examples/b-mixed-r.html",
  null,
  "section[data-number='4'] #fig-md-a img",
);
await press(g, "r", "f");
await press(g, "ArrowRight");
z = await look(g);
check("the next image is upright", z.way === "1 0 0 1", z.way);
await g.close();

// The page's own keys come first, and any of these can be switched off.
const k = await go("index.html", {
  caption: ["r"],
  flip: false,
  "rotate-left": ["l"],
});
z = await press(k, "r");
const hid = await k.$eval(".panzoom-caption", (c) => c.offsetParent === null);
check("r is the page's own key", hid && z.way === "1 0 0 1", {
  hid,
  way: z.way,
});
z = await press(k, "f");
check("flip switched off", z.way === "1 0 0 1", z.way);
z = await press(k, "l");
check("rotate-left on another key", z.way === "0 -1 1 0", z.way);
await k.close();

// A phone, where a wide image gains by turning.
const p = await go("index.html", null, "img.panzoom", {
  width: 390,
  height: 760,
});
const p0 = await look(p),
  p1 = await press(p, "r");
check(
  "larger on its side on a phone",
  p1.s > p0.s * 1.3 && p1.x >= 0 && p1.x + p1.w <= 390,
  [p0, p1],
);
await p.close();

await browser.close();
server.close();
console.log(failed ? `rotate: ${failed} FAILED` : "rotate ok");
if (failed) process.exitCode = 1;
