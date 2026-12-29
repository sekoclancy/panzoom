/*
  Keys, buttons and focus in the viewer, on the built site (render first):
  - reset fits the image to the space it has now, after the caption was
    hidden or shown while zoomed;
  - an untouched image fits again when its caption changes size, as with math
    typeset late;
  - a button that reaches its limit keeps the focus, and does nothing more;
  - a held key does its action once, except to move, zoom or scroll;
  - Tab and Shift+Tab go round the controls; Space and Shift+Space scroll a long
    caption;
  - + and - zoom around the middle of the space, as the buttons do;
  - letters do the same with Caps Lock on;
  - a drag whose mouse release never arrived ends when the mouse moves with no
    button down, or presses again.

  Usage, from tests/:
    npm run keys
*/
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import puppeteer from "puppeteer-core";
import { still } from "./still.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CHROME =
  process.env.CHROME ||
  path.join(
    os.homedir(),
    ".local/share/quarto/chrome-headless-shell/chrome-headless-shell-linux64/chrome-headless-shell",
  );
let failed = 0;
function check(name, ok, got) {
  if (ok) return;
  failed++;
  console.log(`FAILED ${name}: ${JSON.stringify(got)}`);
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: CHROME,
  args: ["--no-sandbox", "--allow-file-access-from-files"],
});
// The page `file`, with its marked image number `n` in the viewer. Without
// `animate`, a zoom is there at once (zoom.mjs checks the glide).
async function go(file, n = 0, { height = 800, animate = false } = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1200, height });
  if (!animate)
    await page.emulateMediaFeatures([
      { name: "prefers-reduced-motion", value: "reduce" },
    ]);
  page.on("pageerror", (e) =>
    check(`script error on ${file}`, false, e.message),
  );
  const url = pathToFileURL(path.resolve(HERE, "..", "docs", file)).href;
  await page.goto(url, { waitUntil: "load" });
  await page.evaluate((n) => {
    const i = document.querySelectorAll("img.panzoom")[n];
    (i.closest("a") || i).focus();
  }, n);
  await page.keyboard.press("Enter");
  await page.waitForSelector(".panzoom-overlay.open img[data-fit]");
  await still(page);
  return page;
}
const look = (page) =>
  page.evaluate(() => {
    const o = document.querySelector(".panzoom-overlay");
    if (!o.classList.contains("open")) return { open: false };
    const r = o.querySelector("img").getBoundingClientRect();
    const band = o.querySelector(".panzoom-panel");
    return {
      open: true,
      x: r.x + r.width / 2,
      height: r.height,
      bottom: r.bottom,
      room: band.offsetHeight ? band.getBoundingClientRect().top : innerHeight,
      focus: document.activeElement.getAttribute("aria-label"),
      caption: o.querySelector(".panzoom-caption").offsetParent !== null,
      list: !o.querySelector(".panzoom-sheet").hidden,
      way: new DOMMatrix(getComputedStyle(o.querySelector("img")).transform).b,
    };
  });
const press = async (page, ...keys) => {
  for (const k of keys) {
    await page.keyboard.press(k);
    await still(page);
  }
  return look(page);
};

// Page G, a figure with a caption, in a low window, where the band matters.
{
  const page = await go("examples/g-captions-r.html", 3, { height: 600 });
  const first = await look(page);
  const same = (s) =>
    Math.abs(s.height - first.height) < 3 && s.bottom <= s.room;
  check("fits above the caption", same(first), first);
  let s = await press(page, "c", "+", "c", "0");
  check("reset after the caption came back", same(s), [first, s]);
  s = await press(page, "c", "+", "c", "-", "-", "-");
  check("zoomed out after the caption came back", same(s), [first, s]);
  s = await press(page, "+", "c", "0");
  check("reset uses the caption's room", s.height > first.height + 20, [
    first,
    s,
  ]);
  await page.close();
}

// A caption that grows after the image opened, as math typeset late does.
{
  const page = await go("examples/g-captions-r.html", 3, { height: 600 });
  const grow = async (px) => {
    await page.$eval(
      ".panzoom-caption",
      (c, px) => {
        c.style.paddingBottom = `${px}px`;
      },
      px,
    );
    await still(page);
    return look(page);
  };
  const first = await look(page);
  let s = await grow(60);
  check(
    "fits again above a caption that grew",
    s.height < first.height - 20 && s.bottom <= s.room,
    [first, s],
  );
  const zoomed = await press(page, "+");
  s = await grow(20);
  check("a zoomed image stays", Math.abs(s.height - zoomed.height) < 1, [
    zoomed,
    s,
  ]);
  await page.close();
}

// Enter on Zoom in up to max-zoom, and on Next to the last image.
{
  let page = await go("index.html");
  await page.focus(".panzoom-zoom-in");
  let s = await press(page, ...Array(14).fill("Enter"));
  const top = s.height;
  check("Zoom in keeps the focus", s.focus === "Zoom in", s);
  s = await press(page, "Enter", "Enter");
  check("Zoom in stays at the limit", Math.abs(s.height - top) < 1, [top, s]);
  await page.keyboard.press("Tab");
  await page.keyboard.down("Shift");
  s = await press(page, "Tab");
  await page.keyboard.up("Shift");
  check("Tab passes over it", s.focus !== "Zoom in", s.focus);
  await page.close();
  page = await go("examples/n-color-options-r.html", 4);
  const place = () => page.$eval(".panzoom-counter", (c) => c.textContent);
  await page.focus(".panzoom-next");
  s = await press(page, "Enter", "Enter", "Enter", "Enter", "Enter");
  check(
    "Next stays on the last image",
    (await place()) === "3 / 3" && s.focus === "Next image",
    [await place(), s.focus],
  );
  await page.close();
}

// A key held down: its first press, then two repeats.
{
  const page = await go("index.html");
  const hold = async (key) => {
    for (let i = 0; i < 3; i++) {
      await page.keyboard.down(key);
      await wait(50); // about as fast as a held key repeats
    }
    await still(page);
    const s = await look(page);
    await page.keyboard.up(key);
    await still(page);
    return s;
  };
  const first = await look(page);
  check("? held opens the list", (await hold("?")).list, null);
  check("? held closes it", !(await hold("?")).list, null);
  check("c held hides the caption", !(await hold("c")).caption, null);
  check("c held shows it", (await hold("c")).caption, null);
  await press(page, "?");
  const s = await hold("Escape");
  check("Esc held closes the list only", s.open && !s.list, s);
  const z = await hold("+");
  check("+ held goes on zooming", z.height > first.height * 1.4, [first, z]);
  await page.focus(".panzoom-close");
  check("Enter held on Close closes", !(await hold("Enter")).open, null);
  await page.close();
}

// Tab and Shift+Tab go round the viewer's controls. Space and Shift+Space
// scroll a long caption, and Space held down goes on scrolling it.
{
  const page = await go("examples/g-captions-r.html", 3, { height: 600 });
  await page.$eval(".panzoom-caption", (c) => {
    c.append(" More text for a long caption.".repeat(400));
  });
  await still(page);
  const now = () =>
    page.evaluate(() => {
      const p = document.querySelector(".panzoom-scrollable");
      return {
        open: !!document.querySelector(".panzoom-overlay.open"),
        focus: [...document.querySelectorAll(".panzoom-overlay *")].indexOf(
          document.activeElement,
        ),
        onText: !!p && document.activeElement === p,
        top: p?.scrollTop,
        most: p && p.scrollHeight - p.clientHeight,
      };
    });
  const tab = async (shift) => {
    if (shift) await page.keyboard.down("Shift");
    await page.keyboard.press("Tab");
    if (shift) await page.keyboard.up("Shift");
    return now();
  };
  // Through them all, until one comes again.
  const order = [];
  let s = await tab();
  while (!order.includes(s.focus) && order.length < 50) {
    order.push(s.focus);
    s = await tab();
  }
  const first = Math.min(...order),
    last = Math.max(...order);
  check(
    "Tab goes round the controls",
    s.focus === order[0] && order.length > 5,
    order,
  );
  for (let i = 0; i < order.length && s.focus !== first; i++) s = await tab();
  s = await tab(true);
  check("Shift+Tab on the first goes to the last", s.focus === last, [
    order,
    s.focus,
  ]);
  s = await tab();
  check("Tab on the last goes to the first", s.focus === first, [
    order,
    s.focus,
  ]);

  for (let i = 0; i < order.length && !s.onText; i++) s = await tab();
  check("the long caption takes the focus", s.onText && s.most > 400, s);
  await page.keyboard.press("Space");
  const down = await now();
  check("Space scrolls it", down.open && down.top > s.top + 20, [s, down]);
  await page.keyboard.down("Shift");
  await page.keyboard.press("Space");
  await page.keyboard.up("Shift");
  const up = await now();
  check("Shift+Space scrolls back", up.open && up.top === s.top, [s, up]);
  for (let i = 0; i < 3; i++) await page.keyboard.down("Space");
  await page.keyboard.up("Space");
  const held = await now();
  check(
    "Space held goes on scrolling",
    held.open && held.top > s.top + 2.5 * (down.top - s.top),
    [down, held],
  );
  await page.close();
}

// Page F, an image with its caption in a panel at the side.
{
  const page = await go("examples/f-cell-options-r.html", 9);
  const first = await look(page);
  check("in the middle, beside the panel", Math.abs(first.x - 600) > 50, first);
  let s = await press(page, "+");
  check("+ keeps the middle", Math.abs(s.x - first.x) < 2, [first.x, s.x]);
  s = await press(page, "+", "-");
  check("- keeps the middle", Math.abs(s.x - first.x) < 2, [first.x, s.x]);
  await page.close();
}

// Caps Lock: c, r, and Shift+r (which some systems then send as "r").
{
  const page = await go("index.html");
  const caps = async (key, shiftKey) => {
    await page.evaluate(
      (key, shiftKey) => {
        const init = { key, shiftKey, modifierCapsLock: true, bubbles: true };
        document.activeElement.dispatchEvent(
          new KeyboardEvent("keydown", init),
        );
      },
      key,
      shiftKey,
    );
    await still(page);
    return look(page);
  };
  check("c hides the caption", !(await caps("C", false)).caption, null);
  let s = await caps("R", false);
  check("r turns right", s.way > 0, s);
  await press(page, "0");
  s = await caps("r", true);
  check("Shift+r turns left", s.way < 0, s);
  await page.close();
}

// A mouse press whose release the page never gets, on an image that fits and
// on a zoomed one, then a move with no button, or a press, and a click on
// the background.
for (const zoomed of [false, true])
  for (const move of [true, false]) {
    const page = await go("index.html", 0, { animate: true });
    if (zoomed) await press(page, "+", "+", "+", "+");
    await page.evaluate(() => {
      window.addEventListener(
        "pointerup",
        (e) => {
          if (window.lose) e.stopImmediatePropagation();
        },
        true,
      );
      window.lose = true;
    });
    const place = () =>
      page.$eval(".panzoom-overlay", (o) => {
        const r = o.querySelector("img").getBoundingClientRect();
        return {
          x: Math.round(r.x),
          y: Math.round(r.y),
          dragging: o.classList.contains("dragging"),
        };
      });
    const same = (a, b) => a.x === b.x && a.y === b.y && !b.dragging;
    const name = `${zoomed ? "zoomed" : "whole"}, lost release`;
    const before = await place();
    await page.mouse.move(600, 350);
    await page.mouse.down();
    await page.mouse.up();
    await page.evaluate(() => {
      window.lose = false;
    });
    if (move) {
      await page.mouse.move(760, 420, { steps: 4 });
      await still(page);
      const s = await place();
      check(`${name}: the image stays`, same(before, s), [before, s]);
    }
    await page.mouse.click(600, 350);
    await still(page);
    const s = await place();
    check(`${name}: a click ends it`, same(before, s), [before, s]);
    await page.mouse.move(600, 350);
    await page.mouse.down();
    await page.mouse.move(640, 350, { steps: 4 });
    await still(page);
    const d = await place();
    check(`${name}: the next drag works`, d.dragging && d.x === before.x + 40, [
      before,
      d,
    ]);
    await page.mouse.up();
    await press(page, "0");
    await page.mouse.click(20, 350);
    await still(page);
    check(`${name}: the background closes`, !(await look(page)).open, null);
    await page.close();
  }

// The end.
await browser.close();
console.log(failed ? `keys: ${failed} FAILED` : "keys ok");
if (failed) process.exitCode = 1;
