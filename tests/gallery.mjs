/*
  The panel of all the images of a gallery (openGrid() in panzoom.js), on page
  M's looping gallery of three, one made of 20 images, and the front page
  (render first):
  - the counter, g, and "Gallery" in the list of all controls open it, with
    the focus on the image that shows and the rest of the viewer inert; g, Esc,
    its close button, and a press outside close it, not the viewer, and the
    focus goes back;
  - a button for each image, with its picture, number, and caption, or its alt
    text if it has none, without links or repeated ids;
  - a click or Enter on one shows it;
  - Tab, the arrows, Home, and End move between the images and scroll, and the
    viewer's own keys do nothing;
  - Home and End show the first and last image, a step is read out, and a single
    image has no counter and no panel;
  - it is inside a window of any size, with buttons big enough for a finger;
  - the --panzoom-gallery-* variables change its colors and sizes;
  - axe finds nothing wrong with the viewer with the panel open and closed, light
    and dark. What axe can't decide is listed as "needs review" and doesn't fail
    it.

  Usage, from tests/:
    npm run gallery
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
// Opens the image `at` of the gallery of 20 (`many`), or of the page's first
// gallery of three.
const go = async ({ many, at = 0, size, dark, setup } = {}) => {
  const page = await browser.newPage();
  await page.setViewport(size || { width: 1200, height: 800 });
  await page.emulateMediaFeatures([
    { name: "prefers-reduced-motion", value: "reduce" },
  ]);
  page.on("pageerror", (e) => check("script error", false, e.message));
  await page.goto(`${base}examples/m-figures-python.html`, {
    waitUntil: "load",
  });
  if (dark) {
    await page.evaluate(() => window.quartoToggleColorScheme());
    await wait(400); // for Quarto's dark stylesheet
  }
  await page.evaluate(
    (many, at) => {
      const all = [...document.querySelectorAll("img.panzoom")];
      let set = [
        ...document.querySelectorAll("#sec-looping-gallery img.panzoom"),
      ];
      if (many) {
        // Copies of the page's images, a third of them without a caption.
        const main = document.querySelector("main");
        set = Array.from({ length: 20 }, (_, i) => {
          const fig = document.createElement("figure"),
            img = document.createElement("img"),
            from = all[i % all.length];
          img.src = from.src;
          img.alt = `Alt ${i + 1}`;
          img.className = "panzoom";
          img.width = 100;
          img.dataset.panzoomGroup = "many";
          fig.append(img);
          if (i % 3)
            fig.insertAdjacentHTML(
              "beforeend",
              `<figcaption>Plot ${i + 1}, <a href="#x">a link</a> and <b id="twice${i}">more</b></figcaption>`,
            );
          main.append(fig);
          return img;
        });
      }
      window.QuartoPanzoom.open(set[at]);
    },
    many,
    at,
  );
  if (setup) await page.evaluate(setup);
  await settle(page);
  return page;
};
const look = (page) =>
  page.evaluate(() => {
    const o = document.querySelector(".panzoom-overlay.open"),
      x = o?.querySelector(".panzoom-gallery"),
      c = o?.querySelector(".panzoom-counter"),
      a = document.activeElement,
      all = [...(x?.querySelectorAll("li button") || [])];
    return {
      viewer: !!o,
      open: !!x && !x.hidden,
      count: c?.textContent,
      label: c?.getAttribute("aria-label"),
      images: all.length,
      focus: all.indexOf(a) + 1,
      onCounter: a === c,
      onViewer: a === o,
      current: all.findIndex((b) => b.getAttribute("aria-current")) + 1,
      inert: [...(o?.children || [])]
        .filter((e) => e !== x && e.getAttribute("role") !== "status")
        .every((e) => e.inert),
      loose: [...(o?.children || [])].every((e) => !e.inert),
      said: o?.querySelector(".panzoom-spoken").textContent,
      transform: o?.querySelector("img").style.transform,
    };
  });
const press = async (page, key) => {
  await page.keyboard.press(key);
  await settle(page);
  return look(page);
};

// Ways to open and close it.
let page = await go();
let s = await look(page);
check("closed at first", s.viewer && !s.open && s.loose, s);
check(
  "the counter",
  s.count === "1 / 3" && s.label === "1 / 3, show gallery",
  s,
);
const closers = {
  g: () => page.keyboard.press("g"),
  Esc: () => page.keyboard.press("Escape"),
  "its close button": () => page.click(".panzoom-gallery-close"),
  "a press outside": () => page.mouse.click(5, 795),
};
for (const [name, shut] of Object.entries(closers)) {
  await page.click(".panzoom-counter");
  s = await look(page);
  check(
    `the counter opens it, before ${name}`,
    s.open && s.inert && s.images === 3 && s.focus === 1 && s.current === 1,
    s,
  );
  await shut();
  await settle(page);
  s = await look(page);
  check(`closed by ${name}`, s.viewer && !s.open && s.loose && s.onCounter, s);
}
await page.evaluate(() => document.querySelector(".panzoom-overlay").focus());
s = await press(page, "g");
check("g opens it", s.open && s.focus === 1, s);
s = await press(page, "g");
check("focus back on the viewer after g", !s.open && s.onViewer, s);
await page.keyboard.press("?");
await page.evaluate(() =>
  [...document.querySelectorAll(".panzoom-sheet-rows button")]
    .find((b) => b.textContent.startsWith("Gallery"))
    .click(),
);
s = await look(page);
const listShut = () => page.$eval(".panzoom-sheet", (x) => x.hidden && x.inert);
check("the row opens it", s.open && s.inert && (await listShut()), s);
await page.keyboard.press("Escape");
await page.keyboard.press("?");
s = await press(page, "g");
check("g in the list opens it", s.open && s.inert && (await listShut()), s);

// Showing another image.
await page.click(".panzoom-gallery li:nth-child(3) button");
await settle(page);
s = await look(page);
check("a click shows the image", !s.open && s.count === "3 / 3" && s.loose, s);
await page.keyboard.press("g");
s = await press(page, "ArrowLeft");
check("Left moves the focus", s.open && s.focus === 2 && s.current === 3, s);
s = await press(page, "Enter");
check("Enter shows the image", !s.open && s.count === "2 / 3", s);
await page.keyboard.press("g");
s = await press(page, "Enter");
check("the same image again", !s.open && s.count === "2 / 3", s);

// Home and End, with the panel closed, and what is read out.
for (const [key, count, said] of [
  ["End", "3 / 3", "Image 3 of 3"],
  ["Home", "1 / 3", "Image 1 of 3"],
  ["ArrowRight", "2 / 3", "Image 2 of 3"],
]) {
  await page.keyboard.press(key);
  await until(
    page,
    (t) => document.querySelector(".panzoom-spoken").textContent === t,
    said,
  );
  s = await look(page);
  check(`${key} in the viewer`, s.count === count && s.said === said, s);
}
await page.keyboard.press("Home");
await settle(page);
const zoomed = await press(page, "+");
s = await press(page, "Home");
check(
  "Home on the first image leaves it as it is",
  s.transform === zoomed.transform,
  s.transform,
);
await page.close();

// 20 images.
page = await go({ many: true, at: 11 });
s = await press(page, "g");
check("20 images, on the 12th", s.images === 20 && s.focus === 12, s);
const inView = () =>
  page.evaluate(() => {
    const r = document.activeElement.getBoundingClientRect(),
      q = document
        .querySelector(".panzoom-gallery .panzoom-sheet-list")
        .getBoundingClientRect();
    return r.top >= q.top - 1 && r.bottom <= q.bottom + 1;
  });
check("scrolled to it", await inView(), "out of view");
const row = await page.$$eval(".panzoom-gallery li", (all) => {
  const tops = all.map((x) => x.getBoundingClientRect().top);
  return tops.filter((t) => Math.abs(t - tops[0]) < 1).length;
});
check("several to a row", row > 2, row);
for (const [key, to] of [
  ["ArrowUp", 12 - row],
  ["ArrowDown", 12],
  ["Home", 1],
  ["ArrowLeft", 1],
  ["ArrowUp", 1],
  ["End", 20],
  ["ArrowRight", 20],
  ["ArrowDown", 20],
]) {
  s = await press(page, key);
  check(
    `${key} to image ${to}`,
    s.focus === to && s.count === "12 / 20" && (await inView()),
    s,
  );
}
const at = s.transform;
for (const key of ["+", "r", "f", "c", "h", "?", "0", "PageDown"])
  s = await press(page, key);
check(
  "the other keys do nothing",
  s.open && s.focus === 20 && s.transform === at,
  s,
);
const focusOn = () =>
  page.evaluate(
    () =>
      document.activeElement.querySelector(".panzoom-thumb-number")
        ?.textContent || document.activeElement.className,
  );
// Tab past the last image goes to the close button, then the first image.
for (const [keys, to] of [
  [["Tab"], "panzoom-gallery-close"],
  [["Tab"], "1"],
  [["Tab"], "2"],
  [["Shift", "Tab"], "1"],
  [["Shift", "Tab"], "panzoom-gallery-close"],
  [["ArrowRight"], "12"],
  [["Tab"], "13"],
]) {
  if (keys.length > 1) await page.keyboard.down("Shift");
  await page.keyboard.press(keys.at(-1));
  if (keys.length > 1) await page.keyboard.up("Shift");
  const on = await focusOn();
  check(
    `${keys.join("+")} to ${to}`,
    on === to && (to.length > 2 || (await inView())),
    on,
  );
}
const tiles = await page.$$eval(".panzoom-gallery li button", (all) => ({
  names: all.slice(0, 2).map((b) => b.textContent.replace(/\s+/g, " ").trim()),
  hidden: !!all[0].querySelector(".panzoom-thumb-caption"),
  links: all.some((b) => b.querySelector("a, [id]")),
  pictures: all.every((b) => b.querySelector("img").alt === ""),
}));
check(
  "names of the images",
  tiles.names[0] === "Image 1 Alt 1" &&
    tiles.names[1] === "Image 2 Plot 2, a link and more" &&
    !tiles.hidden &&
    !tiles.links &&
    tiles.pictures,
  tiles,
);
await page.close();

// Its place, and the size of the buttons for a finger.
for (const [width, height, touch] of [
  [1200, 800],
  [700, 320],
  [375, 667, true],
  [667, 375, true],
]) {
  for (const many of [false, true]) {
    page = await go({
      many,
      size: { width, height, hasTouch: touch, isMobile: touch },
    });
    const counter = await page.$eval(
      ".panzoom-counter",
      (c) => c.getBoundingClientRect().height,
    );
    await page.keyboard.press("g");
    const r = await page.evaluate(() => {
      const box = (x) => document.querySelector(x).getBoundingClientRect(),
        g = box(".panzoom-gallery"),
        c = box(".panzoom-gallery-close"),
        list = document.querySelector(".panzoom-gallery .panzoom-sheet-list");
      return {
        in:
          g.left >= 0 &&
          g.top >= 0 &&
          g.right <= innerWidth &&
          g.bottom <= innerHeight,
        close: Math.min(c.width, c.height),
        seen: c.top >= g.top && c.bottom <= g.bottom,
        sideways: list.scrollWidth > list.clientWidth,
        pictures: [...document.querySelectorAll(".panzoom-thumb")].every(
          (i) =>
            i.clientWidth > 60 && getComputedStyle(i).position === "static",
        ),
      };
    });
    check(
      `in a ${width} by ${height} window, ${many ? 20 : 3} images`,
      r.in &&
        r.seen &&
        !r.sideways &&
        r.pictures &&
        r.close >= (touch ? 44 : 24) &&
        counter >= (touch ? 44 : 24),
      { ...r, counter },
    );
    await page.close();
  }
}

// Its CSS variables.
page = await go({ many: true });
await page.addStyleTag({
  content: `.panzoom-overlay {
    --panzoom-gallery-bg: rgb(1, 2, 3); --panzoom-gallery-fg: rgb(250, 251, 252);
    --panzoom-gallery-current: rgb(200, 0, 0);
    --panzoom-gallery-image-size: 300px; --panzoom-gallery-max-width: 700px;
  }`,
});
await page.keyboard.press("g");
const styled = await page.evaluate(() => {
  const css = (x) => getComputedStyle(document.querySelector(x)),
    g = css(".panzoom-gallery");
  return {
    bg: g.backgroundColor,
    list: css(".panzoom-gallery .panzoom-sheet-list").backgroundColor,
    fg: css(".panzoom-thumb-number").color,
    current: css("[aria-current] .panzoom-thumb").outlineColor,
    width: g.width,
    columns: css(".panzoom-gallery ol").gridTemplateColumns.split(" ").length,
    band: css(".panzoom-panel").backgroundColor,
  };
});
check(
  "its CSS variables",
  styled.bg === "rgb(1, 2, 3)" &&
    styled.list === styled.bg &&
    styled.fg === "rgb(250, 251, 252)" &&
    styled.current === "rgb(200, 0, 0)" &&
    styled.width === "700px" &&
    styled.columns === 2 &&
    styled.band !== styled.bg,
  styled,
);
await page.close();

// A single image.
page = await browser.newPage();
await page.goto(`${base}index.html`, { waitUntil: "load" });
await page.evaluate(() => {
  const img = document.querySelector("img.panzoom");
  img.classList.add("nopanzoom");
  window.QuartoPanzoom.open(img);
});
await settle(page);
for (const key of ["g", "End", "Home"]) s = await press(page, key);
check(
  "a single image",
  !s.open && s.loose && (await page.$eval(".panzoom-counter", (c) => c.hidden)),
  s,
);
await page.close();

// axe, light and dark, with the panel closed and open.
for (const dark of [false, true]) {
  page = await go({ many: true, at: 1, dark });
  await page.evaluate(AXE);
  for (const open of [false, true]) {
    if (open) await page.keyboard.press("g");
    const { bad, unsure } = await page.evaluate(async () => {
      const r = await window.axe.run(
        document.querySelector(".panzoom-overlay"),
        {
          runOnly: [
            "wcag2a",
            "wcag2aa",
            "wcag2aaa",
            "wcag21a",
            "wcag21aa",
            "wcag22aa",
            "best-practice",
          ],
          rules: {
            "color-contrast-enhanced": { enabled: true },
            "target-size": { enabled: true },
            "label-content-name-mismatch": { enabled: true },
          },
        },
      );
      const list = (v) =>
        `${v.id}, ${v.nodes.length}x: ${v.help}; e.g. ${v.nodes[0].target}`;
      return { bad: r.violations.map(list), unsure: r.incomplete.map(list) };
    });
    const where = `axe, ${dark ? "dark" : "light"}, ${open ? "open" : "closed"}`;
    check(where, bad.length === 0, bad);
    for (const u of unsure) console.log(`  ${where}, needs review: ${u}`);
  }
  await page.close();
}

await browser.close();
server.close();
console.log(failed ? `gallery: ${failed} FAILED` : "gallery ok");
if (failed) process.exitCode = 1;
