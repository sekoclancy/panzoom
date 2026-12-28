/*
  JavaScript API checks (`window.QuartoPanzoom`), on the front page (render
  first):
  - open: an unmarked image a script made opens, alone even with a group
    of marked images, and anything else doesn't;
  - onClose: called once however the viewer closes (close button, Esc,
    Back, close()), and focus returns to `opener`;
  - observe: an image added later is reachable with Tab, `match` marks
    images, a second scan changes nothing, disconnect() stops it;
  - the button in the JavaScript section (#open-volcano): clicked, it opens
    the contour map with the mouse hint; with Enter, with the key hint, and
    focus returns to the button;
  - events: `panzoomopen` and `panzoomclose` bubble up from the image the
    viewer opened from, once each, and none while stepping through a
    gallery. Opened over an open viewer, the close comes before its
    onClose. The same image opened again sends none. An image not on the
    page sends them from the document;
  - full screen: the toolbar button enters and leaves it with the viewer
    still open, Esc leaves it before it closes the viewer, closing leaves it
    and keeps the page where it was, a viewer opened right after stays open,
    and there is no button in a viewer opened in full screen or in a browser
    without it;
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

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const isOpen = (page) =>
  page.evaluate(() => !!document.querySelector(".panzoom-overlay.open"));

// Waits until an open or close has played out: the viewer's history entry
// there while it is open and gone once closed (the browser steps back in its
// own time), full screen on or off if `full` says so, and the viewer still. If
// that never comes, goes on after 2 s, for the checks to fail.
const settle = async (page, full) => {
  await page
    .waitForFunction(
      (full) =>
        !!document.querySelector(".panzoom-overlay.open") ===
          !!history.state?.panzoom &&
        (full === undefined || !!document.fullscreenElement === full),
      { polling: "raf", timeout: 2000 },
      full,
    )
    .catch(() => {});
  await still(page);
};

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
  await settle(page);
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
  await settle(page);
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

// The open and close events. Each entry ends with whether `detail.image` is
// the image.
await page.evaluate(() => {
  window.__events = [];
  const name = (t) =>
    t === document ? "document" : t.dataset.apiName || t.getAttribute("src");
  const log = (e) => {
    const img = e.target === document ? window.__loose : e.target;
    window.__events.push(
      `${e.type} ${name(e.target)} ${e.detail?.image === img}`,
    );
  };
  window.__stopEvents = () => {
    for (const type of ["panzoomopen", "panzoomclose"])
      document.removeEventListener(type, log);
  };
  for (const type of ["panzoomopen", "panzoomclose"])
    document.addEventListener(type, log);
  document.getElementById("api-img").dataset.apiName = "api-img";
});
const events = () => page.evaluate(() => window.__events.splice(0).join(" | "));
const shownSrc = () =>
  page.evaluate(() => document.querySelector(".panzoom-overlay img").src);

// A shown image in a gallery of two or more.
const found = await page.evaluate(() => {
  const group = (i) =>
    i.dataset.panzoomGroup || i.dataset.group || i.dataset.refParent;
  const opens = [...document.querySelectorAll("img.panzoom")].filter(
    (i) => group(i) && i.getClientRects().length > 0,
  );
  const g = opens.find(
    (i) => opens.filter((j) => group(j) === group(i)).length > 1,
  );
  if (!g) return false;
  g.dataset.apiName = "gallery";
  g.scrollIntoView({ block: "center" });
  return true;
});
check("events: the front page has a gallery to step through", found);
if (found) {
  await (await page.$('img[data-api-name="gallery"]')).click();
  await settle(page);
  const first = await shownSrc();
  await page.keyboard.press("ArrowRight");
  await settle(page);
  const second = await shownSrc();
  await page.keyboard.press("ArrowLeft");
  await settle(page);
  const back = await shownSrc();
  await page.keyboard.press("Escape");
  await settle(page);
  const clickedEvents = await events();
  check(
    "events: open and close from the clicked image, none on steps",
    second !== first &&
      back === first &&
      clickedEvents === "panzoomopen gallery true | panzoomclose gallery true",
    { first, second, back, clickedEvents },
  );

  // Opened over an open viewer. That one sends its close event, then calls
  // its onClose.
  await page.evaluate(() => {
    const on = (n) => () => window.__events.push(`onClose ${n}`);
    window.QuartoPanzoom.open(document.getElementById("api-img"), {
      onClose: on("api-img"),
    });
    window.QuartoPanzoom.open(
      document.querySelector('img[data-api-name="gallery"]'),
      { onClose: on("gallery") },
    );
    window.QuartoPanzoom.close();
  });
  await settle(page);
  const overEvents = await events();
  check(
    "events: opened over an open viewer, in order with onClose",
    overEvents ===
      [
        "panzoomopen api-img true",
        "panzoomclose api-img true",
        "onClose api-img",
        "panzoomopen gallery true",
        "panzoomclose gallery true",
        "onClose gallery",
      ].join(" | "),
    overEvents,
  );
}

// The same image opened again. The viewer stays open and sends no events.
// The first onClose is still called.
await page.evaluate(() => {
  const img = document.getElementById("api-img");
  window.QuartoPanzoom.open(img, {
    onClose: () => window.__events.push("onClose first"),
  });
  window.QuartoPanzoom.open(img);
  window.QuartoPanzoom.close();
});
await settle(page);
const againEvents = await events();
check(
  "events: the same image opened again sends none",
  againEvents ===
    "panzoomopen api-img true | onClose first | panzoomclose api-img true",
  againEvents,
);

await page.evaluate(() => {
  window.__loose = Object.assign(document.createElement("img"), {
    src: document.querySelector("img.panzoom").src,
    alt: "Not on the page",
  });
  window.QuartoPanzoom.open(window.__loose);
  window.QuartoPanzoom.close();
});
await settle(page);
const looseEvents = await events();
check(
  "events: from the document for an image not on the page",
  looseEvents === "panzoomopen document true | panzoomclose document true",
  looseEvents,
);
await page.evaluate(() => window.__stopEvents());

// The full screen button.
const full = () =>
  page.evaluate(() => {
    const b = document.querySelector(".panzoom-full");
    return {
      full: !!document.fullscreenElement,
      open: !!document.querySelector(".panzoom-overlay.open"),
      label: b.checkVisibility()
        ? b.getAttribute("aria-label") + (b.dataset.key || "")
        : null,
      y: Math.round(window.scrollY),
    };
  });
const openFull = async () => {
  await page.evaluate(() => window.__open());
  await settle(page);
  await page.click(".panzoom-full");
  await settle(page, true);
  return full();
};
const is = (s, isFull, open, label) =>
  s.full === isFull && s.open === open && (!open || s.label === label);
await page.evaluate(() => window.scrollTo(0, 700));
await wait(100);
const y0 = await page.evaluate(() => Math.round(window.scrollY));
let fs1 = await openFull();
check(
  "full screen: the button enters it",
  is(fs1, true, true, "Exit full screen (Esc)"),
  fs1,
);
await page.click(".panzoom-full");
await settle(page, false);
fs1 = await full();
check(
  "full screen: the button leaves it, viewer open",
  is(fs1, false, true, "Full screen"),
  fs1,
);
await page.click(".panzoom-full");
await settle(page, true);
await page.keyboard.press("Escape");
await settle(page, false);
fs1 = await full();
check(
  "full screen: Esc leaves it, viewer open",
  is(fs1, false, true, "Full screen"),
  fs1,
);
await page.keyboard.press("Escape");
await settle(page, false);
fs1 = await full();
check("full screen: Esc again closes the viewer", is(fs1, false, false), fs1);
for (const name of ["close button", "Back", "close()"]) {
  const before = await openFull();
  await CLOSERS[name]();
  await settle(page, false);
  fs1 = await full();
  check(
    `full screen: ${name} closes the viewer, leaves it, and keeps the page's place`,
    before.full && is(fs1, false, false) && fs1.y === y0,
    { before, after: fs1, y0 },
  );
}
await openFull();
await page.evaluate(() => {
  window.QuartoPanzoom.close();
  window.__open();
});
await settle(page, false);
fs1 = await full();
check(
  "full screen: a viewer opened while leaving it stays open",
  is(fs1, false, true, "Full screen"),
  fs1,
);
await page.evaluate(() => window.QuartoPanzoom.close());
await settle(page);
await page.evaluate(() => document.documentElement.requestFullscreen());
await page.evaluate(() => window.__open());
await still(page); // no history entry in full screen, for settle() to see
fs1 = await full();
check(
  "full screen: no button in a viewer opened in it",
  is(fs1, true, true, null),
  fs1,
);
await page.evaluate(() => document.exitFullscreen());
await settle(page, false);
await page.evaluate(() => {
  Object.defineProperty(document, "fullscreenEnabled", {
    configurable: true,
    value: false,
  });
  window.__open();
});
await settle(page);
fs1 = await full();
check(
  "full screen: no button in a browser without it",
  is(fs1, false, true, null),
  fs1,
);
await page.evaluate(() => {
  delete document.fullscreenEnabled;
  window.QuartoPanzoom.close();
});
await settle(page);

// An unmarked image in a group, given to open(): it opens alone, though
// the marked images of that group form a gallery.
const unmarked = await page.evaluate(async () => {
  const g = [...document.querySelectorAll("img.panzoom")].find(
    (i) => i.dataset.group || i.dataset.refParent || i.dataset.panzoomGroup,
  );
  if (!g) return null;
  const img = Object.assign(document.createElement("img"), { src: g.src });
  for (const k of ["group", "refParent", "panzoomGroup"])
    if (g.dataset[k]) img.dataset[k] = g.dataset[k];
  document.querySelector("main").append(img);
  const opened = window.QuartoPanzoom.open(img);
  await new Promise((r) => setTimeout(r, 150));
  const c = document.querySelector(".panzoom-overlay .panzoom-counter");
  const out = {
    opened,
    shown: document.querySelector(".panzoom-overlay img").src === img.src,
    alone: !c || c.offsetParent === null,
  };
  window.QuartoPanzoom.close();
  await new Promise((r) => setTimeout(r, 150));
  img.remove();
  return out;
});
check(
  "open: an unmarked image in a group opens alone",
  unmarked?.opened && unmarked.shown && unmarked.alone,
  unmarked,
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
  await settle(page);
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
  await settle(page);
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
await settle(page);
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
