/*
  Smooth zoom checks, on the front page and page H (render first): the
  keys, toolbar buttons, a double-click, and a wheel notch glide to the new
  view in about 200 ms (a double-click back, 350 ms).
  - on the way, the size only goes one way, and the image moves in a
    straight line, never past the start or the end;
  - steps in quick succession add up to the same view as slow ones;
  - a drag or a new image ends the glide at once;
  - a trackpad's small steps, and "reduce motion", have no glide.

  Usage, from tests/:
    npm run zoom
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
const open = async (file, reduce) => {
  const page = await browser.newPage();
  await page.setViewport({ width: 1200, height: 800 });
  await page.emulateMediaFeatures([
    {
      name: "prefers-reduced-motion",
      value: reduce ? "reduce" : "no-preference",
    },
  ]);
  await page.goto(`http://127.0.0.1:${server.address().port}/${file}`);
  await page.evaluate(() => {
    window.QuartoPanzoom.open(document.querySelector("img.panzoom"));
    // Where the image is drawn: its left, top, and width on each frame.
    window.__at = () => {
      const r = document
        .querySelector(".panzoom-overlay > img")
        .getBoundingClientRect();
      return [r.left, r.top, r.width];
    };
    window.__moving = () => !!document.querySelector(".panzoom-moving");
    // The frames of what `act` starts, from before it to where it rests.
    window.__record = async (act) => {
      const frames = [window.__at()];
      const t0 = performance.now();
      let ms = 0;
      act();
      while (performance.now() - t0 < 650) {
        await new Promise(requestAnimationFrame);
        frames.push(window.__at());
        if (window.__moving()) ms = performance.now() - t0;
      }
      return { frames, ms };
    };
    window.__key = (key) =>
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
    window.__wheel = (deltaY) =>
      document.querySelector(".panzoom-overlay > img").dispatchEvent(
        new WheelEvent("wheel", {
          deltaY,
          clientX: 420,
          clientY: 330,
          bubbles: true,
          cancelable: true,
        }),
      );
  });
  await wait(400);
  return page;
};
// Frames strictly between the two ends, and how far any strays from the
// line between them, px.
const judge = ({ frames, ms }) => {
  const a = frames[0],
    b = frames.at(-1);
  let between = 0,
    stray = 0,
    back = 0,
    last = 0;
  for (const f of frames) {
    const k = (f[2] - a[2]) / (b[2] - a[2]);
    if (k > 0.02 && k < 0.98) between++;
    back = Math.max(back, last - k, k - 1);
    last = k;
    for (const i of [0, 1])
      stray = Math.max(stray, Math.abs(f[i] - (a[i] + (b[i] - a[i]) * k)));
  }
  return { ms: Math.round(ms), between, stray, back, from: a[2], to: b[2] };
};
const smooth = (j) =>
  j.between >= 3 && j.stray < 1.5 && j.back < 0.01 && j.ms > 120 && j.ms < 330;

const ACTS = [
  ["key +", () => window.__key("+")],
  ["wheel notch", () => window.__wheel(-120)],
  ["button +", () => document.querySelector(".panzoom-zoom-in").click()],
  ["key -", () => window.__key("-")],
  ["button -", () => document.querySelector(".panzoom-zoom-out").click()],
  ["key 0", () => window.__key("0")],
  ["wheel notch from the opening view", () => window.__wheel(-120)],
  ["button reset", () => document.querySelector(".panzoom-reset").click()],
];
for (const file of ["index.html", "examples/h-wide-and-tall-r.html"]) {
  const page = await open(file);
  for (const [name, act] of ACTS) {
    const j = judge(await page.evaluate(`window.__record(${act})`));
    check(`${file}: ${name} glides`, smooth(j), j);
  }
  // Five fast steps end where five slow ones do.
  const steps = async (gap) => {
    for (let i = 0; i < 5; i++) {
      await page.evaluate(() => window.__key("+"));
      await wait(gap);
    }
    await wait(350);
    const at = await page.evaluate(() => window.__at());
    await page.evaluate(() => window.__key("0"));
    await wait(350);
    return at;
  };
  const slow = await steps(300),
    fast = await steps(20);
  check(
    `${file}: fast steps add up`,
    slow.every((v, i) => Math.abs(v - fast[i]) < 1),
    { slow, fast },
  );
  // A double-click, in and back.
  for (const way of ["in", "back"]) {
    const rec = page.evaluate(() => window.__record(() => {}));
    await page.mouse.click(500, 380, { count: 2 });
    const j = judge(await rec);
    check(
      `${file}: double-click ${way} glides`,
      j.between >= 3 && j.stray < 1.5,
      j,
    );
    await wait(300);
  }
  // A small wheel step is there on the next frames, with no glide.
  const j = judge(
    await page.evaluate(() => window.__record(() => window.__wheel(-20))),
  );
  check(
    `${file}: a trackpad step is direct`,
    j.ms === 0 && j.between === 0 && j.to > j.from,
    j,
  );
  await page.evaluate(() => window.__key("0"));
  await wait(350);
  // A press during the glide ends it.
  await page.evaluate(() => window.__key("+"));
  await wait(60);
  await page.mouse.move(600, 380);
  await page.mouse.down();
  await wait(30);
  const held = await page.evaluate(() => window.__moving());
  await page.mouse.up();
  check(`${file}: a press ends the glide`, !held);
  await page.close();
}
const still = await open("index.html", true);
for (const [name, act] of ACTS) {
  const j = judge(await still.evaluate(`window.__record(${act})`));
  check(
    `reduced motion: ${name} jumps`,
    j.ms === 0 && j.between === 0 && j.from !== j.to,
    j,
  );
}

await browser.close();
server.close();
console.log(failed ? `zoom: ${failed} FAILED` : "zoom ok");
if (failed) process.exitCode = 1;
