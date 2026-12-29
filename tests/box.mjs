/*
  Shift+drag, on the front page and page B (render first): it draws a box, and
  the boxed part of the image fills the space for it:
  - at the opening view, zoomed in, turned and flipped, at most at max-zoom,
    and with a glide unless motion is reduced;
  - a box over the whole height of a flat image leaves it in the middle;
  - only the part of the box over the image counts, and a box beside the image
    or of a few px does nothing;
  - Esc, a lost release and a pointercancel drop the box, and the viewer stays;
  - it never pans, changes the image or closes the viewer, and a drag without
    Shift, by touch, or from a control or the caption draws no box;
  - reset goes back to the opening view.

  Usage, from tests/:
    npm run box
*/
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { settle, still } from "./still.mjs";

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

const go = async (file, sel, motion) => {
  const page = await browser.newPage();
  await page.setViewport({ width: 1200, height: 800 });
  await page.emulateMediaFeatures(
    motion ? [] : [{ name: "prefers-reduced-motion", value: "reduce" }],
  );
  page.on("pageerror", (e) =>
    check(`script error on ${file}`, false, e.message),
  );
  await page.goto(base + file, { waitUntil: "load" });
  await page.evaluate((sel) => {
    window.QuartoPanzoom.open(document.querySelector(sel));
  }, sel);
  await page.waitForSelector(".panzoom-overlay.open img[data-fit]");
  await still(page);
  return page;
};
// The image as drawn (its middle and its matrix), the space for it (above the
// caption band), and what a box could change by mistake.
const look = (page) =>
  page.evaluate(() => {
    const o = document.querySelector(".panzoom-overlay"),
      img = o.querySelector("img"),
      q = img.getBoundingClientRect(),
      m = new DOMMatrix(getComputedStyle(img).transform);
    return {
      open: o.classList.contains("open"),
      box: !o.querySelector(".panzoom-box").hidden,
      counter: o.querySelector(".panzoom-counter").textContent,
      cursor: getComputedStyle(img).cursor,
      s: Math.hypot(m.a, m.b),
      m: [m.a, m.b, m.c, m.d],
      l: q.left,
      r: q.right,
      t: q.top,
      b: q.bottom,
      cx: q.x + q.width / 2,
      cy: q.y + q.height / 2,
      w: o.clientWidth,
      h: o.querySelector(".panzoom-panel").getBoundingClientRect().top,
    };
  });
// Where a point on the screen in view `v` is in view `w`: the same spot of the
// image.
const moved = (v, w, [x, y]) => {
  const [a, b, c, d] = v.m,
    det = a * d - b * c,
    X = x - v.cx,
    Y = y - v.cy,
    px = (d * X - c * Y) / det,
    py = (a * Y - b * X) / det;
  return [w.cx + w.m[0] * px + w.m[2] * py, w.cy + w.m[1] * px + w.m[3] * py];
};
// Draws from (x0, y0) to (x1, y1) with Shift, up to the release.
const draw = async (page, [x0, y0, x1, y1]) => {
  await page.keyboard.down("Shift");
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, { steps: 3 });
  await page.mouse.move(x1, y1, { steps: 3 });
};
const release = async (page) => {
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await still(page);
  return look(page);
};
const boxZoom = async (page, sides) => {
  await draw(page, sides);
  return release(page);
};
const press = async (page, ...list) => {
  for (const k of list) await page.keyboard.press(k);
  await still(page);
  return look(page);
};
const same = (v, w) =>
  w.open &&
  !w.box &&
  v.counter === w.counter &&
  [..."lrtbs"].every((k) => Math.abs(v[k] - w[k]) < 0.6);
// Whether the part of view `v` in the box fills the space in view `w`: it is in
// the middle, inside the space, and as wide or as tall as it.
const fills = (v, w, [x0, y0, x1, y1]) => {
  const [l, t] = moved(v, w, [Math.min(x0, x1), Math.min(y0, y1)]),
    [r, b] = moved(v, w, [Math.max(x0, x1), Math.max(y0, y1)]);
  return {
    ok:
      w.open &&
      !w.box &&
      Math.abs(l + r - w.w) < 4 &&
      Math.abs(t + b - w.h) < 4 &&
      Math.min(Math.abs(l), Math.abs(t)) < 2 &&
      Math.min(l, t) > -2,
    corners: [l, t, r, b],
    space: [w.w, w.h],
    s: [v.s, w.s],
  };
};
// A box `wide` px wide around (x, y), in the shape of the space.
const shaped = (v, x, y, wide) => {
  const tall = (wide * v.h) / v.w;
  return [x - wide / 2, y - tall / 2, x + wide / 2, y + tall / 2];
};

const page = await go("index.html", "img.panzoom");
const start = await look(page);

// Each view first, then a box in the shape of the space, a wide one, and a
// tall one drawn from its bottom right corner.
for (const [name, ...keys] of [
  ["opening view"],
  ["zoomed in", "+", "+", "+", "ArrowRight", "ArrowUp"],
  ["turned right", "r"],
  ["turned left, zoomed in", "R", "+", "+", "+"],
  ["flipped", "f"],
  ["turned and flipped, zoomed in", "r", "f", "+", "+"],
]) {
  const x = 590,
    y = start.h / 2 + 30;
  for (const [shape, sides] of [
    ["even box", shaped(start, x, y, 200)],
    ["wide box", [x - 100, y - 20, x + 100, y + 20]],
    ["tall box", [x + 30, y + 110, x - 30, y - 110]],
  ]) {
    await press(page, "0");
    for (const k of keys) {
      const pan = k.startsWith("Arrow");
      if (pan) await page.keyboard.down("Control");
      await press(page, k);
      if (pan) await page.keyboard.up("Control");
    }
    const v = await look(page);
    const w = await boxZoom(page, sides);
    const got = fills(v, w, sides);
    check(`${name}: the ${shape} fills the space`, got.ok, got);
    if (shape === "even box")
      check(
        `${name}: all four sides of the even box`,
        [0, 0, w.w, w.h].every((p, i) => Math.abs(p - got.corners[i]) < 2),
        got,
      );
  }
}
const isStart = async (name) => {
  const v = await look(page);
  check(name, same(start, v), v);
};
await press(page, "0");
await isStart("0 goes back");
await boxZoom(page, shaped(start, 600, 300, 280));
check("zoomed for the reset button", !same(start, await look(page)));
await page.click(".panzoom-reset");
await still(page);
await isStart("the reset button goes back");

// While it is drawn: the outline from corner to corner, and nothing moves.
await draw(page, [500, 200, 700, 320]);
let v = await look(page);
const outline = await page.$eval(".panzoom-box", (b) => {
  const q = b.getBoundingClientRect();
  return [q.left, q.top, q.right, q.bottom, b.ariaHidden].join();
});
check("the outline", outline === "500,200,700,320,true", outline);
check(
  "the image stays meanwhile",
  v.box && same(start, { ...v, box: false }),
  v,
);
check("crosshair", v.cursor === "crosshair", v.cursor);
// Esc: the box goes, and the rest of the drag does nothing.
await page.keyboard.press("Escape");
v = await look(page);
check("Esc drops the box only", same(start, v), v);
await page.mouse.move(400, 400, { steps: 3 });
check("no box after Esc", !(await look(page)).box);
v = await release(page);
check("the release after Esc does nothing", same(start, v), v);
await page.mouse.move(410, 400);
v = await look(page);
check("no crosshair without Shift", v.cursor === "grab", v.cursor);

// A pointercancel, and a release the page never got: the pointer moves on with
// no button down.
for (const [name, type] of [
  ["pointercancel", "pointercancel"],
  ["lost release", "pointermove"],
]) {
  await draw(page, [500, 200, 700, 320]);
  await page.evaluate((type) => {
    document.dispatchEvent(
      new PointerEvent(type, {
        pointerId: 1,
        pointerType: "mouse",
        clientX: 650,
        clientY: 300,
      }),
    );
  }, type);
  v = await look(page);
  check(`${name} drops the box`, same(start, v), v);
  v = await release(page);
  check(`the release after a ${name} does nothing`, same(start, v), v);
}

// Tiny, on the image and beside it, where a click closes; and beside it.
for (const [name, sides] of [
  ["tiny box", [600, 300, 602, 302]],
  ["click with Shift", [600, 300, 600, 300]],
  ["tiny box on the background", [20, 300, 22, 301]],
  ["click with Shift on the background", [20, 300, 20, 300]],
  ["box beside the image", [10, 100, start.l - 10, 400]],
]) {
  v = await boxZoom(page, sides);
  check(`${name} does nothing`, same(start, v), v);
  // Not a double-click with the next one.
  await page.mouse.click(600, start.h + 5, { button: "middle" });
}
// Partly off the image, from the background beside it (on its side, for the
// room): only the part over it counts.
const side = await press(page, "r");
v = await boxZoom(page, [side.l - 200, 200, side.l + 150, 320]);
{
  const part = [side.l, 200, side.l + 150, 320],
    [l, t] = moved(side, v, part.slice(0, 2)),
    [r, b] = moved(side, v, part.slice(2)),
    most = Math.min(v.w / 150, v.h / 120);
  // The image's own side stops at its margin, so not quite in the middle.
  check(
    "a box partly off the image zooms to the part on it",
    side.l > 210 &&
      Math.abs(v.s / side.s - most) < 0.02 &&
      Math.abs(t) < 2 &&
      Math.abs(b - v.h) < 2 &&
      l > -2 &&
      r < v.w + 2,
    { corners: [l, t, r, b], s: [side.s, v.s], most },
  );
}
// In a tall window, a box over the whole height of the image, from above it to
// below it: as wide as the window then, the image is still shorter than the
// space, and stays in the middle of it, also when a key zooms on.
{
  const p = await go("index.html", "img.panzoom");
  await p.setViewport({ width: 700, height: 1100 });
  await still(p);
  const whole = await look(p),
    part = [250, whole.t, 600, whole.b],
    w = await boxZoom(p, [250, whole.t - 40, 600, whole.b + 40]),
    got = fills(whole, w, part);
  check(
    "a box over the whole height of a flat image",
    got.ok && w.s > whole.s * 1.5 && w.b - w.t < w.h - 20,
    got,
  );
  const on = await press(p, "-");
  check(
    "zoomed out a step, it is still in the middle of the height",
    on.s < w.s && Math.abs(on.t + on.b - on.h) < 4,
    { w, on },
  );
  await p.close();
}
// Max-zoom, and a box at max-zoom, which only centers.
await press(page, "0");
const max = await page.evaluate(() => window.PANZOOM_OPTIONS?.maxZoom);
v = await boxZoom(page, [600, 300, 612, 308]);
check("max-zoom", max > 1 && Math.abs(v.s - max) < 1e-6, [max, v.s]);
{
  const w = await boxZoom(page, [300, 200, 340, 240]),
    [x, y] = moved(v, w, [320, 220]);
  check(
    "at max-zoom, a box moves to the middle",
    Math.abs(w.s - max) < 1e-6 &&
      Math.abs(x - w.w / 2) < 2 &&
      Math.abs(y - w.h / 2) < 2,
    [x, y, w],
  );
}
// Drags without Shift as before: one pans. Shift+scroll pans sideways.
const drag = async (page, [x0, y0, x1, y1]) => {
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x1, y1, { steps: 5 });
  const during = await look(page);
  await page.mouse.up();
  await still(page);
  return { during, end: await look(page) };
};
v = await look(page);
let d = await drag(page, [600, 300, 560, 330]);
check(
  "a drag pans",
  !d.during.box &&
    Math.abs(d.end.l - v.l + 40) < 2 &&
    Math.abs(d.end.t - v.t - 30) < 2,
  [v, d],
);
v = await look(page);
await page.keyboard.down("Shift");
await page.mouse.wheel({ deltaY: 100 });
await page.keyboard.up("Shift");
await still(page);
d = await look(page);
check(
  "Shift+scroll pans sideways",
  Math.abs(d.l - v.l + 100) < 2 && Math.abs(d.t - v.t) < 1 && d.s === v.s,
  [v, d],
);
// From a control and from the caption band: no box.
await press(page, "0");
for (const sel of [".panzoom-toolbar", ".panzoom-panel"]) {
  const [x, y] = await page.$eval(sel, (el) => {
    const q = el.getBoundingClientRect();
    return [q.x + 3, q.y + 3];
  });
  await draw(page, [x, y, 600, 200]);
  v = await look(page);
  check(`no box from ${sel}`, !v.box, v);
  v = await release(page);
  check(`nothing zoomed from ${sel}`, same(start, v), v);
}
// By touch, with Shift held.
await page.evaluate(() => {
  for (const [type, x] of [
    ["pointerdown", 600],
    ["pointermove", 605],
  ])
    document.querySelector(".panzoom-overlay img").dispatchEvent(
      new PointerEvent(type, {
        pointerId: 7,
        pointerType: "touch",
        shiftKey: true,
        buttons: 1,
        clientX: x,
        clientY: 300,
        bubbles: true,
        cancelable: true,
      }),
    );
});
check("no box by touch", !(await look(page)).box);
await page.evaluate(() => {
  document.dispatchEvent(
    new PointerEvent("pointercancel", { pointerId: 7, pointerType: "touch" }),
  );
});
await still(page);
// The list of all controls names it.
await page.keyboard.press("?");
const line = await page.$eval(".panzoom-sheet-gestures", (l) => l.textContent);
check("in the list of all controls", line.includes("Shift+drag"), line);
await page.close();

// In a gallery, a drag as long as a swipe, sideways and down, changes no image
// and doesn't close; the same drags without Shift do. With a glide.
const g = await go(
  "examples/b-mixed-r.html",
  "section[data-number='4'] #fig-md-a img",
  true,
);
const g0 = await look(g);
check("a gallery", /^1 \/ [2-9]/.test(g0.counter), g0.counter);
const mid = [g0.cx, g0.cy];
for (const [name, sides] of [
  ["sideways", [mid[0] + 150, mid[1] - 20, mid[0] - 150, mid[1] + 20]],
  ["down", [mid[0] - 20, mid[1] - 100, mid[0] + 20, mid[1] + 100]],
]) {
  await draw(g, sides);
  // The release zooms from the next frame on; the class is there meanwhile.
  await g.evaluate(() => {
    window.__glided = false;
    new MutationObserver(() => {
      if (document.querySelector(".panzoom-moving")) window.__glided = true;
    }).observe(document.querySelector(".panzoom-overlay"), {
      attributeFilter: ["class"],
    });
  });
  v = await release(g);
  check(
    `${name}: same image, still open`,
    v.open && v.counter === g0.counter,
    v,
  );
  check(`${name}: zoomed`, v.s > g0.s * 1.2, [g0.s, v.s]);
  check(`${name}: glides`, await g.evaluate(() => window.__glided));
  await press(g, "0");
}
await drag(g, [mid[0] + 150, mid[1], mid[0] - 150, mid[1]]);
v = await look(g);
check("a drag sideways changes the image", v.counter.startsWith("2 "), v);
await drag(g, [v.cx, v.cy - 100, v.cx, v.cy + 150]);
await settle(g);
check("a drag down closes", !(await look(g)).open);
await g.close();

await browser.close();
server.close();
console.log(failed ? `box: ${failed} FAILED` : "box ok");
if (failed) process.exitCode = 1;
