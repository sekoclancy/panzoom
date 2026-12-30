/*
  Home and End in a gallery, on page M's looping gallery of three (render first):
  they show the last and first image, and Home on the first leaves it as it is.

  Usage, from tests/:
    npm run gallery
*/
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { settle } from "./still.mjs";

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
const page = await browser.newPage();
await page.emulateMediaFeatures([
  { name: "prefers-reduced-motion", value: "reduce" },
]);
page.on("pageerror", (e) => check("script error", false, e.message));
await page.goto(`${base}examples/m-figures-python.html`, { waitUntil: "load" });
await page.evaluate(() =>
  window.QuartoPanzoom.open(
    document.querySelector("#sec-looping-gallery img.panzoom"),
  ),
);
await settle(page);
const press = async (key) => {
  await page.keyboard.press(key);
  await settle(page);
  return page.evaluate(() => ({
    count: document.querySelector(".panzoom-counter").textContent,
    transform: document.querySelector(".panzoom-overlay img").style.transform,
  }));
};
for (const [key, count] of [
  ["End", "3 / 3"],
  ["Home", "1 / 3"],
]) {
  const s = await press(key);
  check(`${key} in the viewer`, s.count === count, s);
}
const zoomed = await press("+");
const s = await press("Home");
check(
  "Home on the first image leaves it as it is",
  s.transform === zoomed.transform,
  s,
);

await browser.close();
server.close();
console.log(failed ? `gallery: ${failed} FAILED` : "gallery ok");
if (failed) process.exitCode = 1;
