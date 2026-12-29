/*
  Runs every npm script in package.json except the ones in SKIP, a few at
  a time. Each suite's output is held and printed whole when it ends; every
  suite runs even after a failure, and a summary closes the run. A new
  suite runs here without being listed.

  Usage, from tests/ (after `quarto render` from the repo root):
    npm run all
    JOBS=1 WORKERS=1 npm run all   # one at a time
*/
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";

// Machine-dependent (bench), Linux only and slow (offline), needs its own
// render (axe-site), or not a test (minify; lint runs from prek).
const SKIP = [
  "all",
  "axe-site",
  "lint",
  "lint:fix",
  "minify",
  "bench",
  "bench:save",
  "offline",
  "demo",
];

// A suite waits for the ones listed here: nojs reads the standalone pages.
const AFTER = { nojs: ["standalone"] };

// These measure times or what has loaded so far, which other suites can
// throw off: they run last, one at a time.
const ALONE = ["zoom", "lazy"];

// Longest first, so the pool ends together (seconds, 2026-12-09, one at a
// time). Suites not listed start last.
const SECONDS = {
  a11y: 180,
  test: 143,
  standalone: 63,
  contrast: 42,
  formats: 40,
  "mobile-nav": 22,
  nojs: 20,
  options: 18,
  share: 20,
  zoom: 25,
  lazy: 10,
  panel: 15,
  rotate: 25,
  toolbar: 10,
  touch: 15,
  lightbox: 13,
  api: 8,
  loading: 6,
  order: 0,
};

// Suites at once: 2 by default, as CRAN allows and a GitHub runner has; set
// more on a bigger machine: JOBS=8 WORKERS=32 npm run all. WORKERS is how many
// Chromes a suite that shares out its work may use (the main one, a11y); each
// has its own default.
const JOBS = Number(process.env.JOBS) || Math.min(2, os.availableParallelism());
const { WORKERS } = process.env;

const { scripts } = JSON.parse(
  fs.readFileSync(new URL("package.json", import.meta.url)),
);
const waiting = Object.keys(scripts)
  .filter((n) => !SKIP.includes(n))
  .sort((a, b) => (SECONDS[b] ?? -1) - (SECONDS[a] ?? -1));
const done = new Map(); // name -> { ok, seconds }
const running = new Set();
const t0 = Date.now();

function run(name) {
  return new Promise((resolve) => {
    const start = Date.now();
    const out = [];
    const child = spawn("npm", ["run", "-s", name], {
      env: {
        ...process.env,
        FORCE_COLOR: process.stdout.isTTY ? "1" : "0",
      },
    });
    child.stdout.on("data", (d) => out.push(d));
    child.stderr.on("data", (d) => out.push(d));
    child.on("close", (code) => {
      const seconds = (Date.now() - start) / 1000;
      process.stdout.write(`\n== npm run ${name}\n`);
      process.stdout.write(Buffer.concat(out));
      if (code !== 0) console.log(`\nnpm run ${name} FAILED`);
      resolve({ ok: code === 0, seconds });
    });
  });
}

await new Promise((finish) => {
  const next = () => {
    if (!waiting.length && !running.size) return finish();
    while (running.size < JOBS) {
      const i = waiting.findIndex((n) =>
        ALONE.includes(n)
          ? !running.size && waiting.every((w) => ALONE.includes(w))
          : (AFTER[n] ?? []).every(
              (d) => done.has(d) || !waiting.concat([...running]).includes(d),
            ),
      );
      if (i < 0) break;
      const [name] = waiting.splice(i, 1);
      running.add(name);
      run(name).then((r) => {
        running.delete(name);
        done.set(name, r);
        next();
      });
    }
  };
  next();
});

console.log("\n== Summary");
for (const [name, { ok, seconds }] of done)
  console.log(
    `${ok ? "pass" : "FAIL"}  ${seconds.toFixed(0).padStart(4)} s  ${name}`,
  );
const failed = [...done].filter(([, r]) => !r.ok).map(([n]) => n);
console.log(
  `\n${failed.length ? `${failed.length} failed: ${failed.join(", ")}` : "All passed"}` +
    ` in ${((Date.now() - t0) / 1000).toFixed(0)} s (JOBS=${JOBS}${WORKERS ? ` WORKERS=${WORKERS}` : ""})`,
);
process.exit(failed.length ? 1 : 0);
