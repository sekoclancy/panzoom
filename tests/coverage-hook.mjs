/*
  Loaded into each suite by coverage.mjs (NODE_OPTIONS=--import): has every
  Chrome the suite opens record what runs of panzoom.js, and writes the parts
  that ran to the folder COVERAGE_DIR. A page's record ends when it goes to
  another address or closes, so it is taken before that.
*/
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const { COVERAGE_DIR, COVERAGE_JS } = process.env;
const source = fs.readFileSync(COVERAGE_JS, "utf8");
const ran = new Uint8Array(source.length);
const out = path.join(COVERAGE_DIR, `${process.pid}.js.bin`);

// Functions come with the outer ones first, and each one's ranges too, so an
// inner one that didn't run overrules the outer one that did.
function add(result) {
  for (const script of result) {
    const now = new Uint8Array(source.length);
    for (const r of script.functions.flatMap((f) => f.ranges))
      now.fill(r.count ? 1 : 0, r.startOffset, r.endOffset);
    now.forEach((x, i) => {
      if (x) ran[i] = 1;
    });
  }
  fs.writeFileSync(out, ran);
}

async function watch(page) {
  const session = await page.createCDPSession();
  const ours = new Set();
  session.on("Debugger.scriptParsed", (s) => {
    if (s.length === source.length) ours.add(s.scriptId);
  });
  await session.send("Debugger.enable");
  await session.send("Debugger.setSkipAllPauses", { skip: true });
  await session.send("Profiler.enable");
  await session.send("Profiler.startPreciseCoverage", {
    callCount: true,
    detailed: true,
  });
  const take = () =>
    Promise.race([
      session
        .send("Profiler.takePreciseCoverage")
        .then(({ result }) => add(result.filter((s) => ours.has(s.scriptId))))
        .catch(() => {}),
      new Promise((r) => setTimeout(r, 2000)),
    ]);
  for (const name of ["goto", "reload", "goBack", "close"]) {
    const was = page[name].bind(page);
    page[name] = async (...args) => {
      await take();
      return was(...args);
    };
  }
  return take;
}

const launch = puppeteer.launch.bind(puppeteer);
puppeteer.launch = async (options) => {
  const browser = await launch(options);
  const takes = [];
  const watched = (owner) => {
    const newPage = owner.newPage.bind(owner);
    owner.newPage = async (...args) => {
      const page = await newPage(...args);
      takes.push(await watch(page));
      return page;
    };
  };
  watched(browser);
  const newContext = browser.createBrowserContext.bind(browser);
  browser.createBrowserContext = async (...args) => {
    const context = await newContext(...args);
    watched(context);
    return context;
  };
  const close = browser.close.bind(browser);
  browser.close = async () => {
    await Promise.all(takes.map((take) => take()));
    return close();
  };
  return browser;
};
