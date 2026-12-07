/*
  JavaScript API checks (`window.QuartoPanzoom`), on the front page (render
  first):
  - open: an unmarked image a script made opens, anything else doesn't;
  - onClose: called once however the viewer closes (close button, Esc,
    Back, close()), and focus returns to `opener`;
  - observe: an image added later is reachable with Tab, `match` marks
    images, a second scan changes nothing, disconnect() stops it;
  - the button in the JavaScript section (#open-volcano): clicked, it opens
    the contour map with the mouse hint; with Enter, with the key hint, and
    focus returns to the button;
  - events: `panzoomopen` and `panzoomclose` bubble up from the image the
    viewer opened from, once each, none while stepping through a gallery,
    a close and an open when opened over an open viewer, and from the
    document for an image not on the page;
  - print: with the viewer open, the page prints, not the viewer.

  Usage, from tests/:
    npm run api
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

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const isOpen = (page) =>
  page.evaluate(() => !!document.querySelector(".panzoom-overlay.open"));

let failed = 0;
function check(name, ok, detail) {
  if (ok) return;
  failed++;
  console.log(
    `  FAILED ${name}${detail === undefined ? "" : `: ${JSON.stringify(detail)}`}`,
  );
}

const server = await serve(SITE);
const browser = await puppeteer.launch({
  executablePath: CHROME,
  args: ["--no-sandbox"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1200, height: 800 });
await page.goto(`http://127.0.0.1:${server.address().port}/index.html`, {
  waitUntil: "load",
});

check(
  "api",
  await page.evaluate(() =>
    ["open", "close", "observe"].every(
      (k) => typeof window.QuartoPanzoom?.[k] === "function",
    ),
  ),
);

// An unmarked image and a button to open it from, as a page script would
// add them.
await page.evaluate(() => {
  const marked = document.querySelector("img.panzoom");
  const main = document.querySelector("main");
  const img = Object.assign(document.createElement("img"), {
    src: marked.src,
    alt: "Scripted",
    id: "api-img",
  });
  const button = Object.assign(document.createElement("button"), {
    id: "api-opener",
    textContent: "Open",
  });
  main.append(img, button);
  window.__closes = 0;
  window.__open = () =>
    window.QuartoPanzoom.open(img, {
      opener: button,
      onClose: () => window.__closes++,
    });
});

check(
  "open: not an image",
  (await page.evaluate(
    () =>
      window.QuartoPanzoom.open(document.querySelector("main")) === false &&
      window.QuartoPanzoom.open(null) === false,
  )) && !(await isOpen(page)),
);

const CLOSERS = {
  "close button": () =>
    page.evaluate(() => document.querySelector(".panzoom-close").click()),
  Esc: () => page.keyboard.press("Escape"),
  Back: () => page.evaluate(() => history.back()),
  "close()": () => page.evaluate(() => window.QuartoPanzoom.close()),
};
let closes = 0;
for (const [name, closer] of Object.entries(CLOSERS)) {
  const opened = await page.evaluate(() => window.__open());
  await wait(150);
  check(`open, before ${name}`, opened === true && (await isOpen(page)));
  check(
    `shown, before ${name}`,
    await page.evaluate(
      () =>
        document.querySelector(".panzoom-overlay img").src ===
        document.getElementById("api-img").src,
    ),
  );
  await closer();
  await wait(200);
  const after = await page.evaluate(() => ({
    closes: window.__closes,
    focus: document.activeElement?.id,
    length: history.length,
  }));
  check(`closed by ${name}`, !(await isOpen(page)));
  check(`onClose after ${name}`, after.closes === ++closes, after);
  check(`focus on opener after ${name}`, after.focus === "api-opener", after);
}
await page.evaluate(() => window.QuartoPanzoom.close());
check(
  "close() while closed",
  (await page.evaluate(() => window.__closes)) === closes,
);

// Opened over an open viewer: the first onClose is called then, the second
// when the viewer closes.
const over = await page.evaluate(async () => {
  const log = [];
  const img = document.getElementById("api-img");
  window.QuartoPanzoom.open(img, {
    opener: document.getElementById("api-opener"),
    onClose: () => log.push("first"),
  });
  window.QuartoPanzoom.open(document.querySelector("img.panzoom"), {
    onClose: () => log.push("second"),
  });
  const mid = log.slice();
  window.QuartoPanzoom.close();
  await new Promise((r) => setTimeout(r, 200));
  return { mid, log, focus: document.activeElement?.id };
});
check(
  "open over an open viewer",
  over.mid.join() === "first" &&
    over.log.join() === "first,second" &&
    over.focus === "api-opener",
  over,
);

// The open and close events: from the image the viewer opened from (an
// image in a gallery, clicked, then stepped through), and from the
// document for an image not on the page.
await page.evaluate(() => {
  window.__events = [];
  const name = (t) =>
    t === document ? "document" : t.id || t.getAttribute("src");
  for (const type of ["panzoomopen", "panzoomclose"])
    document.addEventListener(type, (e) =>
      window.__events.push(
        `${type} ${name(e.target)} ${e.detail?.image === e.target || e.target === document}`,
      ),
    );
});
const events = () => page.evaluate(() => window.__events.splice(0).join(" | "));
const galleryImg = await page.evaluate(() => {
  const g = [...document.querySelectorAll("img.panzoom")].find(
    (i) => i.dataset.refParent || i.dataset.group || i.dataset.panzoomGroup,
  );
  g.id ||= "api-gallery-img";
  g.scrollIntoView({ block: "center" });
  return g.id;
});
await page.click(`#${galleryImg}`);
await wait(200);
await page.keyboard.press("ArrowRight");
await wait(200);
await page.keyboard.press("ArrowLeft");
await wait(200);
await page.keyboard.press("Escape");
await wait(200);
const clickedEvents = await events();
check(
  "events: open and close from the clicked image, none on steps",
  clickedEvents ===
    `panzoomopen ${galleryImg} true | panzoomclose ${galleryImg} true`,
  clickedEvents,
);
await page.evaluate((id) => {
  window.QuartoPanzoom.open(document.getElementById("api-img"));
  window.QuartoPanzoom.open(document.getElementById(id));
  window.QuartoPanzoom.close();
}, galleryImg);
await wait(200);
const overEvents = await events();
check(
  "events: opened over an open viewer, a close and an open",
  overEvents ===
    [
      "panzoomopen api-img true",
      "panzoomclose api-img true",
      `panzoomopen ${galleryImg} true`,
      `panzoomclose ${galleryImg} true`,
    ].join(" | "),
  overEvents,
);
await page.evaluate(() => {
  const loose = Object.assign(document.createElement("img"), {
    src: document.querySelector("img.panzoom").src,
    alt: "Not on the page",
  });
  window.__loose = loose;
  window.QuartoPanzoom.open(loose);
  window.QuartoPanzoom.close();
});
await wait(200);
const looseEvents = await page.evaluate(() =>
  window.__events
    .splice(0)
    .map((e) => e.replace(/ (true|false)$/, ""))
    .join(" | "),
);
check(
  "events: from the document for an image not on the page",
  looseEvents === "panzoomopen document | panzoomclose document",
  looseEvents,
);

// observe()
const observed = await page.evaluate(async () => {
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const src = document.querySelector("img.panzoom").src;
  const root = document.createElement("div");
  document.querySelector("main").append(root);
  const add = (cls) => {
    const img = Object.assign(document.createElement("img"), {
      src,
      className: cls,
    });
    root.append(img);
    return img;
  };
  const state = (img) => ({
    marked: img.classList.contains("panzoom"),
    tab: img.tabIndex,
    role: img.getAttribute("role"),
  });
  const out = {};
  const before = add("panzoom");
  const watch = window.QuartoPanzoom.observe(root, { match: ".late" });
  out.atStart = state(before);
  const late = add("panzoom"),
    matched = add("late"),
    other = add("other"),
    no = add("late nopanzoom");
  await tick();
  out.late = state(late);
  out.matched = state(matched);
  out.other = state(other);
  out.nopanzoom = state(no);
  // The marker keeps a scan from setting an image up again.
  late.removeAttribute("role");
  watch.scan();
  out.rescan = late.getAttribute("role");
  watch.disconnect();
  const after = add("late");
  await tick();
  out.afterDisconnect = state(after);
  // A function for `match`.
  const fn = window.QuartoPanzoom.observe(root, {
    match: (img) => img === after,
  });
  out.byFunction = state(after);
  fn.disconnect();
  // Options that aren't an object are ignored, as if none were given.
  out.notObject = ["", "img"].map((o) => {
    try {
      window.QuartoPanzoom.observe(root, o).disconnect();
      return null;
    } catch (e) {
      return String(e);
    }
  });
  out.notObjectOther = state(other);
  root.remove();
  return out;
});
const ready = (s) => s.marked && s.tab === 0 && s.role === "button";
check(
  "observe: image there at the start",
  ready(observed.atStart),
  observed.atStart,
);
check("observe: late marked image", ready(observed.late), observed.late);
check("observe: match marks", ready(observed.matched), observed.matched);
check(
  "observe: unmatched left alone",
  !observed.other.marked && observed.other.role === null,
  observed.other,
);
check(
  "observe: .nopanzoom left alone",
  !observed.nopanzoom.marked && observed.nopanzoom.role === null,
  observed.nopanzoom,
);
check("observe: set up once", observed.rescan === null, observed.rescan);
check(
  "observe: disconnect",
  !observed.afterDisconnect.marked,
  observed.afterDisconnect,
);
check(
  "observe: match function",
  ready(observed.byFunction),
  observed.byFunction,
);
check(
  "observe: options not an object ignored",
  observed.notObject.every((e) => e === null) &&
    !observed.notObjectOther.marked,
  observed,
);

// The button in the JavaScript section of the front page, clicked and
// pressed with Enter: open() shows the hint for how it was called.
const demo = async (how) => {
  await page.evaluate(() =>
    document.getElementById("open-volcano").scrollIntoView({ block: "center" }),
  );
  if (how === "click") await page.click("#open-volcano");
  else {
    await page.focus("#open-volcano");
    await page.keyboard.press("Enter");
  }
  await wait(200);
  const s = await page.evaluate(() => {
    const o = document.querySelector(".panzoom-overlay");
    return {
      shown:
        o.classList.contains("open") &&
        o.querySelector("img").src ===
          document.querySelector("#fig-volcano img").src,
      hint: o.querySelector(".panzoom-hint-keys").textContent,
    };
  });
  await page.keyboard.press("Escape");
  await wait(200);
  s.focus = await page.evaluate(() => document.activeElement?.id);
  return s;
};
const clicked = await demo("click");
check(
  "button clicked: contour map, mouse hint",
  clicked.shown && clicked.hint.startsWith("scroll to zoom"),
  clicked,
);
const entered = await demo("Enter");
check(
  "button and Enter: key hint, focus back on the button",
  entered.shown &&
    entered.hint.startsWith("+ and - to zoom") &&
    entered.focus === "open-volcano",
  entered,
);

// Print with the viewer open.
await page.evaluate(() => window.__open());
await wait(150);
await page.emulateMediaType("print");
const print = await page.evaluate(() => ({
  overlay: getComputedStyle(document.querySelector(".panzoom-overlay")).display,
  overflow: getComputedStyle(document.documentElement).overflow,
}));
check(
  "print: viewer hidden, page whole",
  print.overlay === "none" && print.overflow === "visible",
  print,
);
await page.emulateMediaType("screen");
check(
  "print: viewer back",
  (await isOpen(page)) &&
    (await page.evaluate(
      () =>
        getComputedStyle(document.querySelector(".panzoom-overlay")).display ===
        "block",
    )),
);

await browser.close();
server.close();
console.log(failed ? `api: ${failed} FAILED` : "api ok");
if (failed) process.exitCode = 1;
