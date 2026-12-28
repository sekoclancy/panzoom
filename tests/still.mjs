/*
  still(page), shared by the suites: waits for the viewer instead of for a
  set time, so a check runs as soon as the last action has played out.
*/
// Waits until the viewer is still: its image loaded, no glide or bounce
// running (`panzoom-moving`), and the view the same for 5 frames.
export async function still(page) {
  await page.evaluate(() => {
    window.__still = null;
  });
  await page.waitForFunction(
    () => {
      const o = document.querySelector(".panzoom-overlay");
      const img = o.querySelector("img");
      const open = o.classList.contains("open");
      const r = img.getBoundingClientRect();
      const snap = JSON.stringify([
        o.className,
        r.x,
        r.y,
        r.width,
        r.height,
        img.style.transform,
        o.querySelector(".panzoom-panel").offsetHeight,
        o.querySelector(".panzoom-counter").textContent,
        o.querySelector(".panzoom-sheet").hidden,
        document.activeElement.className,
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
