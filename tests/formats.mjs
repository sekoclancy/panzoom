/*
  Other output formats (the Formats pages, render first):
  - revealjs (the slides U embeds): images open from a slide, the slide keys go to the viewer
    while it is open, Escape closes the viewer without the slide overview,
    the arrows move between slides again after it closes, in full screen
    the viewer adds no history entry and closes when full screen ends or on
    Back, which keeps full screen, a gallery steps
    within the slide, Back closes the viewer and keeps the slide, an image in
    a hidden fragment can't be clicked and opens once shown, a slide change
    from speaker view (its `setState` message) closes the viewer, and Back
    after it returns to the slide with the viewer still closed, and in a
    speaker view slide pane (`?receiver`, no history) a slide change closes
    the viewer too;
  - the frame on U: the slides load in it, an image there opens in the
    viewer inside the frame, with the frame in full screen it adds no
    history entry and closes when full screen ends or on Back, and the Full screen
    button asks for full screen on the frame, and is hidden in a browser
    without full screen;
  - dashboard (V): images open from a card, no card has an expand button
    (`expandable: false`), an image on a tab
    opens once the tab is selected, Back closes the viewer and keeps the
    dashboard page.
  Every image on both pages has alt text, which the viewer copies.

  Usage, from tests/:
    npm run formats
*/
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { steady, still, until } from "./still.mjs";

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
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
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

const isOpen = (page) =>
  page.evaluate(() => !!document.querySelector(".panzoom-overlay.open"));
// Wait for the viewer to open or close, for full screen to start or end, and
// for a slide or a gallery image. A check then says whether it did.
const opened = (page) =>
  until(page, () => document.querySelector(".panzoom-overlay.open"));
const closed = (page) =>
  until(page, () => !document.querySelector(".panzoom-overlay.open"));
const full = (page, on) =>
  until(page, (on) => !!document.fullscreenElement === on, on);
const slideIs = (page, h) =>
  until(page, (h) => window.Reveal.getIndices().h === h, h);
const imageIs = (page, i) =>
  until(
    page,
    (i) =>
      document
        .querySelector(".panzoom-overlay")
        ?.getAttribute("aria-label")
        .includes(`image ${i} of`),
    i,
  );
// The viewer's label names the image's place in a gallery.
const label = (page) =>
  page.evaluate(() =>
    document.querySelector(".panzoom-overlay")?.getAttribute("aria-label"),
  );
const viewerAlt = (page) =>
  page.evaluate(() => document.querySelector(".panzoom-overlay img")?.alt);

let failed = 0;
function check(name, ok, detail) {
  if (ok) return;
  failed++;
  console.log(
    `  FAILED ${name}${detail === undefined ? "" : `: ${JSON.stringify(detail)}`}`,
  );
}

// Clicks an image and waits for the viewer. Returns whether it opened, for
// checks that only mean something on an open viewer (that it closes, or has
// no history entry).
async function open(page, selector) {
  await steady(page, selector);
  await (await page.$(selector)).click();
  await opened(page);
  await still(page);
  return isOpen(page);
}

async function close(page) {
  await page.keyboard.press("Escape");
  await closed(page);
  await still(page);
}

// Every image is marked for panzoom and has alt text.
async function checkImages(page, name) {
  const imgs = await page.evaluate(() =>
    [
      ...document.querySelectorAll(
        "main img, #quarto-content img, .reveal .slides img",
      ),
    ].map((img) => ({
      src: img.getAttribute("src"),
      panzoom: img.classList.contains("panzoom"),
      alt: img.alt,
    })),
  );
  check(`${name}: images found`, imgs.length > 0);
  for (const img of imgs) {
    check(`${name}: ${img.src} marked`, img.panzoom);
    check(`${name}: ${img.src} alt text`, img.alt.length > 0);
  }
  return imgs.length;
}

async function checkDeck(browser, base) {
  const name = "revealjs-slides";
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${base}formats/${name}.html`, { waitUntil: "load" });
  await page.waitForFunction(() => window.Reveal?.isReady(), {
    timeout: 10000,
  });
  const n = await checkImages(page, name);

  const go = async (id) => {
    await page.evaluate((id) => {
      const i = [
        ...document.querySelectorAll(".reveal .slides > section"),
      ].findIndex((s) => s.id === id);
      window.Reveal.slide(i);
    }, id);
    await still(page);
  };
  const slide = () => page.evaluate(() => window.Reveal.getIndices().h);

  await go("single-image");
  const here = await slide();
  await open(page, "#single-image img");
  check(`${name}: opens`, await isOpen(page));
  check(
    `${name}: viewer alt`,
    (await viewerAlt(page)) ===
      "Sunset over a sandy beach, with a tall rock stack against the sun",
    await viewerAlt(page),
  );
  const fonts = await page.evaluate(() =>
    [".reveal", ".panzoom-overlay .panzoom-caption"].map(
      (s) => getComputedStyle(document.querySelector(s)).fontFamily,
    ),
  );
  check(`${name}: caption in the slide font`, fonts[0] === fonts[1], fonts);
  // A link in the caption has the color of a link on a slide.
  const links = await page.evaluate(() =>
    [".panzoom-caption", ".reveal .slides section.present"].map((s) => {
      const a = document.createElement("a");
      a.href = "#";
      document.querySelector(s).append(a);
      const c = getComputedStyle(a).color;
      a.remove();
      return c;
    }),
  );
  check(
    `${name}: caption link in the slide's color`,
    links[0] === links[1],
    links,
  );
  // Slides have no Bootstrap to give buttons the font size around them.
  const button = await page.evaluate(() => {
    const b = document.querySelector(".panzoom-toolbar button");
    const em = parseFloat(getComputedStyle(document.documentElement).fontSize);
    return b.getBoundingClientRect().width / em;
  });
  check(`${name}: toolbar buttons 2rem wide`, button === 2, button);
  for (const key of ["ArrowRight", "ArrowLeft", " ", "PageDown", "o"]) {
    await page.keyboard.press(key);
    await still(page);
  }
  check(
    `${name}: keys stay in the viewer`,
    (await slide()) === here && (await isOpen(page)),
    await slide(),
  );
  await close(page);
  check(`${name}: Escape closes`, !(await isOpen(page)));
  check(
    `${name}: no overview`,
    !(await page.evaluate(() => window.Reveal.isOverview())),
  );
  await page.keyboard.press("ArrowRight");
  await slideIs(page, here + 1);
  check(
    `${name}: arrows move between slides after closing`,
    (await slide()) === here + 1,
    await slide(),
  );

  // Full screen: the browser takes Escape to leave it, so the page never
  // sees the key; exitFullscreen() stands in for that.
  await go("single-image");
  await page.keyboard.press("f");
  await full(page, true);
  const fullOpened = await open(page, "#single-image img");
  check(
    `${name}: opens in full screen`,
    fullOpened && (await page.evaluate(() => !!document.fullscreenElement)),
  );
  // The viewer's own entry, not history.length: the entry an earlier
  // viewer left as a forward entry still counts in the length.
  check(
    `${name}: no history entry in full screen`,
    fullOpened && !(await page.evaluate(() => history.state?.panzoom)),
  );
  await page.evaluate(() => document.exitFullscreen());
  await closed(page);
  check(
    `${name}: leaving full screen closes`,
    fullOpened && !(await isOpen(page)),
  );

  // Back in full screen: the viewer has no entry there, so Back moves to the
  // slide before (revealjs keeps an entry per slide) and closes the viewer,
  // and full screen stays.
  await go("single-image");
  await page.keyboard.press("f");
  await full(page, true);
  const backOpened = await open(page, "#single-image img");
  await page.evaluate(() => history.back());
  await closed(page);
  await still(page);
  check(
    `${name}: Back in full screen closes`,
    backOpened && !(await isOpen(page)),
  );
  check(
    `${name}: Back in full screen keeps full screen`,
    await page.evaluate(() => !!document.fullscreenElement),
  );
  await page.evaluate(() => document.exitFullscreen());
  await full(page, false);

  await go("gallery");
  const gallery = await slide();
  await open(page, "#gallery img");
  check(
    `${name}: gallery opens`,
    /image 1 of 3/.test(await label(page)),
    await label(page),
  );
  await page.keyboard.press("ArrowRight");
  await imageIs(page, 2);
  await still(page);
  check(
    `${name}: gallery steps`,
    /image 2 of 3/.test(await label(page)) && (await slide()) === gallery,
    await label(page),
  );
  await page.goBack();
  await closed(page);
  await still(page);
  check(`${name}: Back closes`, !(await isOpen(page)));
  check(
    `${name}: Back keeps the slide`,
    (await slide()) === gallery,
    await slide(),
  );

  for (const id of ["plot", "wide-figure"]) {
    await go(id);
    await open(page, `#${id} img`);
    check(`${name}: ${id} opens`, await isOpen(page));
    await close(page);
  }

  await go("fragment");
  const hidden = await page.evaluate(() => {
    const img = document.querySelector("#fragment img");
    const r = img.getBoundingClientRect();
    const top = document.elementFromPoint(
      r.x + r.width / 2,
      r.y + r.height / 2,
    );
    return (
      getComputedStyle(img.closest(".fragment")).visibility === "hidden" ||
      top !== img
    );
  });
  check(`${name}: hidden fragment can't be clicked`, hidden);
  await page.evaluate(() => window.Reveal.next());
  await open(page, "#fragment img");
  check(`${name}: shown fragment opens`, await isOpen(page));
  await close(page);

  // Speaker view moves the main window with a `setState` message, which
  // keys can't block: the viewer closes with the slide it belongs to.
  await go("single-image");
  const before = await slide();
  const speakerOpened = await open(page, "#single-image img");
  await page.evaluate((h) => {
    window.postMessage(
      JSON.stringify({ method: "setState", args: [{ indexh: h, indexv: 0 }] }),
      "*",
    );
  }, before + 1);
  await slideIs(page, before + 1);
  await closed(page);
  await still(page);
  check(
    `${name}: speaker view slide change closes the viewer`,
    speakerOpened && (await slide()) === before + 1 && !(await isOpen(page)),
    await slide(),
  );
  await page.goBack();
  await slideIs(page, before);
  await still(page);
  check(
    `${name}: Back after it returns to the slide, viewer closed`,
    (await slide()) === before && !(await isOpen(page)),
    await slide(),
  );

  check(`${name}: no page errors`, errors.length === 0, errors);
  await page.close();

  // A speaker view slide pane: the deck with no history, moved by speaker
  // view. An image opened in it closes when its slide changes.
  const pane = await browser.newPage();
  await pane.setViewport({ width: 1280, height: 800 });
  await pane.goto(
    `${base}formats/${name}.html?receiver&history=false&postMessageEvents=true#/single-image`,
    { waitUntil: "load" },
  );
  await pane.waitForFunction(() => window.Reveal?.isReady(), {
    timeout: 10000,
  });
  const paneOpened = await open(pane, "#single-image img");
  await pane.evaluate(() => window.Reveal.next());
  await closed(pane);
  check(
    `${name}: slide pane viewer closes on a slide change`,
    paneOpened && !(await isOpen(pane)),
    paneOpened,
  );
  await pane.close();
  return n;
}

async function checkDashboard(browser, base) {
  const name = "v-dashboard-r";
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${base}formats/${name}.html`, { waitUntil: "load" });
  const n = await checkImages(page, name);
  const plot = '.card[data-title="Plot"] img';

  await open(page, plot);
  check(`${name}: opens`, await isOpen(page));
  check(
    `${name}: viewer alt`,
    (await viewerAlt(page)) ===
      "Heat map of the Maunga Whau volcano's heights, in yellow, orange, and red",
    await viewerAlt(page),
  );
  await close(page);
  check(`${name}: Escape closes`, !(await isOpen(page)));
  // `expandable: false`: no card has an expand button.
  check(
    `${name}: no expand buttons`,
    await page.evaluate(
      () => !document.querySelector(".bslib-full-screen-enter"),
    ),
  );

  const gallery = 'img[alt^="Waves breaking"]';
  await open(page, gallery);
  check(
    `${name}: gallery opens`,
    /image 1 of 3/.test(await label(page)),
    await label(page),
  );
  await page.keyboard.press("ArrowRight");
  await imageIs(page, 2);
  await still(page);
  check(
    `${name}: gallery steps`,
    /image 2 of 3/.test(await label(page)),
    await label(page),
  );
  await close(page);

  // The wide figure is on the tab not selected.
  await page.click('a[data-value="Wide figure"]');
  await open(page, 'img[alt^="Eight line plots"]');
  check(`${name}: image on a tab opens`, await isOpen(page));
  await close(page);

  // The page scrolls (`scrolling: true`), and the page tabs with it.
  await page.evaluate(() => window.scrollTo(0, 0));
  await steady(page, "#tab-photos");
  await page.click("#tab-photos");
  await open(page, 'img[alt^="Sunset over a sandy beach"]');
  check(`${name}: image on a second page opens`, await isOpen(page));
  await page.goBack();
  await closed(page);
  await still(page);
  const onPhotos = await page.evaluate(() =>
    document.querySelector("#photos").classList.contains("active"),
  );
  check(`${name}: Back closes`, !(await isOpen(page)));
  check(`${name}: Back keeps the dashboard page`, onPhotos);

  check(`${name}: no page errors`, errors.length === 0, errors);
  await page.close();
  return n;
}

async function checkFrame(browser, base) {
  const name = "u-revealjs-r";
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${base}formats/${name}.html`, { waitUntil: "load" });
  const frame = await (await page.$("iframe#slides")).contentFrame();
  await frame.waitForFunction(() => window.Reveal?.isReady(), {
    timeout: 15000,
  });
  await frame.evaluate(() => {
    const i = [
      ...document.querySelectorAll(".reveal .slides > section"),
    ].findIndex((s) => s.id === "single-image");
    window.Reveal.slide(i);
  });
  check(`${name}: opens in the frame`, await open(frame, "#single-image img"));
  await page.keyboard.press("Escape");
  await closed(frame);
  check(`${name}: Escape closes`, !(await isOpen(frame)));

  // The frame in full screen, from this page (what the Full screen button
  // does): only this page sees full screen end, so the viewer in the frame
  // must close along with it. exitFullscreen() stands in for Escape.
  await page.evaluate(() =>
    document.getElementById("slides").requestFullscreen(),
  );
  await full(page, true);
  check(
    `${name}: opens in the full-screen frame`,
    (await open(frame, "#single-image img")) &&
      (await page.evaluate(() => document.fullscreenElement?.id === "slides")),
  );
  check(
    `${name}: no history entry in the full-screen frame`,
    !(await frame.evaluate(() => history.state?.panzoom)),
  );
  await page.evaluate(() => document.exitFullscreen());
  await closed(frame);
  check(
    `${name}: leaving full screen closes the viewer in the frame`,
    !(await isOpen(frame)),
  );

  // Back with the frame in full screen: the slide in the frame changes, and
  // the viewer closes with it.
  await page.evaluate(() =>
    document.getElementById("slides").requestFullscreen(),
  );
  await full(page, true);
  const backOpened = await open(frame, "#single-image img");
  await page.evaluate(() => history.back());
  await closed(frame);
  await still(frame);
  check(
    `${name}: Back in the full-screen frame closes`,
    backOpened && !(await isOpen(frame)),
  );
  check(
    `${name}: Back in the full-screen frame keeps full screen`,
    await page.evaluate(() => document.fullscreenElement?.id === "slides"),
  );
  await page.evaluate(() => document.exitFullscreen());
  await full(page, false);

  // Headless Chrome may refuse full screen, so record the request itself.
  await page.evaluate(() => {
    Element.prototype.requestFullscreen = function () {
      window.__full = this.id;
      return Promise.resolve();
    };
  });
  await page.click("#slides-full-screen");
  check(
    `${name}: Full screen asks for the frame`,
    (await page.evaluate(() => window.__full)) === "slides",
  );
  check(`${name}: no page errors`, errors.length === 0, errors);
  await page.close();

  // A browser with no full screen for pages (iPhone Safari) gets no button.
  const phone = await browser.newPage();
  await phone.evaluateOnNewDocument(() => {
    for (const k of ["fullscreenEnabled", "webkitFullscreenEnabled"]) {
      Object.defineProperty(Document.prototype, k, { get: () => false });
    }
  });
  await phone.goto(`${base}formats/${name}.html`, { waitUntil: "load" });
  check(
    `${name}: no Full screen button without full screen`,
    await phone.evaluate(
      () => !document.getElementById("slides-full-screen").checkVisibility(),
    ),
  );
  await phone.close();
}

const server = await serve(SITE);
const base = `http://127.0.0.1:${server.address().port}/`;
// At once, each in a Chrome of its own: full screen and the focus are the whole
// browser's.
const counts = await Promise.all(
  [checkDeck, checkDashboard, checkFrame].map(async (run) => {
    const browser = await puppeteer.launch({
      executablePath: CHROME,
      args: ["--no-sandbox"],
    });
    try {
      return await run(browser, base);
    } finally {
      await browser.close();
    }
  }),
);
server.close();
console.log(
  failed
    ? `${failed} check(s) FAILED`
    : `formats: ok (${counts.slice(0, 2).join(" + ")} images)`,
);
process.exit(failed ? 1 : 0);
