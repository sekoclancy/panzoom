/*
  Links to an image as it shows: zoomed, panned, turned or flipped (render
  first). The copy button's link is opened in a new tab, and what is drawn there
  is compared with what was drawn when it was copied:
  - after each way to change the view: wheel, + and -, the toolbar, double-click,
    Shift+drag, dragging, scrolling and the arrow keys, r, R and f, the list of
    all controls, and on a phone a pinch, a double-tap and a finger drag;
  - on small, wide, tall and vector images, galleries, and slides;
  - in a window of another size: the same spot in the middle, at the same zoom
    beside the whole image, as far as max-zoom and the image's ends allow;
  - at the opening view, and back there by 0 or the reset button, the link is
    the short one. A double-click leaves a turn and flip in it, unless there
    is no toolbar. The address
    is always short;
  - a hidden caption or hint line isn't in the link: the page's own show;
  - in an opened link, 0 goes to the opening view, and the next image opens at
    its own; values that make no sense are ignored;
  - a caption that changes height late keeps the spot in the middle;
  - with no way to copy, a box shows the link.

  Usage, from tests/:
    npm run view
*/
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { settle, still, until } from "./still.mjs";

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
const launch = () =>
  puppeteer.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
const browser = await launch();

const DESKTOP = { width: 1200, height: 800 },
  PHONE = {
    width: 390,
    height: 700,
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  };
const VIEW = ["zoom", "x", "y", "rotate", "flip"];
// A page with motion reduced, so each change is drawn at once, and a clipboard
// that only notes what was copied.
const go = async (url, size = DESKTOP, motion = false, chrome = browser) => {
  const page = await chrome.newPage();
  await page.setViewport(size);
  if (!motion)
    await page.emulateMediaFeatures([
      { name: "prefers-reduced-motion", value: "reduce" },
    ]);
  page.on("pageerror", (e) =>
    check(`script error on ${url}`, false, e.message),
  );
  await page.evaluateOnNewDocument(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (t) => {
          window.__copied = t;
        },
      },
    });
  });
  await page.goto(url, { waitUntil: "load" });
  await settle(page);
  return page;
};
// The same in a Chrome of its own: a tab behind another gets no drags.
const drive = async (url, size) => {
  const page = await go(url, size, false, await launch());
  page.close = () => page.browser().close();
  return page;
};
// Opens the first marked image whose file has `name` in it.
const show = async (page, name) => {
  const found = await page.evaluate((name) => {
    const el = [...document.querySelectorAll("img.panzoom")].find(
      (x) =>
        x.checkVisibility() &&
        !x.closest(".panzoom-overlay") &&
        x.src.includes(name),
    );
    return !!el && window.QuartoPanzoom.open(el);
  }, name);
  check(`${name} is on the page`, found);
  await page.waitForSelector(".panzoom-overlay.open img[data-fit]");
  await settle(page);
};
// What is drawn: the image's middle and matrix, the space for it (`mid` is its
// middle), and the spot of the image there, as fractions of its own sides.
const look = (page) =>
  page.evaluate(() => {
    const o = document.querySelector(".panzoom-overlay.open");
    if (!o) return { open: false, url: location.href };
    const img = o.querySelector("img"),
      q = img.getBoundingClientRect(),
      m = new DOMMatrix(getComputedStyle(img).transform),
      band = o.querySelector(".panzoom-panel"),
      b = band.getBoundingClientRect(),
      c = o.classList;
    const space = { l: 0, t: 0, r: o.clientWidth, b: o.clientHeight };
    if (b.height) {
      if (c.contains("panzoom-desc-left")) space.l = b.right;
      else if (c.contains("panzoom-desc-right")) space.r = b.left;
      else if (c.contains("panzoom-desc-top")) space.t = b.bottom;
      else space.b = b.top;
    }
    const mid = [(space.l + space.r) / 2, (space.t + space.b) / 2],
      cx = q.x + q.width / 2,
      cy = q.y + q.height / 2,
      det = m.a * m.d - m.b * m.c,
      X = mid[0] - cx,
      Y = mid[1] - cy;
    return {
      open: true,
      url: location.href,
      src: img.src,
      counter: o.querySelector(".panzoom-counter").textContent,
      caption: !o.querySelector(".panzoom-caption").hidden,
      hint: !o.querySelector(".panzoom-hint").hidden,
      m: [m.a, m.b, m.c, m.d],
      s: Math.hypot(m.a, m.b),
      cx,
      cy,
      mid,
      space,
      box: { l: q.left, r: q.right, t: q.top, b: q.bottom },
      natural: [img.naturalWidth, img.naturalHeight],
      spot: [
        0.5 + (m.d * X - m.c * Y) / det / img.naturalWidth,
        0.5 + (m.a * Y - m.b * X) / det / img.naturalHeight,
      ],
    };
  });
const copy = async (page) => {
  await page.evaluate(() => {
    window.__copied = null;
    document.querySelector(".panzoom-share").click();
  });
  await until(page, () => window.__copied);
  return page.evaluate(() => window.__copied);
};
const paramsOf = (url) => {
  const u = new URL(url),
    hash = new URLSearchParams(u.hash.slice(1));
  return hash.has("panzoom") ? hash : u.searchParams;
};
const isShort = (url) => VIEW.every((k) => !paramsOf(url).has(k));
const near = (a, b, by) => a.every((v, k) => Math.abs(v - b[k]) <= by);
// The same picture on the screen.
const same = (a, b) =>
  b.open &&
  a.src === b.src &&
  a.counter === b.counter &&
  near(a.m, b.m, 1e-3) &&
  near([a.cx, a.cy], [b.cx, b.cy], 1.5);

const mouseAt = (page, v, dx, dy) =>
  page.mouse.move(v.mid[0] + dx, v.mid[1] + dy);
const press = async (page, ...keys) => {
  for (const k of keys) await page.keyboard.press(k);
};
const withKey = async (page, key, act) => {
  await page.keyboard.down(key);
  await act();
  await page.keyboard.up(key);
};
const wheel = async (page, v, n, by = -120) => {
  await mouseAt(page, v, 90, -40);
  for (let i = 0; i < n; i++) await page.mouse.wheel({ deltaY: by });
};
const drag = async (page, v, dx, dy) => {
  const was = await look(page);
  await mouseAt(page, v, 0, 0);
  await page.mouse.down();
  await page.mouse.move(v.mid[0] + dx, v.mid[1] + dy, { steps: 5 });
  await page.mouse.up();
  await still(page);
  check("a drag moves the image", !same(was, await look(page)), was);
};
const boxed = (page, v, w, h) =>
  withKey(page, "Shift", async () => {
    await mouseAt(page, v, -10, -20);
    await page.mouse.down();
    await page.mouse.move(v.mid[0] - 10 + w, v.mid[1] - 20 + h, { steps: 5 });
    await page.mouse.up();
  });
const button = (page, name) =>
  page.evaluate((name) => {
    document.querySelector(`.panzoom-overlay .${name}`).click();
  }, name);
const row = (page, text) =>
  page.evaluate((text) => {
    const r = [...document.querySelectorAll(".panzoom-sheet button")].find(
      (b) => b.textContent.includes(text),
    );
    r.click();
  }, text);

// Every way to change the view with a mouse and keyboard, alone and after one
// another.
const WAYS = {
  wheel: (p, v) => wheel(p, v, 4),
  "wheel in, some out": async (p, v) => {
    await wheel(p, v, 5);
    await wheel(p, v, 2, 120);
  },
  "+ key": (p) => press(p, "+", "+", "+"),
  "+ and - keys": (p) => press(p, "+", "+", "+", "-"),
  "+ to max-zoom": (p) => press(p, ...Array(25).fill("+")),
  "toolbar +": async (p) => {
    for (let i = 0; i < 4; i++) await button(p, "panzoom-zoom-in");
  },
  "double-click": async (p, v) => {
    await p.mouse.click(v.mid[0] + 60, v.mid[1] + 20, { count: 2 });
  },
  "Shift+drag": (p, v) => boxed(p, v, 120, 60),
  "Shift+drag, tall": (p, v) => boxed(p, v, 30, 90),
  "Shift+drag twice": async (p, v) => {
    await boxed(p, v, 200, 100);
    await still(p);
    await boxed(p, v, 300, 150);
  },
  "wheel, drag": async (p, v) => {
    await wheel(p, v, 6);
    await still(p);
    await drag(p, v, 70, -45);
  },
  "keys, Ctrl+arrows": async (p) => {
    await press(p, "+", "+", "+", "+", "+");
    await withKey(p, "Control", () => press(p, "ArrowRight", "ArrowDown"));
  },
  "wheel, Shift+scroll, Alt+scroll": async (p, v) => {
    await wheel(p, v, 6);
    await withKey(p, "Shift", () => p.mouse.wheel({ deltaY: 80 }));
    await withKey(p, "Alt", () => p.mouse.wheel({ deltaY: 60 }));
  },
  r: (p) => press(p, "r"),
  R: (p) => press(p, "R"),
  "r r": (p) => press(p, "r", "r"),
  f: (p) => press(p, "f"),
  "f r": (p) => press(p, "f", "r"),
  "r f": (p) => press(p, "r", "f"),
  "wheel, r": async (p, v) => {
    await wheel(p, v, 5);
    await press(p, "r");
  },
  "r, Shift+drag": async (p, v) => {
    await press(p, "r");
    await still(p);
    await boxed(p, v, 80, 60);
  },
  "R f, wheel, drag": async (p, v) => {
    await press(p, "R", "f");
    await wheel(p, v, 6);
    await still(p);
    await drag(p, v, -50, 60);
  },
  "f, Shift+drag, r, -": async (p, v) => {
    await press(p, "f");
    await still(p);
    await boxed(p, v, 90, 60);
    await still(p);
    await press(p, "r", "-");
  },
  "list of all controls": async (p) => {
    await press(p, "?");
    await row(p, "Zoom in");
    await row(p, "Zoom in");
    await row(p, "Rotate right");
    await row(p, "Flip");
    await press(p, "Escape");
  },
};
const BACK = {
  0: (p) => press(p, "0"),
  "reset button": (p) => button(p, "panzoom-reset"),
};

let links = 0;
// Opens `url` in a new tab, compares, and closes it.
const opens = async (name, url, want, size, motion) => {
  links++;
  const page = await go(url, size, motion);
  await until(page, () => document.querySelector(".panzoom-overlay.open"));
  await settle(page);
  const got = await look(page);
  check(`${name}: the link shows the same`, same(want, got), {
    url,
    want,
    got,
  });
  check(`${name}: the address stays short`, isShort(got.url), got.url);
  return page;
};
const each = async (file, image, names = Object.keys(WAYS)) => {
  const page = await drive(base + file);
  await show(page, image);
  const start = await look(page),
    plain = await copy(page);
  check(`${image}: short at the opening view`, isShort(plain), plain);
  for (const [k, name] of names.entries()) {
    const label = `${file} ${image}, ${name}`;
    await WAYS[name](page, await look(page));
    await still(page);
    const want = await look(page),
      url = await copy(page);
    check(`${label}: the view changed`, !same(start, want));
    check(`${label}: a link with the view`, !isShort(url), url);
    check(`${label}: the address stays short`, isShort(want.url), want.url);
    await (await opens(label, url, want)).close();
    const how = Object.keys(BACK)[k % 2];
    await BACK[how](page);
    await still(page);
    const back = await copy(page);
    check(`${label}, then ${how}: the short link`, back === plain, back);
    check(`${label}, then ${how}: as at first`, same(start, await look(page)));
  }
  await page.close();
};

// The scale at which the whole image fits, for an image alone in the viewer.
const wholeOf = (v) => {
  const w = v.space.r - v.space.l,
    h = v.space.b - v.space.t,
    side = Math.abs(v.m[0]) < 1e-6,
    [a, d] = side ? [...v.natural].reverse() : v.natural;
  return Math.min((0.95 * w) / a, (0.95 * h) / d, 1);
};
// Along each axis on the screen, the same spot is in the middle, unless an end
// of the image is in the way or the image is smaller than the space.
const sameSpot = (from, to) => {
  const px = (to.spot[0] - from.spot[0]) * to.natural[0],
    py = (to.spot[1] - from.spot[1]) * to.natural[1],
    off = [to.m[0] * px + to.m[2] * py, to.m[1] * px + to.m[3] * py],
    edge = 0.03 * Math.min(to.space.r, to.space.b) + 2;
  return [
    ["l", "r"],
    ["t", "b"],
  ].every(
    ([a, b], k) =>
      Math.abs(off[k]) < 2 ||
      to.box[a] > to.space[a] - 2 ||
      to.box[b] < to.space[b] + 2 ||
      Math.abs(to.box[a] - to.space[a]) < edge ||
      Math.abs(to.box[b] - to.space[b]) < edge,
  );
};

const SOME = [
  "wheel",
  "keys, Ctrl+arrows",
  "Shift+drag",
  "double-click",
  "R f, wheel, drag",
  "f, Shift+drag, r, -",
];
const LISTS = [
  // Every way on the front page's plot and on a wide strip.
  ["index.html", ""],
  ["examples/h-wide-and-tall-r.html", "chunk-4-1.png"],
  // Some on the rest: tall, small, `full-size`, and vector images, in the
  // middle of a gallery, and with the caption beside or above the image.
  ["examples/h-wide-and-tall-r.html", "chunk-10-1.png", SOME],
  ["examples/h-wide-and-tall-r.html", "chunk-9-1.png", SOME],
  ["examples/h-wide-and-tall-r.html", "mv-3-small", SOME],
  ["examples/e-image-formats-r.html", "chunk-3-1.svg", SOME],
  ["examples/i-wide-galleries-r.html", "fig-collage-layout-2", SOME],
  ["examples/f-cell-options-r.html", "chunk-8-2.png", SOME],
  ["examples/f-cell-options-r.html", "chunk-9-1.png", SOME],
  ["examples/f-cell-options-r.html", "chunk-10-1.png", SOME],
];

const jobs = LISTS.map(
  ([file, image, names]) =>
    () =>
      each(file, image, names),
);

// Other window sizes, from the desktop and back from a phone.
jobs.push(async () => {
  const sizes = [
    PHONE,
    { width: 1900, height: 1000 },
    { width: 800, height: 1100 },
  ];
  for (const name of ["wheel", "Shift+drag", "wheel, r", "R f, wheel, drag"]) {
    const page = await drive(`${base}index.html`);
    await show(page, "");
    await WAYS[name](page, await look(page));
    await still(page);
    const from = await look(page),
      url = await copy(page);
    for (const size of sizes) {
      links++;
      const other = await go(url, size);
      await settle(other);
      const to = await look(other),
        label = `${name}, at ${size.width} px`,
        zoom = +paramsOf(url).get("zoom");
      check(`${label}: opens`, to.open, to);
      check(`${label}: the same spot`, sameSpot(from, to), { from, to });
      check(
        `${label}: the same zoom`,
        Math.abs(to.s / wholeOf(to) / zoom - 1) < 0.02 ||
          Math.abs(to.s - (await maxZoom(other))) < 0.01,
        { zoom, s: to.s, whole: wholeOf(to) },
      );
      await other.close();
    }
    await page.close();
  }
});
const maxZoom = (page) =>
  page.evaluate(() => window.PANZOOM_OPTIONS?.maxZoom ?? 8);

// A phone: fingers.
jobs.push(async () => {
  const page = await drive(`${base}index.html`, PHONE);
  await show(page, "");
  const cdp = await page.createCDPSession();
  const touch = (type, ...at) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: at.map(([x, y], id) => ({ x, y, id })),
    });
  const plain = await copy(page);
  const pinch = async (v, wide) => {
    const [x, y] = v.mid;
    await touch("touchStart", [x - 20, y], [x + 20, y]);
    for (let d = 30; d <= wide; d += 10) {
      await touch("touchMove", [x - d, y - d / 3], [x + d, y + d / 5]);
      await new Promise((r) => setTimeout(r, 16));
    }
    await touch("touchEnd");
  };
  const FINGERS = {
    pinch: (v) => pinch(v, 110),
    "double-tap": async (v) => {
      for (let i = 0; i < 2; i++) {
        await touch("touchStart", [v.mid[0] + 40, v.mid[1]]);
        await touch("touchEnd");
        await new Promise((r) => setTimeout(r, 60));
      }
    },
    "pinch, drag": async (v) => {
      await pinch(v, 150);
      await still(page);
      const [x, y] = v.mid;
      await touch("touchStart", [x, y]);
      for (let d = 10; d <= 80; d += 10) {
        await touch("touchMove", [x - d, y + d / 2]);
        await new Promise((r) => setTimeout(r, 16));
      }
      await touch("touchEnd");
    },
  };
  for (const [name, act] of Object.entries(FINGERS)) {
    const start = await look(page);
    await act(start);
    await still(page);
    const want = await look(page),
      url = await copy(page);
    check(`phone, ${name}: a link with the view`, !isShort(url), { url });
    check(`phone, ${name}: zoomed`, want.s > start.s * 1.2, want);
    await (await opens(`phone, ${name}`, url, want, PHONE)).close();
    await press(page, "0");
    await still(page);
    check(
      `phone, ${name}, then 0: the short link`,
      (await copy(page)) === plain,
    );
  }
  // With the list of all controls open, the image has less space.
  await page.evaluate(() =>
    document.querySelector(".panzoom-hint-toggle").click(),
  );
  await still(page);
  const open = await copy(page);
  check("phone, list open: still the short link", open === plain, open);
  await page.close();
});

// The caption and hint line, hidden before the copy, show as the page has them.
jobs.push(async () => {
  const page = await drive(`${base}index.html`);
  await show(page, "");
  const first = await look(page);
  check("captioned image", first.caption && first.hint, first);
  for (const [name, ...keys] of [
    ["caption hidden", "c"],
    ["hint line hidden", "h"],
    ["both hidden", "c", "h"],
  ])
    for (const way of ["none", "Shift+drag", "wheel, drag", "wheel, r"]) {
      const label = `${name}, ${way}`;
      await press(page, ...keys);
      await still(page);
      if (way !== "none") await WAYS[way](page, await look(page));
      await still(page);
      const from = await look(page),
        url = await copy(page);
      check(
        `${label}: short only if untouched`,
        isShort(url) === (way === "none"),
        url,
      );
      links++;
      const other = await go(url),
        to = await look(other);
      check(
        `${label}: the page's own show`,
        to.caption && to.hint && !(from.caption && from.hint),
        { from, to },
      );
      check(`${label}: the same spot`, way === "none" || sameSpot(from, to), {
        url,
        from,
        to,
      });
      await other.close();
      await press(page, ...keys, "0");
      await still(page);
    }
  await page.close();
});

// In an opened link: 0, stepping there and back, a turn, a reload, closing, and
// a link pasted over it.
jobs.push(async () => {
  const F = `${base}examples/f-cell-options-r.html`,
    link = `${F}#panzoom=waves&slide=2`,
    at = "&zoom=3&x=0.3&y=0.6&rotate=90";
  let page = await go(link);
  const plain = await look(page);
  await page.close();
  page = await go(link + at);
  const zoomed = await look(page);
  check("opened link: zoomed and turned", !same(plain, zoomed), zoomed);
  check(
    "opened link: the spot in the middle",
    near(zoomed.spot, [0.3, 0.6], 0.01),
    zoomed,
  );
  check(
    "opened link: copied again, the same",
    near(
      ["zoom", "x", "y", "rotate"].map(
        (
          (q) => (k) =>
            +q.get(k)
        )(paramsOf(await copy(page))),
      ),
      [3, 0.3, 0.6, 90],
      1e-3,
    ),
  );
  await press(page, "ArrowRight");
  await still(page);
  check(
    "opened link: the next image at its opening view",
    isShort(await copy(page)),
  );
  await press(page, "ArrowLeft");
  await still(page);
  check("opened link: back at the opening view", same(plain, await look(page)));
  await page.evaluate(
    (h) => {
      location.hash = h;
    },
    new URL(link + at).hash,
  );
  await until(page, () =>
    /rotate\(90/.test(
      document.querySelector(".panzoom-overlay img").style.transform,
    ),
  );
  await settle(page);
  check(
    "pasted over the open viewer",
    same(zoomed, await look(page)),
    await look(page),
  );
  await press(page, "0");
  await still(page);
  check("opened link, then 0: the opening view", same(plain, await look(page)));
  check(
    "opened link, then 0: the short link",
    (await copy(page)) === link,
    await copy(page),
  );
  await press(page, "Escape");
  await settle(page);
  const after = await look(page);
  check(
    "opened link, closed: the page's address",
    !after.open && after.url === F,
    after,
  );
  await page.close();
  // A caption that gets taller late (math, a font) leaves the spot in the
  // middle, until the reader moves the image.
  // Zoomed in enough to be clear of the image's ends.
  page = await go(link + at.replace("zoom=3", "zoom=5"));
  const taller = (px) =>
    page.evaluate((px) => {
      document.querySelector(".panzoom-overlay .panzoom-caption").style.height =
        `${px}px`;
    }, px);
  await taller(150);
  await still(page);
  const late = await look(page);
  check(
    "a taller caption: the same spot in the middle",
    late.space.b < zoomed.space.b - 50 && near(late.spot, [0.3, 0.6], 0.01),
    late,
  );
  await press(page, "+");
  await still(page);
  const moved = await look(page);
  await taller(100);
  await still(page);
  const kept = await look(page);
  check(
    "a taller caption after a zoom: the image stays",
    same(moved, kept) && kept.space.b > moved.space.b + 20,
    { moved, kept },
  );
  await page.close();
  // With motion, which draws the same in the end.
  page = await go(link + at, DESKTOP, true);
  check(
    "opened link, with motion",
    same(zoomed, await look(page)),
    await look(page),
  );
  await page.close();

  // Values out of range or that make no sense.
  for (const [values, ok] of [
    ["zoom=abc&x=0.2&y=0.2", (v) => same(plain, v)],
    ["zoom=-2", (v) => same(plain, v)],
    ["zoom=0", (v) => same(plain, v)],
    ["zoom=Infinity", (v) => same(plain, v)],
    ["zoom=", (v) => same(plain, v)],
    ["x=0.9&y=0.9", (v) => same(plain, v)],
    ["rotate=45", (v) => same(plain, v)],
    ["rotate=360&flip=0", (v) => same(plain, v)],
    ["zoom=0.1", (v) => same(plain, v)],
    ["zoom=1e9", (v) => v.open && v.s <= 8.001 && v.s > plain.s],
    [
      "zoom=3&x=99&y=-99",
      (v) => v.box.r > v.space.r / 2 && v.box.t < v.space.b / 2,
    ],
    ["rotate=-270", (v) => v.m[1] > 0 && Math.abs(v.m[0]) < 1e-6],
    ["zoom=3", (v) => near(v.spot, [0.5, 0.5], 0.01) && v.s > plain.s],
  ]) {
    page = await go(`${link}&${values}`);
    const v = await look(page);
    check(`?${values}`, ok(v), v);
    await page.close();
  }
});

// Slides: the view goes in the query, and comes off it.
jobs.push(async () => {
  const page = await drive(`${base}formats/revealjs-slides.html`);
  await page.evaluate(() => {
    const el = document.querySelector("img.panzoom"),
      at = window.Reveal.getIndices(el.closest("section"));
    window.Reveal.slide(at.h, at.v);
  });
  await settle(page);
  await page.evaluate(() =>
    window.QuartoPanzoom.open(document.querySelector("img.panzoom")),
  );
  await settle(page);
  await WAYS["wheel, r"](page, await look(page));
  await still(page);
  const want = await look(page),
    url = await copy(page);
  check("slides: in the query", new URL(url).searchParams.has("zoom"), url);
  await (await opens("slides", url, want)).close();
  await page.close();
});

// A double-click on a zoomed image takes the zoom and place off the link, and
// leaves a turn and flip, which 0 then takes off.
jobs.push(async () => {
  const page = await drive(`${base}index.html`);
  await show(page, "");
  const plain = await copy(page);
  const twice = async () => {
    const v = await look(page);
    await page.mouse.click(v.mid[0] + 60, v.mid[1] + 20, { count: 2 });
    await still(page);
  };
  for (const [name, turned, ...keys] of [
    ["zoomed", {}],
    ["turned, zoomed", { rotate: "90" }, "r"],
    ["turned, flipped, zoomed", { rotate: "90", flip: "1" }, "r", "f"],
  ]) {
    await press(page, ...keys);
    await WAYS["wheel, drag"](page, await look(page));
    const zoomed = await copy(page);
    check(`${name}: zoom in the link`, paramsOf(zoomed).has("zoom"), zoomed);
    await twice();
    const url = await copy(page),
      left = Object.fromEntries(
        [...paramsOf(url)].filter(([k]) => VIEW.includes(k)),
      );
    check(
      `${name}, double-click: only the turn is left`,
      JSON.stringify(left) === JSON.stringify(turned),
      url,
    );
    await press(page, "0");
    await still(page);
    const back = await copy(page);
    check(`${name}, double-click, 0: the short link`, back === plain, back);
  }
  await page.close();
});

// Without a toolbar, a double-tap undoes a turn and flip too: a phone has no
// other way.
jobs.push(async () => {
  const link = `${base}examples/f-cell-options-r.html`,
    page = await drive(link);
  await show(page, "chunk-19-1.png");
  const plain = await copy(page);
  await press(page, "r", "f");
  await still(page);
  const turned = await copy(page);
  await WAYS.wheel(page, await look(page));
  await still(page);
  const zoomed = await copy(page);
  await page.close();
  // Only turned, the first double-tap zooms in.
  for (const [name, url, taps] of [
    ["zoomed", zoomed, 1],
    ["only turned", turned, 2],
  ]) {
    const phone = await drive(url, PHONE);
    check(
      `no toolbar, ${name}: opens turned`,
      Math.abs((await look(phone)).m[0]) < 1e-6 &&
        (await phone.$eval(".panzoom-toolbar", (t) => t.hidden)),
    );
    for (let i = 0; i < taps; i++) {
      const v = await look(phone);
      for (let k = 0; k < 2; k++) await phone.touchscreen.tap(...v.mid);
      await still(phone);
      // Not taken with the next one as a double-tap.
      await new Promise((r) => setTimeout(r, 500));
    }
    const back = await copy(phone);
    check(
      `no toolbar, ${name}, double-tap: the short link`,
      back === plain,
      back,
    );
    await phone.close();
  }
});

// No way to copy: a box with the link.
jobs.push(async () => {
  const page = await drive(`${base}index.html`);
  await show(page, "");
  await press(page, "+", "r");
  await still(page);
  const url = await copy(page);
  await until(
    page,
    () => document.querySelector(".panzoom-status").textContent === "",
  );
  const asked = await page.evaluate(async () => {
    navigator.clipboard.writeText = () => Promise.reject(new Error("no"));
    document.execCommand = () => false;
    let asked = null;
    window.prompt = (text, link) => {
      asked = { text, link };
      return null;
    };
    document.querySelector(".panzoom-share").click();
    await new Promise((r) => setTimeout(r, 100));
    return {
      ...asked,
      said: document.querySelector(".panzoom-status").textContent,
    };
  });
  check(
    "no way to copy: the link in a box",
    asked.link === url && asked.text === "Copy this link:" && asked.said === "",
    asked,
  );
  await page.close();
});

// A few at a time.
await Promise.all(
  Array.from({ length: 6 }, async () => {
    while (jobs.length) await jobs.shift()();
  }),
);
await browser.close();
server.close();
console.log(
  failed ? `view: ${failed} FAILED` : `view ok (${links} links opened)`,
);
if (failed) process.exitCode = 1;
