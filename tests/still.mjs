/*
  Shared by the suites: these wait for the viewer instead of for a set time,
  so a check runs as soon as the last action has played out. still(page) is for
  the image, settle(page) also for opening and closing, until(page, test) for
  anything else, and steady(page, selector) for an element of the page before a
  click. Each takes a page or a frame.
*/
// Waits until `test` is true on the page. If it never is, goes on after 3 s, for
// the check that follows to fail.
export const until = (page, test, ...args) =>
  page
    .waitForFunction(test, { polling: "raf", timeout: 3000 }, ...args)
    .catch(() => {});

// Scrolls the first element that matches into view, and waits until it shows
// and has kept its place for 5 frames.
export async function steady(page, selector) {
  await page.evaluate((selector) => {
    window.__steady = null;
    document
      .querySelector(selector)
      .scrollIntoView({ block: "center", behavior: "instant" });
  }, selector);
  await until(
    page,
    (selector) => {
      const el = document.querySelector(selector),
        r = el.getBoundingClientRect(),
        at = [r.x, r.y, r.width, r.height].join();
      if (!el.checkVisibility() || !r.width || window.__steady?.at !== at)
        window.__steady = { at, frames: 0 };
      return window.__steady.frames++ >= 5;
    },
    selector,
  );
}

// Waits until the viewer is still: its image loaded, no glide or bounce
// running (`panzoom-moving`), and the view, the address and the page's place
// the same for 5 frames. A page that has not opened the viewer yet has none.
export async function still(page) {
  await page.evaluate(() => {
    window.__still = null;
  });
  await page.waitForFunction(
    () => {
      const o = document.querySelector(".panzoom-overlay");
      const img = o?.querySelector("img");
      const open = !!o?.classList.contains("open");
      const r = img?.getBoundingClientRect();
      const snap = JSON.stringify([
        location.href,
        scrollY,
        document.activeElement.className,
        o && [
          o.className,
          r.x,
          r.y,
          r.width,
          r.height,
          img.style.transform,
          o.querySelector(".panzoom-panel").offsetHeight,
          o.querySelector(".panzoom-counter").textContent,
          o.querySelector(".panzoom-sheet").hidden,
        ],
      ]);
      const busy =
        open && (!img.complete || o.classList.contains("panzoom-moving"));
      if (busy || window.__still?.snap !== snap)
        window.__still = { snap, frames: 0 };
      return window.__still.frames++ >= 5;
    },
    { polling: "raf", timeout: 5000 },
  );
}

// Waits until an open or close has played out: the viewer's history entry
// there while it is open and gone once closed (the browser steps back in its
// own time), full screen on or off if `full` says so, and the viewer still. If
// that never comes, goes on after 2 s, for the checks to fail.
export async function settle(page, full) {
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
}
