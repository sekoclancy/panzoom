/*
  The list of all controls (the "sheet" in panzoom.js), on the front page and
  page F (render first):
  - the hint button and ? open it, with the focus in it, and the rest of the
    viewer inert; ?, Esc, its close button, and a press outside close it, not
    the viewer, and the focus goes back;
  - each row does what it says, leaves the list open, and shows its keys and
    state; a row that can do nothing says so and does nothing;
  - Tab stays in it, Up and Down move along its rows, and the viewer's own
    keys still work;
  - h hides and shows the hint line, with the list closed or open;
  - it is on the screen for each place of the toolbar, and on a small phone
    turned either way, over the toolbar and caption only in a window too short
    for it. It is at most half the window's height (or about four rows) and
    scrolls if it is longer, with its close button still there;
  - from the keyboard, the last row brings the gestures after it into view;
  - "Copy link" and "Full screen" are rows only while the toolbar doesn't have
    their buttons, so most checks here open the viewer without those (LONG);
  - axe finds nothing wrong with it, light and dark. What axe can't decide is
    listed as "needs review" and doesn't fail it.

  Usage, from tests/:
    npm run panel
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
const AXE = fs.readFileSync(
  path.join(HERE, "node_modules", "axe-core", "axe.min.js"),
  "utf8",
);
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
// A toolbar without the link and full screen buttons, so the list has every row.
const LONG = ["zoom", "reset", "caption", "hint", "help"];
const go = async (file, size, sel = "img.panzoom", buttons = LONG) => {
  const page = await browser.newPage();
  await page.setViewport(size || { width: 1200, height: 800 });
  // Zooms are there at once (zoom.mjs checks the glide).
  await page.emulateMediaFeatures([
    { name: "prefers-reduced-motion", value: "reduce" },
  ]);
  page.on("pageerror", (e) =>
    check(`script error on ${file}`, false, e.message),
  );
  await page.goto(base + file, { waitUntil: "load" });
  await page.evaluate(
    (sel, toolbarButtons) => {
      if (toolbarButtons)
        window.PANZOOM_OPTIONS = { ...window.PANZOOM_OPTIONS, toolbarButtons };
      window.QuartoPanzoom.open(document.querySelector(sel));
    },
    sel,
    buttons,
  );
  await settle(page);
  return page;
};
const look = (page) =>
  page.evaluate(() => {
    const o = document.querySelector(".panzoom-overlay.open"),
      x = o?.querySelector(".panzoom-sheet"),
      a = document.activeElement;
    const rows = {};
    for (const b of x?.querySelectorAll(".panzoom-sheet-rows button") || [])
      if (!b.hidden)
        rows[b.querySelector(".panzoom-sheet-name").textContent] = {
          off: b.getAttribute("aria-disabled") === "true",
          on: b.getAttribute("aria-pressed"),
          keys: b.querySelector("kbd").textContent,
        };
    const img = o?.querySelector("img");
    return {
      viewer: !!o,
      list: !!x && !x.hidden,
      focusIn: !!x?.contains(a),
      focus: a?.getAttribute("aria-label") || a?.textContent || "",
      inert: [...(o?.children || [])]
        .filter((e) => e !== x && e.getAttribute("role") !== "status")
        .every((e) => e.inert),
      loose: [...(o?.children || [])].every((e) => !e.inert),
      scale: +(/scale\(([\d.]+)/.exec(img?.style.transform || "")?.[1] || 0),
      hint: o ? !o.querySelector(".panzoom-hint").hidden : null,
      caption: o ? !o.querySelector(".panzoom-caption").hidden : null,
      rows,
    };
  });
// `full`: whether the row leaves the page in full screen.
const row = async (page, name, full) => {
  await page.evaluate((name) => {
    [...document.querySelectorAll(".panzoom-sheet-rows button")]
      .find((b) => b.textContent.startsWith(name))
      .click();
  }, name);
  await settle(page, full);
  return look(page);
};

const page = await go("index.html");
let s = await look(page);
check("closed at first", s.viewer && !s.list && s.loose, s);

// Ways to open and close it.
const closers = {
  "?": () => page.keyboard.press("?"),
  "/": () => page.keyboard.press("/"),
  Esc: () => page.keyboard.press("Escape"),
  "its close button": () => page.click(".panzoom-sheet-close"),
  "a press on the background": () => page.mouse.click(20, 400),
  "a press on the image": () => page.mouse.click(300, 300),
  "the hint button again": async () => {
    const r = await page.$eval(".panzoom-hint-toggle", (b) => {
      const q = b.getBoundingClientRect();
      return [q.x + q.width / 2, q.y + q.height / 2];
    });
    await page.mouse.click(...r);
  },
};
for (const [name, shut] of Object.entries(closers)) {
  const before = (await look(page)).scale;
  await page.click(".panzoom-hint-toggle");
  s = await look(page);
  check("the button opens it", s.list && s.focusIn && s.inert, s);
  await shut();
  await still(page);
  s = await look(page);
  check(
    `closed by ${name}`,
    s.viewer && !s.list && s.loose && s.scale === before,
    s,
  );
  check(`focus back after ${name}`, s.focus === "All controls", s.focus);
}
// An image zoomed at a point near its left end, but still narrower than the
// window, is off the middle, and stays there sideways when the list, the
// caption or the hint line comes or goes. By the toolbar the list takes no space
// from the image, so it doesn't move at all; on a phone it does.
for (const [where, width] of [
  ["", 1200],
  [" on a phone", 500],
]) {
  const p = await go("index.html", { width, height: 800 });
  const at = () =>
    p.$eval(".panzoom-overlay img", (el) => {
      const q = el.getBoundingClientRect();
      return [q.left, q.right, q.top, q.bottom];
    });
  const press = async (key) => {
    await p.keyboard.press(key);
    await still(p);
    return at();
  };
  for (const [name, on, off, stays] of [
    ["the list", "?", "Escape", width > 600],
    ["the caption", "c", "c", false],
    ["the hint line", "h", "h", false],
  ]) {
    // On its side, it is narrow.
    const [left] = await press("r");
    await p.mouse.move(left + 5, 250);
    await p.mouse.wheel({ deltaY: -150 });
    await still(p);
    const zoomed = await at();
    check(
      `zoomed off the middle${where}, for ${name}`,
      zoomed[0] > 0 && zoomed[1] < width && zoomed[0] + zoomed[1] > width + 20,
      zoomed,
    );
    for (const key of [on, off]) {
      const now = await press(key);
      check(
        `a zoomed image keeps its place${where}: ${key}, for ${name}`,
        now
          .slice(0, stays ? 4 : 2)
          .every((v, i) => Math.abs(v - zoomed[i]) < 0.6),
        { zoomed, now },
      );
    }
    await press("0");
  }
  if (width === 500) {
    // Zoomed a little in the space above the list, it is smaller than the whole
    // image without the list: closing the list shows it whole, in the middle.
    await press("r");
    await press("?");
    const small = await press("+");
    const now = await press("Escape");
    check(
      "shown whole in the middle once the list closes",
      now[1] - now[0] > small[1] - small[0] + 1 &&
        Math.abs(now[0] + now[1] - width) < 1,
      { small, now },
    );
  }
  await p.close();
}
// The same up and down, beside a caption panel at the side: hiding the caption
// changes only the width of the space.
{
  const p = await go(
    "examples/f-cell-options-r.html",
    { width: 1200, height: 1000 },
    '.panzoom[data-panzoom-desc-position="right"]',
  );
  const at = () =>
    p.$eval(".panzoom-overlay img", (el) => {
      const q = el.getBoundingClientRect();
      return [q.top, q.bottom, q.left, q.right];
    });
  const whole = await at();
  await p.mouse.move((whole[2] + whole[3]) / 2, whole[0] + 5);
  await p.mouse.wheel({ deltaY: -150 });
  await still(p);
  const zoomed = await at();
  check(
    "zoomed off the middle of the height, beside a caption",
    zoomed[0] > 0 && zoomed[1] < 1000 && zoomed[0] + zoomed[1] > 1020,
    { whole, zoomed },
  );
  for (const name of ["hidden", "shown"]) {
    await p.keyboard.press("c");
    await still(p);
    const now = await at();
    check(
      `a zoomed image keeps its height on the screen: caption ${name}`,
      [0, 1].every((i) => Math.abs(now[i] - zoomed[i]) < 0.6),
      { zoomed, now },
    );
  }
  await p.close();
}
for (const shown of [false, true]) {
  await page.keyboard.press("h");
  await still(page);
  s = await look(page);
  check(`h, hint line ${shown}`, s.hint === shown && !s.list, s);
}
await page.keyboard.press("?");
s = await look(page);
check("? opens it", s.list && s.focusIn && s.inert, s);
for (const shown of [false, true]) {
  await page.keyboard.press("h");
  await still(page);
  s = await look(page);
  check(`h in the list, hint line ${shown}`, s.hint === shown && s.list, s);
}

// The rows.
const names = Object.keys(s.rows).join(", ");
check(
  "rows",
  names ===
    "Zoom in, Zoom out, Reset view, Rotate right, Rotate left, Flip, Captions, Hint line, Copy link, Full screen",
  names,
);
check(
  "keys on the rows",
  s.rows["Zoom in"].keys === "+ or =" &&
    s.rows.Captions.keys === "c" &&
    s.rows["Hint line"].keys === "h",
  s.rows,
);
check(
  "at the opening view, no zoom out or reset",
  !s.rows["Zoom in"].off && s.rows["Zoom out"].off && s.rows["Reset view"].off,
  s.rows,
);
const start = s.scale;
s = await row(page, "Zoom out");
check("a row that is off does nothing", s.scale === start && s.list, s.scale);
s = await row(page, "Zoom in");
check(
  "Zoom in",
  Math.abs(s.scale / start - 1.25) < 0.01 && s.list && !s.rows["Zoom out"].off,
  s,
);
s = await row(page, "Zoom out");
check("Zoom out", Math.abs(s.scale - start) < 1e-4, s);
await row(page, "Zoom in");
s = await row(page, "Reset view");
check("Reset view", s.scale === start && s.rows["Reset view"].off, s);
for (const [name, part] of [
  ["Captions", "caption"],
  ["Hint line", "hint"],
]) {
  s = await row(page, name);
  check(`${name} off`, !s[part] && s.rows[name].on === "false" && s.list, s);
  s = await row(page, name);
  check(`${name} on`, s[part] && s.rows[name].on === "true" && s.list, s);
}
s = await row(page, "Full screen", true);
const full = await page.evaluate(() => !!document.fullscreenElement);
check("Full screen", full && s.list && "Exit full screen" in s.rows, {
  full,
  s,
});
s = await row(page, "Exit full screen", false);
check(
  "Exit full screen",
  !(await page.evaluate(() => !!document.fullscreenElement)) && s.viewer,
  s,
);

// The keyboard.
await page.keyboard.press("+");
await still(page);
s = await look(page);
check("+ still zooms", s.scale > start && s.list, s);
await page.keyboard.press("0");
await still(page);
await page.evaluate(() => document.querySelector(".panzoom-sheet").focus());
await page.keyboard.press("ArrowDown");
const down = (await look(page)).focus;
await page.keyboard.press("ArrowDown");
const down2 = (await look(page)).focus;
await page.keyboard.press("ArrowUp");
await page.keyboard.press("ArrowUp");
const up = (await look(page)).focus;
check(
  "Up and Down move along the rows",
  down.startsWith("Zoom in") &&
    down2.startsWith("Zoom out") &&
    up.startsWith("Full screen"),
  { down, down2, up },
);
// The last row has the focus.
const checkEnd = async (p, name) => {
  const end = await p.evaluate(() => {
    const x = document.querySelector(".panzoom-sheet-list"),
      b = document.activeElement.getBoundingClientRect(),
      l = x.querySelector("li:last-child").getBoundingClientRect(),
      q = x.getBoundingClientRect();
    return {
      scrolls: x.scrollHeight > x.clientHeight + 1,
      gestures: l.bottom <= q.bottom + 1,
      row: b.top >= q.top,
    };
  });
  check(name, end.scrolls && end.gestures && end.row, end);
};
await checkEnd(page, "the last row shows the gestures too");
let inside = true;
for (let i = 0; i < 12; i++) {
  await page.keyboard.press("Tab");
  inside &&= (await look(page)).focusIn;
}
check("Tab stays in it", inside);
// Closed with the viewer, it isn't there the next time.
await page.evaluate(() => window.QuartoPanzoom.close());
await settle(page);
await page.evaluate(() => {
  window.QuartoPanzoom.open(document.querySelector("img.panzoom"));
});
await settle(page);
s = await look(page);
check("closed with the viewer", s.viewer && !s.list && s.loose, s);
await page.close();

// The default toolbar has the link and full screen buttons, so "Hint line" is
// the last row.
{
  const p = await go(
    "index.html",
    { width: 1200, height: 700 },
    undefined,
    null,
  );
  await p.keyboard.press("?");
  await p.keyboard.press("ArrowUp");
  const last = await look(p);
  check(
    "last row with the default toolbar",
    last.focus.startsWith("Hint line") &&
      Object.keys(last.rows).at(-1) === "Hint line",
    last,
  );
  await checkEnd(p, "the last row with the default toolbar shows the gestures");
  await p.close();
}

// On the screen, wherever the toolbar is.
const fits = async (p, name) => {
  await p.keyboard.press("?");
  await still(p);
  const r = await p.evaluate(() => {
    const x = document.querySelector(".panzoom-sheet"),
      q = x.getBoundingClientRect(),
      y = x.querySelector(".panzoom-sheet-list");
    y.scrollTop = 1e4;
    const c = x.querySelector(".panzoom-sheet-close").getBoundingClientRect();
    const l = x.querySelector("li:last-child").getBoundingClientRect();
    const t = document.querySelector(".panzoom-toolbar");
    const b = t.getBoundingClientRect();
    return {
      box: [q.left, q.top, q.right, q.bottom].map(Math.round),
      on:
        q.left >= 0 &&
        q.top >= 0 &&
        q.right <= innerWidth &&
        q.bottom <= innerHeight,
      close: c.top >= q.top && c.right <= q.right,
      end: l.bottom <= q.bottom + 1,
      over: x.classList.contains("panzoom-sheet-over"),
      height: Math.round(q.height),
      scrolls: y.scrollHeight > y.clientHeight + 1,
      most: Math.max(
        innerHeight / 2,
        14 * parseFloat(getComputedStyle(document.documentElement).fontSize),
      ),
      clear:
        innerWidth <= 600 ||
        t.hidden ||
        x.classList.contains("panzoom-sheet-over") ||
        q.bottom <= b.top + 1 ||
        q.top >= b.bottom - 1,
    };
  });
  check(name, r.on && r.close && r.end && r.clear && r.height <= r.most + 1, r);
  await p.keyboard.press("?");
  return r;
};
const places = await go(
  "examples/f-cell-options-r.html",
  null,
  "[data-panzoom-toolbar]",
);
const n = await places.$$eval("[data-panzoom-toolbar]", (l) => l.length);
for (let i = 0; i < n; i++) {
  const where = await places.evaluate((i) => {
    const el = document.querySelectorAll("img[data-panzoom-toolbar]")[i];
    window.QuartoPanzoom.open(el);
    return el?.dataset.panzoomToolbar;
  }, i);
  await settle(places);
  await fits(places, `on the screen, toolbar ${where}`);
}
check("toolbar places seen", n >= 5, n);
await places.close();
for (const [w, h] of [
  [320, 568],
  [568, 320],
  [390, 760],
]) {
  for (const buttons of [LONG, null]) {
    const p = await go(
      "index.html",
      { width: w, height: h },
      undefined,
      buttons,
    );
    await fits(p, `on a ${w} by ${h} screen, buttons ${buttons}`);
    await p.close();
  }
}

// By the toolbar, and whole in a tall window; in a short one, over the toolbar.
for (const [w, h, over, scrolls] of [
  [1280, 1400, false, false],
  [1280, 900, false, true],
  [1280, 500, false, true],
  [1280, 300, true, true],
]) {
  const p = await go("index.html", { width: w, height: h });
  const r = await fits(p, `on a ${w} by ${h} screen`);
  check(
    `place in a ${w} by ${h} window`,
    r.over === over &&
      r.scrolls === scrolls &&
      (!scrolls || Math.abs(r.height - r.most) <= 1),
    r,
  );
  await p.close();
}

// axe, light and dark.
for (const dark of [false, true]) {
  const p = await go("index.html");
  if (dark) {
    await p.evaluate(() => window.quartoToggleColorScheme());
    await wait(400); // for Quarto's dark stylesheet
  }
  await p.keyboard.press("?");
  await p.evaluate(AXE);
  const { bad, unsure } = await p.evaluate(async () => {
    const r = await window.axe.run(document.querySelector(".panzoom-sheet"), {
      runOnly: [
        "wcag2a",
        "wcag2aa",
        "wcag2aaa",
        "wcag21a",
        "wcag21aa",
        "wcag22aa",
        "best-practice",
      ],
    });
    return {
      bad: r.violations.map(
        (v) => `${v.id}: ${v.nodes.map((x) => x.target).join(" ")}`,
      ),
      unsure: r.incomplete.map(
        (v) =>
          `${v.id}, ${v.nodes.length}x: ${v.help}; e.g. ${v.nodes[0].target}`,
      ),
    };
  });
  const scheme = dark ? "dark" : "light";
  check(`axe, ${scheme}`, bad.length === 0, bad);
  for (const u of unsure) console.log(`  axe, ${scheme}, needs review: ${u}`);
  await p.close();
}

await browser.close();
server.close();
console.log(failed ? `panel: ${failed} FAILED` : "panel ok");
if (failed) process.exitCode = 1;
