/*
  panzoom: full-screen pan/zoom viewer for `.panzoom` images, built on
  Panzoom (https://github.com/timmywil/panzoom; panzoom.min.js, loaded first
  as the global `Panzoom`), which does the panning and zooming. This file adds
  the viewer around it. What each control and option does is on the website
  (controls.qmd and reference.qmd); how it is done here, by the code.

  From the page (panzoom.lua writes it):
  - `window.PANZOOM_OPTIONS`, the document's options (see options() and
    keys());
  - `data-panzoom-*` on an <img>, its own options, which win over them;
  - the nearest <figcaption>, for the caption, and the hidden `.panzoom-desc`
    div that `data-panzoom-desc` names, for the description, both as Quarto
    rendered them (math, citations, cross-references).

  A gallery is the images with the same group: `data-panzoom-group` (cell
  option), else `data-group` (`group="..."` on a markdown image), else
  `data-ref-parent` (subfigures of one figure), as Quarto's lightbox groups
  them.
*/
(() => {
  const SELECTOR = "img.panzoom:not(.nopanzoom)";
  // Swipes on an image that fits the screen, as lightbox (GLightbox) has
  // them: px sideways that switch images, and down or up that close the
  // viewer, with a mouse (its `dragToleranceX` and `dragToleranceY`); with
  // a finger, more px sideways, and a share of the screen height down or up.
  const SWIPE = 40,
    SWIPE_CLOSE = 65;
  const SWIPE_TOUCH = 31,
    SWIPE_CLOSE_TOUCH = 0.3;
  const DOUBLETAP_MS = 350; // max gap between two taps counted as a double-tap
  const DOUBLETAP_PX = 60; // max distance between them, a finger being imprecise
  const ZOOM_MS = 200; // a zoom step or reset glides this long (glide())
  const TURN_MS = 250; // a quarter turn or a flip
  const BACK_MS = 350; // a double-click back to the opening view, a longer way
  // A wheel turn of at least this many px is a mouse wheel's notch, which
  // glides. A trackpad sends smaller ones, which follow the fingers.
  const NOTCH = 80;
  const DOUBLE_ZOOM = 2; // zoom of a double-click or double-tap (doubleZoom())
  const THIN = 0.25; // fit: auto fills the screen below this fraction of it
  const STRIP = 3; // ...but only for images at least this many times wider than tall (or vice versa)
  const BOUNCE = 40; // px a key or scroll pan overshoots an image's end
  const STRETCH = 80; // px a drag can pull an image past its end, at most
  const OUT = 120,
    BACK = 200; // ms out past the end, and back
  const RUN = 200; // ms: wheel events closer than this are one held scroll
  const FITS = ["auto", "contain", "height", "width"];
  const POSITIONS = ["bottom", "top", "left", "right"];
  // Arrow keys Ctrl/Cmd makes pan instead of switching gallery images (or,
  // for Up/Down, instead of doing nothing); not user-rebindable (see KEYS).
  const KEYS_PAN = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];
  const NARROW = 769; // px: below this width, left and right show below (as lightbox)
  // Button icons: strokes on a 24 px grid, drawn in the button text color.
  // An SVG looks the same in every font (slide fonts drew the ×, ‹ and ›
  // characters thin or off-center) and follows forced colors.
  const ICONS = {
    close: "M6 6l12 12M18 6 6 18",
    prev: "M15 4l-8 8 8 8",
    next: "M9 4l8 8-8 8",
    "zoom-out": "M5 12h14",
    "zoom-in": "M12 5v14M5 12h14",
    // A counterclockwise arrow round a circle (↺).
    reset: "M4 12a8 8 0 1 0 2.34-5.66L4 9M4 4.5V9h4.5",
    // A box with two lines of text in it, like subtitles. Not an "i",
    // which reads like a hint.
    caption:
      "M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM7 12h10M7 15.5h6",
    // A light bulb.
    hint: "M9 18h6M10 21.5h4M12 2.5a6.5 6.5 0 0 0-4 11.6c.7.6 1 1.2 1 1.9h6c0-.7.3-1.3 1-1.9a6.5 6.5 0 0 0-4-11.6z",
    // A question mark.
    help: "M8.5 8.5a3.5 3.5 0 1 1 5 3.2c-.9.4-1.5 1.2-1.5 2.2v.6M12 19v.01",
    // Four corners, pointing out, and pointing in to leave full screen.
    full: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5",
    // Two links of a chain.
    share:
      "M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1",
    // An arrow round a circle, clockwise and counterclockwise, with a dot in
    // the middle to tell it from reset.
    "rotate-right": "M20 12a8 8 0 1 1-2.34-5.66L20 9M20 4.5V9h-4.5M12 12v.01",
    "rotate-left": "M4 12a8 8 0 1 0 2.34-5.66L4 9M4 4.5V9h4.5M12 12v.01",
    // Two triangles, mirrored across a line.
    flip: "M12 4v16M8.5 7v10H3zM15.5 7v10H21z",
    // Four small squares.
    gallery: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
    "full-exit": "M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5",
  };
  // Where the toolbar (zoom, reset, caption, hint, full screen) goes: in a corner of the
  // image space (bottom right by default), centered below or above it, or
  // nowhere.
  const TOOLBARS = [
    "bottom-right",
    "bottom-left",
    "bottom",
    "top-right",
    "top-left",
    "top",
    "none",
  ];
  // What `toolbar-buttons` can name, in the toolbar's order, and the buttons
  // each stands for (classes). The ? button always stays: it opens the
  // list of all controls, which has the ones left out.
  const TOOLS = {
    zoom: ["panzoom-zoom-out", "panzoom-zoom-in"],
    reset: ["panzoom-reset"],
    rotate: ["panzoom-rotate-left", "panzoom-rotate-right"],
    flip: ["panzoom-flip"],
    caption: ["panzoom-caption-toggle"],
    hint: ["panzoom-hint-line"],
    help: ["panzoom-hint-toggle"],
    link: ["panzoom-share"],
    "full-screen": ["panzoom-full"],
  };
  const DEFAULT_TOOLS = [
    "zoom",
    "reset",
    "caption",
    "hint",
    "help",
    "link",
    "full-screen",
  ];
  const icon = (name) =>
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" ' +
    'stroke="currentColor" stroke-width="2.5" stroke-linecap="round" ' +
    `stroke-linejoin="round"><path d="${ICONS[name]}"/></svg>`;
  // A toolbar button: its icon, named by its aria-label.
  const tool = (name, label, cls, attrs) =>
    `<button class="${cls}" aria-label="${label}"${attrs ? ` ${attrs}` : ""}>` +
    `${icon(name)}</button>`;
  // Per-image color options: data attribute (as in `dataset`) -> CSS variable.
  const STYLES = {
    panzoomBackdrop: "--panzoom-backdrop",
    panzoomPanelBackground: "--panzoom-panel-bg",
    panzoomPanelColor: "--panzoom-panel-fg",
    panzoomLinkColor: "--panzoom-link",
  };
  // The default keys of the actions `keys:` can rebind (KeyboardEvent.key
  // values; as in panzoom.lua). Tab, Enter, Space, the arrows, Page Up/Down,
  // Home and End stay fixed.
  const KEYS = {
    caption: ["c"],
    hint: ["h"],
    help: ["?", "/"],
    close: ["Escape"],
    reset: ["0"],
    "zoom-in": ["+", "="],
    "zoom-out": ["-"],
    "rotate-right": ["r"],
    "rotate-left": ["R"],
    flip: ["f"],
    gallery: ["g"],
  };
  // Actions added after `keys:` was: their default keys give way to a page
  // that already uses the key for something else (as in panzoom.lua).
  const YIELDS = ["help", "rotate-right", "rotate-left", "flip", "gallery"];

  // Parts of the viewer, made the first time it opens (see build()).
  let overlay,
    img,
    closeBtn,
    prevBtn,
    nextBtn,
    toolbar,
    zoomOutBtn,
    resetBtn,
    zoomInBtn,
    flipBtn,
    captionBtn,
    hintLineBtn,
    hintBtn,
    fullBtn,
    shareBtn,
    counter,
    status,
    spoken,
    footer,
    caption,
    desc,
    hint;
  // The number of the latest image load, and the timer that shows
  // "Loading image" while it takes long (see load()).
  let loadId = 0,
    loadTimer = null;
  // The next and previous images, loaded early (see loadNear()).
  let near = [];
  let pz = null,
    opts,
    press = null,
    returnFocus = null,
    openedFrom = null,
    margin = 0,
    marginX = 0;
  // The last touch tap that could start a double-tap (a single, stationary
  // touch release; see release()), or null. Desktop already gets a reset
  // from the browser's own "dblclick" event; this is only for touch, where
  // Panzoom's own preventDefault() on pointerdown (needed for its drag/pinch
  // gesture) keeps WebKit from ever synthesizing one from two taps.
  let lastTap = null;
  // Where the caption band is now (see place()): opts.descPosition, or
  // bottom instead of left or right on a narrow screen.
  let side = "bottom";
  // Whether the viewer was opened with the mouse or a tap (see close()).
  let byPointer = false;
  // Whether the hint line names the touch gestures: a tap opened the viewer
  // (see hintParts()).
  let touchHint = false;
  // The page's own inline overflow and scrollbar-gutter, put back on close.
  let pageStyle = null;
  // The page behind the open viewer is inert, so focus, Tab, and screen
  // readers stay in the viewer: each other child of <body>, with whether
  // it was inert before, put back on close.
  let inerted = [];
  // The kind of pointer last pressed: a click doesn't say whether it came
  // from a tap in every browser.
  let lastPointer = "";
  // The list of all controls (see openSheet()), the part of it that scrolls,
  // what had the focus when it opened, and whether a tap opened it.
  let sheet = null,
    sheetList = null,
    sheetFrom = null,
    sheetTouch = false;
  // The panel of all the gallery's images (see openGrid()), the part of it that
  // scrolls, and what had the focus when it opened.
  let grid = null,
    gridList = null,
    gridFrom = null;
  // The zoom being drawn (see glide()): where the image starts from, until
  // the next paint(), and its animation.
  let glideFrom = null,
    glideMs = 0,
    gliding = null,
    glideStart = null;
  // The view paint() last drew: the image's place on screen, its scale and
  // how it is turned.
  let drawn = null;
  // The page's address when the viewer opened (see show()).
  let pageAddress = null;
  let bouncing = false,
    bounceTimer = null;
  // A held scroll or key sends a run of pans (see panPx()): whether this
  // run already bounced off an end, and when the last wheel pan came.
  let runBounced = false,
    lastWheel = -Infinity;
  // With "reduce motion" set, a pan that runs into an end stops there and
  // a drag past an end snaps back, instead of bouncing or sliding.
  const motion = window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;
  function reducedMotion() {
    return !!motion?.matches;
  }
  // The toolbar fades out after --panzoom-toolbar-fade-delay (panzoom.css)
  // with no pointer, wheel, key, or focus in the viewer, and comes back on
  // any of them. It stays while hovered or focused (panzoom.css). A tap on
  // the faded toolbar only brings it back: `fadedTap` holds whether the
  // last press found it faded (by its opacity, since keyboard focus keeps
  // it), and its click is dropped.
  let fadeTimer = null,
    fadedTap = false;
  // The delay in ms, or null for none (`none`, or a value that isn't a time).
  function fadeDelay() {
    const v = getComputedStyle(overlay)
      .getPropertyValue("--panzoom-toolbar-fade-delay")
      .trim();
    const m = /^(\d*\.?\d+)(ms|s)$/.exec(v);
    return m ? +m[1] * (m[2] === "s" ? 1000 : 1) : null;
  }
  function wake() {
    clearTimeout(fadeTimer);
    fadeTimer = null;
    overlay.classList.remove("panzoom-toolbar-faded");
    if (!isOpen()) return;
    const delay = fadeDelay();
    if (delay == null) return;
    fadeTimer = setTimeout(() => {
      overlay.classList.add("panzoom-toolbar-faded");
    }, delay);
  }
  // Where the image's center is held, on screen, along an axis where it is
  // smaller than the screen ({ x, y }; null: centered). Only zooming sets
  // it (see zoomAt()); opening, reset and zooming out to the whole image
  // clear it.
  let held = { x: null, y: null };
  // The focal point: where the image was clicked on the page, as fractions
  // of its width and height ({ el, fx, fy }), or null (opened from the
  // keyboard).
  let clicked = null;
  // The view a link asked for (see viewIn()), until another image shows, and
  // where setView() put it.
  let asked = null,
    askedAt = null;
  let gallery = [],
    index = 0;
  // Back closes the viewer: opening adds a history entry (same URL), which
  // Back leaves, and closing any other way steps back over it (see
  // close()). `leaving` is a link's address to follow once that step is
  // done. `stepping`: that step hasn't landed yet (history.back() is
  // asynchronous); a viewer opened meanwhile adds its entry once it has.
  let inHistory = false,
    leaving = null,
    stepping = false;
  // Opened in full screen (e.g. revealjs `f`). Escape there belongs to the
  // browser: it leaves full screen and never reaches the page, so the
  // viewer closes along with full screen (see the fullscreenchange
  // listener). It adds no history entry then: Firefox leaves full screen
  // when a framed page changes its history.
  let inFullscreen = false;
  // Leaving the full screen the viewer's own button asked for has started
  // but not landed (it is asynchronous): a viewer opened meanwhile was not
  // opened in full screen.
  let leavingFull = false;
  // The pages this one is framed in, as far up as the same origin allows,
  // each with the frame that holds the page below it. A page around this
  // one may put that frame in full screen (a Full screen button on it), and
  // then only that page sees full screen start and end.
  const framedIn = [];
  try {
    for (let w = window; w.parent !== w; w = w.parent) {
      framedIn.push({ doc: w.parent.document, frame: w.frameElement });
    }
  } catch {}
  // In full screen: this page, or a frame (or element) around it.
  function isFullscreen() {
    return (
      !!document.fullscreenElement ||
      framedIn.some((f) => {
        const full = f.doc.fullscreenElement;
        return !!full && full.contains(f.frame);
      })
    );
  }
  // In full screen by the viewer's own button.
  function ownFull() {
    return (
      !inFullscreen && document.fullscreenElement === document.documentElement
    );
  }
  // The full screen button. It asks for the whole page, not the viewer, so
  // the backdrop still shows the page through it. Escape then leaves full
  // screen first, and closes the viewer when pressed again: most browsers
  // keep that first Escape to themselves, and onKey() does the same with one
  // that reaches the page.
  function toggleFull() {
    if (ownFull()) return leaveFull();
    document.documentElement.requestFullscreen().then(
      () => {
        // Closed before the browser got there.
        if (!isOpen()) leaveFull();
      },
      () => {},
    );
  }
  // Going in and out of full screen can move the page behind the viewer;
  // `pos` puts it back to that scroll position.
  function leaveFull(pos) {
    leavingFull = true;
    document
      .exitFullscreen()
      .catch(() => {})
      .then(() => {
        leavingFull = false;
        if (pos && !isOpen()) window.scrollTo(pos.x, pos.y);
      });
  }
  // Hides a group with no button to show, and its divider: each one but the
  // first shown has one before it.
  function showGroups() {
    let first = true;
    for (const g of toolbar.querySelectorAll(".panzoom-toolbar-group")) {
      g.hidden = ![...g.children].some(
        (b) => !b.hidden && !b.classList.contains("panzoom-left-out"),
      );
      const sep = g.previousElementSibling;
      if (sep) sep.hidden = g.hidden || first;
      if (!g.hidden) first = false;
    }
    // The gallery counter goes below a toolbar at the top left.
    overlay.style.setProperty(
      "--panzoom-toolbar-height",
      `${toolbar.offsetHeight}px`,
    );
  }
  // Leaves out the buttons `toolbar-buttons` doesn't name.
  function pickTools() {
    const picked = window.PANZOOM_OPTIONS?.toolbarButtons || DEFAULT_TOOLS;
    for (const [name, buttons] of Object.entries(TOOLS))
      for (const cls of buttons)
        toolbar
          .querySelector(`.${cls}`)
          .classList.toggle(
            "panzoom-left-out",
            name !== "help" && !picked.includes(name),
          );
    // One button more than a phone has room for in a row: there it is only in
    // the list of all controls, unless the page asks for it.
    hintLineBtn.classList.toggle(
      "panzoom-not-on-phone",
      !window.PANZOOM_OPTIONS?.toolbarButtons,
    );
  }
  // The button shows only where the page can go full screen (not on an
  // iPhone, nor in a frame that doesn't allow it), and not in a viewer opened
  // in full screen, which closes when full screen ends.
  function showFull() {
    const full = ownFull();
    fullBtn.hidden = inFullscreen || !document.fullscreenEnabled;
    showGroups();
    fullBtn.setAttribute(
      "aria-label",
      full ? "Exit full screen" : "Full screen",
    );
    fullBtn.innerHTML = icon(full ? "full-exit" : "full");
    nameKeys(fullBtn, full ? ["Escape"] : []);
    fillSheet();
  }
  // The page's scroll position right as the viewer opened. The viewer's
  // pushState keeps the page's URL, including any #anchor, so stepping back
  // over it returns to an entry with that same #anchor: the browser
  // re-scrolls to the anchor's own position there instead of keeping the
  // page where it was. Put it back once that happens (see close()).
  let openScroll = null;
  // The classes the shown image added to the viewer (see restyle()).
  let imageClasses = [];
  // The caption button and the c key hide the caption (with the
  // description), and the h key and the list's "Hint line" row the hint, for
  // as long as the page is open, so a gallery stays that way. For the hint, they
  // flip each image's own start (shown, or hidden with `hint: hide`); an
  // image with no hint ignores them.
  let hideCaption = false,
    flipHint = false;
  // The document's keys (see keys()): action -> list of keys.
  let bindings = null;
  // The size of the caption band fit() last left room for (see refit()).
  let fittedTo = "";
  // The opening view fit() set ({ s, x, y }), to tell whether the reader
  // has zoomed or panned since.
  let opening = null;
  // How the reader turned the image: `angle` in degrees clockwise, before
  // `mirror` (-1 when flipped left to right on the screen). Another image,
  // or closing, puts it back.
  let turned = { angle: 0, mirror: 1 };
  // The image's size on its own axes (w, h), and as it lies on the screen,
  // unscaled (across, down): swapped when it is on its side.
  function dims() {
    const w = img.naturalWidth,
      h = img.naturalHeight,
      onSide = turned.angle % 180 !== 0;
    return { w: w, h: h, across: onSide ? h : w, down: onSide ? w : h };
  }
  // The `onClose` of a viewer opened with QuartoPanzoom.open(), called once
  // when it closes.
  let onClose = null;

  // Document-wide options, overridden by the image's data attributes.
  function options(el) {
    const o = window.PANZOOM_OPTIONS || {};
    const d = el?.dataset || {};
    // `hint`: true or "show" (the default), "hide" (starts hidden), or
    // false (none: the hint key does nothing).
    const hintMode = (v) => {
      if (v === false || v === "false") return "none";
      return v === "hide" ? "hide" : "show";
    };
    const flag = (v, dflt) =>
      v !== undefined ? v !== "false" && v !== false : dflt;
    const maxZoom = Number(d.panzoomMaxZoom ?? o.maxZoom);
    const fit = d.panzoomFit ?? o.fit;
    const bar = d.panzoomToolbar ?? o.toolbar;
    const pos = d.panzoomDescPosition ?? o.descPosition ?? pagePosition(el);
    return {
      fit: FITS.indexOf(fit) >= 0 ? fit : "auto",
      descPosition: POSITIONS.indexOf(pos) >= 0 ? pos : "bottom",
      toolbar: TOOLBARS.indexOf(bar) >= 0 ? bar : "bottom-right",
      maxZoom: maxZoom > 0 ? maxZoom : 4,
      hint: hintMode(d.panzoomHint ?? o.hint),
      caption: flag(d.panzoomCaption, flag(o.caption, true)),
      loop: flag(o.loop, false),
    };
  }

  // Where the page puts the image's caption (`fig-cap-location`), as a
  // `desc-position`: the default when neither the image nor the document
  // sets one. A margin caption is beside the image on the margin side,
  // which a right-to-left page puts on the left. A subfigure looks at its
  // own caption, then its parent figure's.
  function pagePosition(el) {
    let fig = el?.closest("figure");
    for (let i = 0; fig && i < 2; i++) {
      const cap = fig.querySelector(":scope > figcaption");
      if (cap?.classList.contains("quarto-float-caption-top")) return "top";
      if (cap?.classList.contains("margin-caption")) {
        return getComputedStyle(fig).direction === "rtl" ? "left" : "right";
      }
      fig = fig.parentElement?.closest("figure");
    }
    return "bottom";
  }

  // Each action's keys: the document's `keys:` (a list, or false for
  // none; panzoom.lua has checked them), else the defaults.
  function keys() {
    if (bindings) return bindings;
    const o = window.PANZOOM_OPTIONS?.keys || {};
    bindings = {};
    Object.keys(KEYS).forEach((a) => {
      bindings[a] = o[a] === false ? [] : Array.isArray(o[a]) ? o[a] : KEYS[a];
    });
    YIELDS.filter((a) => !Array.isArray(o[a])).forEach((a) => {
      bindings[a] = bindings[a].filter(
        (k) => !Object.values(o).some((l) => Array.isArray(l) && l.includes(k)),
      );
    });
    return bindings;
  }

  // The action a key does, or null. With Caps Lock on, Shift alone tells r
  // from R.
  function actionOf(e) {
    const k = keys(),
      caps = e.key.length === 1 && e.getModifierState("CapsLock"),
      key = !caps
        ? e.key
        : e.shiftKey
          ? e.key.toUpperCase()
          : e.key.toLowerCase();
    for (const a in k) if (k[a].indexOf(key) >= 0) return a;
    return null;
  }

  // A key as the hint line and the tooltips show it.
  const keyName = (k) =>
    k === "Escape" ? "Esc" : /^[A-Z]$/.test(k) ? `Shift+${k.toLowerCase()}` : k;

  // Names a toolbar button's first key in its tooltip (panzoom.css), and all
  // its keys for screen readers, apart from the button's name. The attribute
  // separates keys with spaces and spells out the plus sign.
  function nameKeys(button, list) {
    if (list.length) {
      button.dataset.key = ` (${keyName(list[0])})`;
      button.setAttribute(
        "aria-keyshortcuts",
        list.map((k) => (k === "+" ? "Plus" : keyName(k))).join(" "),
      );
    } else {
      delete button.dataset.key;
      button.removeAttribute("aria-keyshortcuts");
    }
  }

  const panKey = () =>
    /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
      ? "Cmd"
      : "Ctrl";

  // The hint line's parts: how to zoom, pan, and close, and without a
  // toolbar, which has a button for it, the key that lists the rest (see the
  // sheet, below). Opened from the keyboard, the line names the keys for
  // zooming and panning in place of the mouse; opened by a tap, the touch
  // gestures and no keys.
  function hintParts() {
    if (touchHint)
      return ["pinch to zoom", "drag to pan", "swipe up or down to close"];
    const named = (a) => keys()[a].map(keyName).join(" or ");
    const all = keys().help[0],
      shut = named("close");
    let parts = ["scroll to zoom", "drag to pan"];
    if (!byPointer) {
      const zin = keys()["zoom-in"][0],
        zout = keys()["zoom-out"][0];
      parts = [];
      // With one zoom key switched off, the other says which way it zooms.
      if (zin && zout) parts.push(`${zin} and ${zout} to zoom`);
      else if (zin) parts.push(`${zin} to zoom in`);
      else if (zout) parts.push(`${zout} to zoom out`);
      parts.push(`${panKey()}+arrows to pan`);
    }
    if (all && toolbar.hidden) parts.push(`${keyName(all)} for all controls`);
    if (shut) parts.push(`${shut} to close`);
    return parts;
  }

  // Fills `el` with the parts, each kept whole on one line, between dots
  // that stay with the part before them (see panzoom.css: in a panel beside
  // the image, one part per line).
  function fillHint(el, parts) {
    el.textContent = "";
    parts.forEach((p, i) => {
      if (i) {
        const sep = document.createElement("span");
        sep.className = "panzoom-hint-sep";
        sep.textContent = "\u00a0\u00b7 ";
        el.appendChild(sep);
      }
      const part = document.createElement("span");
      part.className = "panzoom-hint-part";
      part.textContent = p;
      el.appendChild(part);
    });
  }

  // The <figcaption> of `fig` itself (not of a nested subfigure), as HTML.
  function figcaption(fig) {
    const cap = fig?.querySelector(":scope > figcaption");
    return cap ? cap.innerHTML.trim() : "";
  }

  // The image's description, as rendered on the page (see the header).
  function descriptionOf(el) {
    const d =
      el.dataset.panzoomDesc && document.getElementById(el.dataset.panzoomDesc);
    return d ? d.innerHTML : "";
  }

  // The image's caption: its figure's caption and, for a subfigure, the
  // parent figure's caption as a second line ("(a) Sub A" over "Figure 1:
  // ..."), since the subfigure caption alone has no figure number.
  function captionOf(el) {
    const fig = el.closest("figure");
    let html = figcaption(fig);
    const parent = fig?.parentElement?.closest("figure");
    const outer = figcaption(parent);
    if (outer) html += `<div class="panzoom-caption-parent">${outer}</div>`;
    return html;
  }

  // The color behind `el` on the page: the first non-transparent background
  // among it and its ancestors (the page, a callout, a dark theme), else
  // white. The viewer shows the image on it, so a transparent plot (e.g.
  // knitr's `dev: [png, pdf]`) keeps its dark labels readable on the dark
  // overlay, and looks as it does on the page.
  function backdropOf(el) {
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      // Only an opaque color counts: a translucent tint shows what's behind.
      const bg = getComputedStyle(n).backgroundColor;
      const m = /^rgba\(.*,\s*([\d.]+)\)$/.exec(bg);
      if (/^rgb\(/.test(bg) || (m && +m[1] >= 1)) return bg;
    }
    return "#fff";
  }

  // A class list as written in an option: names separated by spaces.
  function classList(s) {
    return (s || "").split(/\s+/).filter(Boolean);
  }

  // Styles the viewer for `el` (or for no image): its `css-class` and
  // colors, replacing the previous image's. Inline variables beat the
  // document's, which are set on `.panzoom-overlay` and its classes.
  function restyle(el) {
    const d = el?.dataset || {};
    imageClasses.forEach((c) => {
      overlay.classList.remove(c);
    });
    // Classes the viewer already has from the document stay as they are.
    const page = classList(window.PANZOOM_OPTIONS?.cssClass).concat(
      "panzoom-overlay",
    );
    imageClasses = classList(d.panzoomCssClass).filter(
      (c) => page.indexOf(c) < 0,
    );
    imageClasses.forEach((c) => {
      overlay.classList.add(c);
    });
    for (const key in STYLES) {
      if (d[key]) overlay.style.setProperty(STYLES[key], d[key]);
      else overlay.style.removeProperty(STYLES[key]);
    }
  }

  function groupOf(el) {
    const d = el.dataset;
    return d.panzoomGroup || d.group || d.refParent || null;
  }

  // Whether `el` is the rendering Quarto hides in the current color mode
  // (a cell with `renderings: [light, dark]` writes both).
  function otherRendering(el) {
    const body = document.body.classList;
    return (
      (body.contains("quarto-light") && !!el.closest(".dark-content")) ||
      (body.contains("quarto-dark") && !!el.closest(".light-content"))
    );
  }

  // The images the viewer can step through from `el`, in page order.
  // An image outside its own group (one QuartoPanzoom.open was given,
  // unmarked) opens alone.
  function galleryOf(el) {
    const g = groupOf(el);
    if (!g) return [el];
    const all = marked(document).filter((x) => groupOf(x) === g);
    return all.includes(el) ? all : [el];
  }

  // Links that open an image: `#panzoom=` and the id of the image or of the
  // figure it is alone in, else its gallery and `&slide=` its place there,
  // else its number among the marked images of the page.
  const isSlides = () => !!document.querySelector(".reveal > .slides");
  const marked = (root) =>
    Array.prototype.filter.call(
      root.querySelectorAll(SELECTOR),
      (x) => opens(x) && !otherRendering(x),
    );

  // The image a link's parameters name, or null.
  function linked(params) {
    const name = params.get("panzoom"),
      slide = params.get("slide");
    if (!name) return null;
    if (slide) {
      return (
        marked(document).filter((x) => groupOf(x) === name)[slide - 1] || null
      );
    }
    const at = document.getElementById(name);
    if (at) {
      if (at.matches(SELECTOR)) return opens(at) ? at : null;
      const inside = marked(at);
      return inside.length === 1 ? inside[0] : null;
    }
    return /^\d+$/.test(name) ? marked(document)[name - 1] || null : null;
  }

  // The link to `el`, or null if none leads back to it (an image a script
  // opened, not marked) or the page has no address (a frame's `srcdoc`).
  // Slides keep the slide in the hash, so there the link is in the query.
  // `view` is what viewNamed() gives, to open the image zoomed or turned.
  function linkTo(el, view) {
    if (!/^(https?|file):$/.test(location.protocol)) return null;
    const tries = [];
    // Not the id of a section or a tab, where a second image may come later.
    const FIGURES = "figure, .quarto-float, .quarto-figure, .cell";
    for (let at = el; at; at = at.parentElement?.closest(FIGURES))
      if (at.id) tries.push({ panzoom: at.id });
    const g = groupOf(el);
    if (g) tries.push({ panzoom: g, slide: galleryOf(el).indexOf(el) + 1 });
    tries.push({ panzoom: marked(document).indexOf(el) + 1 });
    const found = tries.find((t) => linked(new URLSearchParams(t)) === el);
    if (!found) return null;
    Object.assign(found, view);
    const url = new URL(location.href);
    if (isSlides()) {
      for (const k in found) url.searchParams.set(k, found[k]);
    } else url.hash = new URLSearchParams(found);
    return url.href;
  }

  // The view as a link names it, empty at the opening view:
  // - `zoom`: times the size at which the whole image fits the space;
  // - `x`, `y`: the spot in the middle of the space, as fractions of the
  //   image's width and height before any turn. Outside 0 to 1 if a small
  //   image is held off to a side;
  // - `rotate` (degrees clockwise), then `flip` (left to right).
  const VIEW = ["zoom", "x", "y", "rotate", "flip"];
  function viewNamed() {
    const view = {};
    if (!pz) return view;
    if (!atOpening()) {
      const a = area(),
        d = dims(),
        s = pz.getScale(),
        now = pz.getPan(),
        p = contained(now.x, now.y, s),
        at = spin(
          ((a.x + a.w / 2 - d.w / 2) / s - p.x) * turned.mirror,
          (a.y + a.h / 2 - d.h / 2) / s - p.y,
          -turned.angle,
        );
      view.zoom = +(s / pz.getOptions().minScale).toFixed(5);
      view.x = +(0.5 + at.x / d.w).toFixed(5);
      view.y = +(0.5 + at.y / d.h).toFixed(5);
    }
    const angle = ((turned.angle % 360) + 360) % 360;
    if (angle) view.rotate = angle;
    if (turned.mirror < 0) view.flip = 1;
    return view;
  }
  // (x, y) turned clockwise around (0, 0).
  function spin(x, y, degrees) {
    const r = (degrees * Math.PI) / 180,
      c = Math.cos(r),
      s = Math.sin(r);
    return { x: x * c - y * s, y: x * s + y * c };
  }

  // The view in a link's parameters, or null. A value that makes no sense
  // counts as left out, and `x` and `y` only count with a zoom.
  function viewIn(params) {
    const number = (name, or) => {
      const text = params.get(name);
      return text?.trim() && Number.isFinite(+text) ? +text : or;
    };
    const zoom = number("zoom", 0),
      rotate = number("rotate", 0),
      view = {
        zoom: Math.max(zoom, 0),
        x: number("x", 0.5),
        y: number("y", 0.5),
        angle: rotate % 90 === 0 ? rotate % 360 : 0,
        mirror: params.get("flip") === "1" ? -1 : 1,
      };
    return view.zoom || view.angle || view.mirror < 0 ? view : null;
  }

  // Goes to the view a link asked for, as far as the zoom limits and the ends
  // of the image allow.
  function setView(view) {
    turned = { angle: view.angle, mirror: view.mirror };
    fit(true);
    if (view.zoom) {
      const o = pz.getOptions(),
        a = area(),
        d = dims(),
        s = Math.min(o.maxScale, Math.max(o.minScale, o.minScale * view.zoom)),
        at = spin((view.x - 0.5) * d.w, (view.y - 0.5) * d.h, view.angle),
        // The middle of the image on the screen.
        x = a.x + a.w / 2 - at.x * view.mirror * s,
        y = a.y + a.h / 2 - at.y * s,
        whole = s <= o.minScale + 1e-9;
      held = {
        x: whole || d.across * s > a.w ? null : x,
        y: whole || d.down * s > a.h ? null : y,
      };
      const p = contained((x - d.w / 2) / s, (y - d.h / 2) / s, s);
      pz.zoom(s, { animate: false, force: true });
      pz.pan(p.x, p.y, { animate: false, force: true });
      // A new Panzoom goes to its start once more a moment later (see fit()).
      pz.setOptions({ startX: p.x, startY: p.y });
    }
    askedAt = { s: pz.getScale(), ...pz.getPan() };
  }
  // Whether the view is still the one a link asked for.
  function atAsked() {
    if (!asked || !askedAt || !pz) return false;
    const p = pz.getPan();
    return (
      Math.abs(pz.getScale() - askedAt.s) < 1e-6 &&
      Math.abs(p.x - askedAt.x) < 0.5 &&
      Math.abs(p.y - askedAt.y) < 0.5
    );
  }

  // Not every page may change its address (a sandboxed frame).
  function setAddress(state, url) {
    try {
      history.replaceState(state, "", url || undefined);
    } catch {
      // The viewer works without it.
    }
  }

  // Copies the link to the image as it shows, zoom and turns included, and
  // says so for a moment. The address keeps the link to the image alone.
  async function copyLink() {
    const url = linkTo(gallery[index], viewNamed());
    if (!url) return;
    let copied = true;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      copied = copyOld(url);
    }
    if (!isOpen()) return;
    // No way to copy: show the link, to copy by hand.
    if (!copied) {
      window.prompt("Copy this link:", url);
      return;
    }
    const was = status.textContent,
      said = "Link copied";
    status.textContent = said;
    setTimeout(() => {
      if (status.textContent === said)
        status.textContent = was === said ? "" : was;
    }, 1500);
  }

  // Copying on a page without https, which has no `navigator.clipboard`.
  function copyOld(text) {
    const box = document.createElement("textarea"),
      focused = document.activeElement;
    box.value = text;
    box.style.cssText = "position:fixed;opacity:0";
    overlay.appendChild(box);
    box.select();
    const ok = document.execCommand("copy");
    box.remove();
    focused?.focus({ preventScroll: true });
    return ok;
  }

  // Opens the image the page's address links to, if any. The link comes off
  // the address first, so closing the viewer leaves the plain page.
  function openLinked() {
    const url = new URL(location.href),
      inHash = new URLSearchParams(url.hash.slice(1)),
      params = inHash.has("panzoom") ? inHash : url.searchParams;
    if (!params.has("panzoom")) return;
    // Read before the link comes off the address, which empties `params`.
    const el = linked(params),
      view = viewIn(params);
    if (params === inHash) url.hash = "";
    else {
      for (const k of ["panzoom", "slide", ...VIEW]) url.searchParams.delete(k);
    }
    setAddress(null, url.href);
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "instant" });
    if (matchMedia("(hover: none)").matches) lastPointer = "touch";
    open(el, null, true, view);
    returnFocus = el.closest("a.panzoom-link") || el;
  }

  // Which way to open the image (see the header): "contain", "height" or
  // "width". `s` is the whole-image scale, (vw, vh) the space for it.
  function fitMode(w, h, vw, vh, s) {
    if (opts.fit !== "auto") return opts.fit;
    if (w >= STRIP * h && h * s < THIN * vh) return "height";
    if (h >= STRIP * w && w * s < THIN * vw) return "width";
    return "contain";
  }

  // (Re)starts Panzoom at the opening view (see fitMode), with zoom-out
  // limited to the whole image. Scale = screen px per image px, so max-zoom
  // applies as is.
  //
  // The image box stays at the overlay's top-left corner and is placed by
  // Panzoom's own pan: zoomToPoint assumes that box position, and zooms away
  // from the cursor if the box is moved with left/top. Panzoom scales around
  // the image center and its translate is in unscaled px, so putting the
  // center at screen point (cx, cy) takes a pan of ((cx - w/2) / s,
  // (cy - h/2) / s).
  // `keep` keeps the Panzoom there is: a new one goes to its opening view
  // once more a moment later, which would undo what turn() does next.
  function fit(keep) {
    fittedTo = bandSize();
    stopBounce();
    held = { x: null, y: null };
    const a = area(),
      vw = a.w,
      vh = a.h;
    const d = dims(),
      w = d.across,
      h = d.down;
    if (!w || !h) return;
    // Screen points below are in the overlay; the space starts at (a.x, a.y).
    // No opening view enlarges an image past its real size (1 image px per
    // CSS px), as with Quarto's lightbox: a small image opens at its own size
    // and can still be zoomed in up to max-zoom.
    // In a gallery the sides leave room for the previous and next buttons,
    // so an image shown whole, or panned to an end, stays clear of them.
    margin = 0.025 * Math.min(vw, vh);
    marginX =
      gallery.length > 1 ? Math.max(margin, prevBtn.offsetWidth + 16) : margin;
    const whole = Math.min(
      (vw - 2 * Math.max(marginX, 0.025 * vw)) / w,
      (0.95 * vh) / h,
      1,
    );
    const mode = fitMode(w, h, vw, vh, whole);
    let s = whole,
      cx = a.x + vw / 2,
      cy = a.y + vh / 2;
    // A strip starts at its left end (or top), or, if it was clicked on the
    // page, with the clicked spot in the middle of the screen (as far as
    // its ends allow).
    const at =
      clicked && clicked.el === gallery[index] && isUpright() ? clicked : null;
    if (mode === "height") {
      s = Math.min((vh - 2 * margin) / h, 1);
      if (w * s > vw)
        cx =
          a.x + (at ? vw / 2 + (0.5 - at.fx) * w * s : marginX + (w * s) / 2);
    } else if (mode === "width") {
      s = Math.min((vw - 2 * marginX) / w, 1);
      if (h * s > vh)
        cy = a.y + (at ? vh / 2 + (0.5 - at.fy) * h * s : margin + (h * s) / 2);
    }
    img.dataset.fit = mode;
    // Clear `pz` first: Panzoom fires change events while it starts up, and
    // contain() must not act on the old, destroyed instance.
    if (pz && !keep) {
      pz.destroy();
      pz = null;
    }
    // The opening view is also where reset (0, see doubleZoom()) returns.
    const start = contained((cx - d.w / 2) / s, (cy - d.h / 2) / s, s);
    const o = {
      canvas: true, // drag anywhere on the overlay, not just the image
      cursor: "grab",
      setTransform: paint,
      startScale: s,
      startX: start.x,
      startY: start.y,
      minScale: Math.min(whole, s),
      maxScale: Math.max(opts.maxZoom, s),
    };
    if (pz) {
      pz.setOptions(o);
      pz.zoom(s, { animate: false, force: true });
    } else pz = Panzoom(img, o);
    // Panzoom applies startX/startY on a timer after it starts; apply them
    // now, so the image doesn't show at (0, 0) for a frame and an
    // immediate zoom or pan starts from the opening view.
    pz.pan((cx - d.w / 2) / s, (cy - d.h / 2) / s, {
      animate: false,
      force: true,
    });
    const p = pz.getPan();
    opening = { s: pz.getScale(), x: p.x, y: p.y };
    updateToolbar();
  }

  // The caption band can change size after the image opens (math typeset
  // late, a font loading). An untouched view then fits the new space; a
  // zoomed or panned one stays, and a reset fits it.
  const bandSize = () => `${footer.offsetWidth} ${footer.offsetHeight}`;
  function refit() {
    if (!pz || !isOpen()) return;
    if (bandSize() === fittedTo) return;
    const linked = atAsked(),
      untouched = atOpening();
    showFooter();
    if (linked) setView(asked);
    else if (untouched) fit(true);
  }

  // Whether the view is still the opening one: not zoomed or panned. The
  // opening view is taken as it sits in the space now.
  function atOpening() {
    if (!pz || !opening) return false;
    const p = pz.getPan(),
      c = contained(opening.x, opening.y, opening.s, { x: null, y: null });
    return (
      Math.abs(pz.getScale() - opening.s) < 1e-6 &&
      (Math.abs(p.x - opening.x) < 0.5 || Math.abs(p.x - c.x) < 0.5) &&
      (Math.abs(p.y - opening.y) < 0.5 || Math.abs(p.y - c.y) < 0.5)
    );
  }

  // Shows or hides the caption band's parts (see hideCaption), and the band
  // itself when all of them are hidden. The caption button shows only for
  // an image with a caption or description, and the hint line's only for an
  // image with a hint.
  function showFooter() {
    const captioned = !!caption.innerHTML || !!desc.innerHTML.trim();
    caption.hidden = hideCaption || !caption.innerHTML;
    desc.hidden = hideCaption || !desc.innerHTML.trim();
    hint.hidden = opts.hint === "none" || (opts.hint === "hide") !== flipHint;
    fillHint(hint.querySelector(".panzoom-hint-keys"), hintParts());
    hint.querySelector(".panzoom-hint-gallery .panzoom-hint-part").textContent =
      touchHint
        ? "swipe sideways for other images"
        : "\u2190 \u2192 for other images";
    captionBtn.hidden = !captioned;
    hintLineBtn.hidden = opts.hint === "none";
    showGroups();
    nameToggle(captionBtn, "caption", !hideCaption);
    nameToggle(hintLineBtn, "hint", !hint.hidden);
    footer.hidden = caption.hidden && desc.hidden && hint.hidden;
    // The band's size, for the buttons it would cover (see panzoom.css).
    overlay.style.setProperty(
      "--panzoom-band-height",
      `${footer.offsetHeight}px`,
    );
    overlay.style.setProperty(
      "--panzoom-band-width",
      `${footer.offsetWidth}px`,
    );
    markScrollable();
    fillSheet();
  }

  // Names a button after what it does now, "Hide caption" or "Show caption",
  // in its tooltip and for screen readers (so no `aria-pressed`, which would
  // say it twice). `panzoom-on` marks it while its part shows.
  function nameToggle(button, what, on) {
    button.setAttribute("aria-label", `${on ? "Hide" : "Show"} ${what}`);
    button.classList.toggle("panzoom-on", on);
  }

  // Puts the caption band where the image's desc-position says (a class on
  // the viewer: panzoom-desc-top and so on), below instead of beside the
  // image on a narrow screen.
  function place() {
    let p = opts.descPosition;
    if ((p === "left" || p === "right") && window.innerWidth < NARROW)
      p = "bottom";
    overlay.classList.remove(`panzoom-desc-${side}`);
    side = p;
    overlay.classList.add(`panzoom-desc-${side}`);
    // A class for the toolbar's place (panzoom-toolbar-at-top-left and so
    // on), and panzoom-toolbar-top for any place at the top.
    toolbar.hidden = opts.toolbar === "none";
    for (const t of TOOLBARS)
      overlay.classList.remove(`panzoom-toolbar-at-${t}`);
    if (!toolbar.hidden)
      overlay.classList.add(`panzoom-toolbar-at-${opts.toolbar}`);
    overlay.classList.toggle(
      "panzoom-toolbar-top",
      opts.toolbar.startsWith("top"),
    );
  }

  // The caption key and button, and the sheet's rows: hide or show the
  // caption or the hint line. The image gets the room the band gave up (or
  // gives it back): an untouched view fits afresh, and a zoomed or panned
  // one keeps its place, held within the new space.
  function toggleFooter(which) {
    if (which === "caption") hideCaption = !hideCaption;
    else if (opts.hint === "none") return;
    else flipHint = !flipHint;
    keepView(showFooter);
  }

  // Runs `change`, which can change the space for the image (see area()). If
  // it doesn't, the image stays as it is. If only the height changes, a zoomed
  // image stays where it is sideways, and the other way round.
  function keepView(change) {
    const untouched = atOpening(),
      was = area(),
      at = held;
    change();
    const now = area(),
      sameX = now.x === was.x && now.w === was.w,
      sameY = now.y === was.y && now.h === was.h;
    if (sameX && sameY) return;
    if (untouched) fit(true);
    else if (pz) {
      const s = pz.getScale(),
        p = pz.getPan();
      fit(true);
      const o = pz.getOptions();
      // Shown whole, it is in the middle.
      if (s > o.minScale)
        held = { x: sameX ? at.x : null, y: sameY ? at.y : null };
      pz.zoom(Math.min(o.maxScale, Math.max(o.minScale, s)), {
        animate: false,
        force: true,
      });
      pz.pan(p.x, p.y, { animate: false, force: true });
      contain();
    }
  }

  // The sheet: a list of every control, with its keys, and of the gestures.
  // The hint button and the help key open it, over the image, by the toolbar (on a
  // phone, from the bottom of the screen, with the image in the space above).
  // It is at most half as tall as the viewer (panzoom.css), and its rows and
  // gestures scroll under its title. Each row does what it says and leaves the
  // sheet open; the viewer's keys keep working. Esc, its close button, the help
  // key, or a press outside it closes it, not the viewer.
  //
  // A row: its icon, its name, the action whose keys it shows, what it
  // does, and, if it has them, whether it applies to the image (`shows`),
  // can do anything now (`works`), is on (`on`), and its text at the end
  // (`state`). Copying the link and full screen have no key to look up, so
  // they are rows only while the toolbar doesn't show their button.
  const inToolbar = (button) =>
    !toolbar.hidden && !button.classList.contains("panzoom-left-out");
  const ROWS = [
    {
      icon: "zoom-in",
      name: () => "Zoom in",
      keys: "zoom-in",
      run: () => zoomMiddle(1.25),
      works: () => !!pz && pz.getScale() < pz.getOptions().maxScale - 1e-9,
    },
    {
      icon: "zoom-out",
      name: () => "Zoom out",
      keys: "zoom-out",
      run: () => zoomMiddle(0.8),
      works: () => !!pz && pz.getScale() > pz.getOptions().minScale + 1e-9,
    },
    {
      icon: "reset",
      name: () => "Reset view",
      keys: "reset",
      run: resetAll,
      works: () => !atOpening() || !isUpright(),
    },
    {
      icon: "rotate-right",
      name: () => "Rotate right",
      keys: "rotate-right",
      run: () => turn(1),
      works: () => !!pz,
      state: () => (angleNow() > 0 ? `${angleNow()}°` : ""),
    },
    {
      icon: "rotate-left",
      name: () => "Rotate left",
      keys: "rotate-left",
      run: () => turn(-1),
      works: () => !!pz,
      state: () => (angleNow() < 0 ? `${angleNow()}°` : ""),
    },
    {
      icon: "flip",
      name: () => "Flip",
      keys: "flip",
      run: () => turn(0),
      works: () => !!pz,
      on: () => turned.mirror < 0,
    },
    {
      icon: "caption",
      name: () => "Captions",
      keys: "caption",
      run: () => toggleFooter("caption"),
      shows: () => !captionBtn.hidden,
      on: () => !hideCaption,
    },
    {
      icon: "hint",
      name: () => "Hint line",
      keys: "hint",
      run: () => toggleFooter("hint"),
      shows: () => opts.hint !== "none",
      on: () => !hint.hidden,
    },
    {
      icon: "gallery",
      name: () => "Gallery",
      keys: "gallery",
      run: openGrid,
      shows: () => gallery.length > 1,
    },
    {
      icon: "share",
      name: () => "Copy link",
      run: copyLink,
      shows: () => !shareBtn.hidden && !inToolbar(shareBtn),
    },
    {
      icon: "full",
      name: () => fullBtn.getAttribute("aria-label"),
      run: toggleFull,
      shows: () => !fullBtn.hidden && !inToolbar(fullBtn),
    },
  ];

  function buildSheet() {
    const list = sheet.querySelector(".panzoom-sheet-rows");
    ROWS.forEach((row) => {
      const b = document.createElement("button");
      b.innerHTML =
        icon(row.icon) +
        '<span class="panzoom-sheet-name"></span>' +
        '<span class="panzoom-sheet-state"></span><kbd></kbd>';
      const bound = row.keys ? keys()[row.keys] : [];
      b.querySelector("kbd").textContent = bound.map(keyName).join(" or ");
      b.querySelector("kbd").hidden = !bound.length;
      nameKeys(b, bound);
      b.addEventListener("click", () => {
        if (b.getAttribute("aria-disabled") !== "true") row.run();
        fillSheet();
      });
      row.button = b;
      list.appendChild(b);
    });
    sheet
      .querySelector(".panzoom-sheet-close")
      .addEventListener("click", () => closeSheet());
    // The gestures, after the last row, are no Tab stop: the last row brings
    // them into view when the keyboard reaches it.
    list.addEventListener("focusin", (e) => {
      const last = ROWS.findLast((r) => !r.button.hidden).button;
      if (e.target === last && last.matches(":focus-visible"))
        sheetList.scrollTop = sheetList.scrollHeight;
    });
    // A press outside the sheet, or the panel of all images, closes it and does
    // nothing else. The rest of the viewer is inert meanwhile, so the press
    // lands on the overlay.
    overlay.addEventListener(
      "pointerdown",
      (e) => {
        const on = dialog();
        if (!on || on.contains(e.target)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (on === sheet) closeSheet();
        else closeGrid();
      },
      true,
    );
  }

  // The state of each row, and the gestures. `aria-disabled`, not
  // `disabled`, which would lose the focus of a row pressed until it stops.
  function fillSheet() {
    if (sheet.hidden) return;
    ROWS.forEach((row) => {
      const b = row.button;
      b.hidden = !!row.shows && !row.shows();
      b.querySelector(".panzoom-sheet-name").textContent = row.name();
      b.setAttribute("aria-disabled", String(!!row.works && !row.works()));
      if (row.state)
        b.querySelector(".panzoom-sheet-state").textContent = row.state();
      if (!row.on) return;
      const on = row.on();
      b.setAttribute("aria-pressed", String(on));
      b.querySelector(".panzoom-sheet-state").textContent = on ? "on" : "off";
    });
    sheet.classList.toggle("panzoom-sheet-touch", sheetTouch);
    const many = gallery.length > 1;
    const gestures = sheetTouch
      ? [
          "Pinch to zoom",
          "Drag to pan",
          "Double-tap to zoom in, or back out",
          many && "Swipe sideways for other images",
          "Swipe up or down to close",
        ]
      : [
          "Scroll or pinch to zoom at the pointer",
          "Shift+drag a box to zoom to it",
          `Drag, or ${panKey()}+arrows, to pan`,
          "Double-click to zoom in, or back out",
          many && "\u2190 \u2192 for other images",
          `${["Click the background", ...keys().close.map(keyName)].join(" or ")} to close`,
        ];
    const ul = sheet.querySelector(".panzoom-sheet-gestures");
    ul.textContent = "";
    gestures.filter(Boolean).forEach((g) => {
      ul.appendChild(document.createElement("li")).textContent = g;
    });
    placeSheet();
  }

  // By the toolbar, or, where the window is too short for that, over the
  // toolbar and the caption band (panzoom-sheet-over) if it is taller there. A
  // phone has its own place for it (panzoom.css).
  function placeSheet() {
    if (sheet.hidden) return;
    sheet.classList.remove("panzoom-sheet-over");
    const beside = sheet.offsetHeight;
    sheet.classList.add("panzoom-sheet-over");
    if (sheet.offsetHeight <= beside + 1)
      sheet.classList.remove("panzoom-sheet-over");
  }

  // The height the sheet takes from the image: on a phone, where it lies along
  // the bottom of the screen (as in panzoom.css), unless that leaves the image
  // next to nothing.
  function sheetSpace() {
    if (sheet.hidden || !matchMedia("(max-width: 600px)").matches) return 0;
    const top = side === "top" ? footer.offsetHeight : 0,
      left = overlay.clientHeight - top - sheet.offsetHeight;
    return left < 60 ? 0 : sheet.offsetHeight;
  }

  // The panel open over the viewer: the sheet, the one of all images, or null.
  const dialog = () => [sheet, grid].find((d) => !d.hidden) || null;
  // Makes the rest of the viewer inert while `on` is open (null: nothing is).
  // The messages stay live, for screen readers.
  function only(on) {
    for (const el of overlay.children)
      el.inert = !!on && el !== on && el !== status && el !== spoken;
  }

  // `touch`: opened by a tap, so it lists the touch gestures.
  function openSheet(touch) {
    sheetTouch = touch;
    sheetFrom = document.activeElement;
    keepView(() => {
      sheet.hidden = false;
      fillSheet();
    });
    only(sheet);
    hintBtn.setAttribute("aria-expanded", "true");
    sheetList.scrollTop = 0;
    sheet.focus({ preventScroll: true });
  }
  // `quiet`: the viewer closes too, so the image stays as it is.
  function closeSheet(quiet) {
    if (sheet.hidden) return;
    const hide = () => {
      sheet.hidden = true;
    };
    if (quiet) hide();
    else keepView(hide);
    only(null);
    hintBtn.setAttribute("aria-expanded", "false");
    const back = overlay.contains(sheetFrom) ? sheetFrom : overlay;
    back.focus({ preventScroll: true });
    sheetFrom = null;
  }

  // The panel of all the gallery's images, which the counter and the gallery
  // key open: a button for each, with its picture, number, and caption. One of
  // them at a time is a Tab stop, and the arrow keys move between them.
  const thumbs = () => [...gridList.querySelectorAll("button")];
  function openGrid() {
    if (gallery.length < 2) return;
    closeSheet();
    gridFrom = document.activeElement;
    const list = gridList.firstElementChild;
    list.textContent = "";
    gallery.forEach((el, i) => {
      list.appendChild(document.createElement("li")).appendChild(thumb(el, i));
    });
    grid.style.setProperty("--pz-count", gallery.length);
    grid.hidden = false;
    only(grid);
    focusThumb(index, true);
  }
  // `quiet`: the viewer closes or opens another image.
  function closeGrid(quiet) {
    if (grid.hidden) return;
    grid.hidden = true;
    gridList.firstElementChild.textContent = "";
    only(null);
    const back = overlay.contains(gridFrom) ? gridFrom : overlay;
    if (!quiet) back.focus({ preventScroll: true });
    gridFrom = null;
  }

  // Its name is its text: "Image", for screen readers only, the number, and the
  // caption, or for screen readers the alt text if no caption shows.
  function thumb(el, i) {
    const b = document.createElement("button");
    b.innerHTML =
      '<img class="panzoom-thumb" alt="" loading="lazy" draggable="false">' +
      '<span class="panzoom-thumb-text"><span class="panzoom-unseen">Image </span>' +
      '<span class="panzoom-thumb-number"></span> ' +
      '<span class="panzoom-thumb-caption"></span></span>';
    const pic = b.querySelector("img"),
      text = b.querySelector(".panzoom-thumb-caption"),
      html = options(el).caption ? figcaption(el.closest("figure")) : "";
    pic.style.backgroundColor = backdropOf(el);
    pic.src = el.currentSrc || el.src;
    b.querySelector(".panzoom-thumb-number").textContent = i + 1;
    if (html) {
      // No links in a button, and no id twice on the page (math drawn as an
      // SVG needs its own).
      text.innerHTML = html;
      for (const a of text.querySelectorAll("a"))
        a.replaceWith(...a.childNodes);
      for (const x of text.querySelectorAll("[id]:not(svg, svg *)"))
        x.removeAttribute("id");
    } else {
      text.className = "panzoom-unseen";
      text.textContent = el.alt;
    }
    if (i === index) b.setAttribute("aria-current", "true");
    b.addEventListener("click", () => {
      // First, so the counter has the new number when it gets the focus.
      if (i !== index) goTo(i);
      closeGrid();
    });
    return b;
  }

  // Moves the focus to image `i` of the panel and scrolls it into view, or to
  // the middle (`middle`).
  function focusThumb(i, middle) {
    const all = thumbs(),
      b = all[i];
    for (const x of all) x.tabIndex = x === b ? 0 : -1;
    b.focus({ preventScroll: true });
    const at = b.getBoundingClientRect(),
      box = gridList.getBoundingClientRect(),
      over = at.top - box.top - 8,
      under = at.bottom - box.bottom + 8;
    if (middle) gridList.scrollTop += (over + under) / 2;
    else if (over < 0) gridList.scrollTop += over;
    else if (under > 0) gridList.scrollTop += under;
  }

  // The keys while that panel is open. The image is behind it, so the others
  // do nothing.
  function gridKey(e, action) {
    const active = document.activeElement;
    if (e.key === "Escape" || action === "close" || action === "gallery")
      return closeGrid();
    if (e.key === "Enter" || e.key === " ") {
      if (grid.contains(active)) active.click();
      return;
    }
    const all = thumbs(),
      n = all.length,
      i = Math.max(
        0,
        all.findIndex((b) => b.tabIndex === 0),
      ),
      top = all[0].getBoundingClientRect().top,
      below = all.findIndex((b) => b.getBoundingClientRect().top > top + 1),
      row = below < 0 ? n : below;
    const to = {
      ArrowLeft: i - 1,
      ArrowRight: i + 1,
      ArrowUp: i - row,
      // From the row above a shorter last one, its last image.
      ArrowDown:
        Math.floor(i / row) < Math.floor((n - 1) / row)
          ? Math.min(i + row, n - 1)
          : i,
      Home: 0,
      End: n - 1,
    }[e.key];
    if (e.ctrlKey || e.metaKey || to === undefined) return;
    focusThumb(to < 0 || to >= n ? i : to);
  }

  // The space the image is shown in: the overlay less the caption band, and
  // on a phone less the list of all controls while it is open (it covers a
  // band at the bottom), starting at (x, y) in the overlay. The toolbar takes
  // none of it: it floats over the image where they meet, and fades out (see
  // wake()).
  function area() {
    const w = overlay.clientWidth,
      h = overlay.clientHeight;
    if (side === "left" || side === "right") {
      const bw = footer.offsetWidth;
      return { x: side === "left" ? bw : 0, y: 0, w: w - bw, h: h };
    }
    const bh = footer.offsetHeight,
      sh = sheetSpace();
    return side === "top"
      ? { x: 0, y: bh, w: w, h: h - bh - sh }
      : { x: 0, y: 0, w: w, h: h - Math.max(bh, sh) };
  }

  // `aria-disabled`, not `disabled`: a focused button keeps the focus, so
  // pressing it once more does nothing, not something else. Tab passes over
  // it (see focusables()).
  const greyOut = (b, off) => b.setAttribute("aria-disabled", String(off));
  // Greys out the toolbar buttons that would do nothing: zoom out at the
  // whole image, zoom in at max-zoom, reset at the opening view, unturned.
  function updateToolbar() {
    if (!pz || !toolbar || toolbar.hidden) return;
    const o = pz.getOptions(),
      s = pz.getScale();
    greyOut(zoomOutBtn, s <= o.minScale + 1e-9);
    greyOut(zoomInBtn, s >= o.maxScale - 1e-9);
    greyOut(resetBtn, atOpening() && isUpright());
    flipBtn.setAttribute("aria-pressed", String(turned.mirror < 0));
  }

  // Which ways the image is larger than that space less its margins (zoomed
  // in, or a wide or tall figure opened at screen height or width): the
  // size where containAxis() lets it pan. Drags on such an image pan
  // rather than swipe.
  function overflow() {
    const a = area(),
      d = dims(),
      s = pz ? pz.getScale() : 0;
    const x = d.across * s > a.w - 2 * marginX + 1;
    const y = d.down * s > a.h - 2 * margin + 1;
    return { x: x, y: y, any: x || y };
  }

  // Keeps the image on screen, one axis at a time: where it fits within the
  // margins it stays where zooming put it (`hold`, its center on screen),
  // or centered, and wholly inside the margins; drags and arrow keys don't
  // move it. Where it doesn't, its ends stop at the margins, so panning
  // ends at the image's ends. At the size where it just fits, both ways
  // give the one centered place, so a zoom across that size doesn't make
  // the image jump. `t` is Panzoom's pan along the axis (unscaled px, see
  // fit()), `n` the image's own size, `m` its size as it lies on the
  // screen (see dims()) and `avail` the space, both along the axis,
  // and `off` where the space starts on screen (the caption band above or
  // to the left); `mg` the margin along the axis (see fit()).
  function containAxis(t, s, n, m, avail, hold, off, mg) {
    const size = m * s;
    if (size <= avail - 2 * mg) {
      let h = hold === null ? avail / 2 : hold - off;
      h = Math.min(avail - mg - size / 2, Math.max(mg + size / 2, h));
      return (off + h - n / 2) / s;
    }
    let c = n / 2 + s * t - off; // image center in the space
    c = Math.min(mg + size / 2, Math.max(avail - mg - size / 2, c));
    return (off + c - n / 2) / s;
  }

  // The contained pan for (x, y) at scale s, with the image's center held at
  // `at` along an axis where it fits (null: centered).
  function contained(x, y, s, at = held) {
    const a = area(),
      d = dims();
    return {
      x: containAxis(x, s, d.w, d.across, a.w, at.x, a.x, marginX),
      y: containAxis(y, s, d.h, d.down, a.h, at.y, a.y, margin),
    };
  }

  // How far a drag `over` px past an image's end shows: it follows with
  // growing resistance, never more than STRETCH px.
  function stretch(over) {
    return (
      (over < 0 ? -1 : 1) *
      STRETCH *
      (1 - Math.exp(-Math.abs(over) / (2 * STRETCH)))
    );
  }

  // Where pan (x, y) at scale s shows: moved back inside, or, during a
  // drag, past an end with resistance (stretch()). An image that fits the
  // screen follows a swipe along its axis instead (see release()), and
  // stays put for a mouse drag on the background. Not during a bounce:
  // that animation goes past the end on purpose.
  function shown(x, y, s) {
    if (!pz || bouncing) return { x: x, y: y };
    const c = contained(x, y, s);
    if (!press) return c;
    if (!press.pans && !press.multi) {
      return {
        x: press.axis === "x" ? x : c.x,
        y: press.axis === "y" ? y : c.y,
      };
    }
    return {
      x: c.x + stretch((x - c.x) * s) / s,
      y: c.y + stretch((y - c.y) * s) / s,
    };
  }

  // Panzoom draws every change (drag, pinch, zoom, pan, reset) through this,
  // in an animation frame, so the image is only ever drawn where it shows.
  function paint(el, v) {
    const p = shown(v.x, v.y, v.scale);
    el.style.transform =
      `scale(${v.scale}) translate(${p.x}px, ${p.y}px)` +
      (isUpright()
        ? ""
        : ` scaleX(${turned.mirror}) rotate(${turned.angle}deg)`);
    drawn = {
      x: p.x * v.scale,
      y: p.y * v.scale,
      s: v.scale,
      angle: turned.angle,
      mirror: turned.mirror,
    };
    if (glideFrom) startGlide(el);
    else if (gliding) gliding.effect.setKeyframes(glideFrames());
    updateToolbar();
    fillSheet();
  }

  // Runs after every Panzoom change and moves Panzoom's own pan inside too,
  // so later pans and zooms start from where the image is. Not during a
  // drag: Panzoom works out each drag step from the pan where the drag
  // began, so it keeps the pan past the end, and paint() draws it with
  // resistance; it springs back when released (settle()).
  function contain() {
    if (!pz || bouncing || press) return;
    const s = pz.getScale(),
      p = pz.getPan(),
      c = contained(p.x, p.y, s);
    if (Math.abs(c.x - p.x) > 1e-6 || Math.abs(c.y - p.y) > 1e-6) {
      pz.pan(c.x, c.y, { animate: false, force: true, silent: true });
    }
  }

  // Whether a bounce or spring-back is running. The overlay carries the
  // `panzoom-moving` class meanwhile, and during a glide (startGlide()), for CSS or scripts (the browser tests
  // wait for it to go).
  function setBouncing(on) {
    bouncing = on;
    if (overlay) overlay.classList.toggle("panzoom-moving", on);
  }

  // Runs `change` (a zoom step, reset or turn) so the image glides to its
  // new view. Panzoom is at the new view at once, so steps in quick
  // succession add up; only the drawing lags, and a new step glides on from
  // where it is. The scale and the place on screen move at the same rate,
  // which keeps the fixed point of the zoom still. Panzoom's own animation
  // doesn't (see resetView()).
  function glide(change, ms = ZOOM_MS) {
    const from = pz && !reducedMotion() ? glideFrom || viewNow() : null;
    change();
    glideFrom = from;
    glideMs = ms;
  }
  // The view on screen now: the last one drawn, or part of the way there.
  function viewNow() {
    const t = gliding?.effect.getComputedTiming().progress;
    if (!drawn || t === null || t === undefined) return drawn;
    const v = {};
    Object.keys(drawn).forEach((k) => {
      v[k] = glideStart[k] + (drawn[k] - glideStart[k]) * t;
    });
    return v;
  }
  // The two ends of a glide, written alike so that the browser changes each
  // number by itself: a turn turns the short way, and a flip folds over.
  const glideFrames = () => ({
    transform: [glideStart, drawn].map(
      (v) =>
        `translate(${v.x}px, ${v.y}px) scale(${v.s}) ` +
        `scaleX(${v.mirror}) rotate(${v.angle}deg)`,
    ),
  });
  // From paint(), with the new view drawn.
  function startGlide(el) {
    glideStart = glideFrom;
    glideFrom = null;
    const a = el.animate(glideFrames(), {
      duration: glideMs,
      easing: glideMs > ZOOM_MS ? "ease-in-out" : "ease-out",
    });
    gliding = a;
    overlay.classList.add("panzoom-moving");
    a.onfinish = () => {
      if (gliding === a) stopGlide();
    };
  }
  function stopGlide() {
    glideFrom = null;
    if (!gliding) return;
    gliding.cancel();
    gliding = null;
    overlay.classList.toggle("panzoom-moving", bouncing);
  }

  // Animated pan to (x, y), then `then`. Only a pan at a fixed scale is
  // animated, so the image slides straight (see resetView()).
  function slideTo(x, y, ms, easing, then) {
    if (reducedMotion()) {
      pz.pan(x, y, { animate: false, force: true });
      if (then) then();
      return;
    }
    setBouncing(true);
    pz.pan(x, y, { animate: true, duration: ms, easing: easing, force: true });
    bounceTimer = setTimeout(() => {
      bounceTimer = null;
      if (then) then();
      else setBouncing(false);
    }, ms);
  }

  // Ends a glide, bounce or spring-back early (a new pan, zoom, drag or image),
  // leaving the image where it belongs.
  function stopBounce() {
    stopGlide();
    if (bounceTimer) clearTimeout(bounceTimer);
    bounceTimer = null;
    if (!bouncing) return;
    setBouncing(false);
    contain();
  }

  // After a drag: slide back inside if it was pulled past an end.
  function settle() {
    if (!pz) return;
    const s = pz.getScale(),
      p = pz.getPan(),
      c = contained(p.x, p.y, s);
    if (Math.abs(c.x - p.x) * s < 0.5 && Math.abs(c.y - p.y) * s < 0.5) return;
    slideTo(c.x, c.y, BACK, "ease-out");
  }

  // Zoom by `factor`, keeping the image point under (px, py) fixed on screen.
  // Clamp to the zoom limits here: Panzoom computes the fixed point for the
  // scale it is asked for, so asking past a limit makes the image drift.
  //
  // The fixed point (Panzoom's `focal`: the point relative to the image's
  // unscaled center, times the new scale) is computed here rather than with
  // pz.zoomToPoint, which measures the image on the page. Panzoom only
  // draws a change on the next animation frame, so when several zoom steps
  // come within one frame (fast keys, a trackpad pinch, a fast wheel), the
  // page still shows the old size and zoomToPoint anchors to the wrong
  // point. The image's unscaled box sits at the overlay's top-left (see
  // fit()), so its center is at (w/2, h/2) in overlay coordinates.
  //
  // Along an axis where the image ends up smaller than the screen, its
  // center is held where this zoom puts it (see containAxis()), so the
  // point under the cursor stays there instead of the image re-centering
  // and drifting away from it. Zoomed out to the whole image, it centers:
  // each zoom out moves it toward the center by the share of the zoom out
  // left that the step uses up, so it arrives there as the zoom reaches the
  // whole image, without a jump on the last step.
  function zoomAt(factor, px, py) {
    if (!pz) return;
    stopBounce();
    const o = pz.getOptions();
    const s0 = pz.getScale(),
      p = pz.getPan(),
      a = area();
    const s = Math.min(o.maxScale, Math.max(o.minScale, s0 * factor));
    const box = overlay.getBoundingClientRect();
    const d = dims(),
      w = d.w,
      h = d.h;
    const fx = px - box.left,
      fy = py - box.top,
      f = s / s0;
    const whole = s <= o.minScale + 1e-9;
    const k =
      s < s0 && !whole
        ? Math.log(s / o.minScale) / Math.log(s0 / o.minScale)
        : 1;
    const toward = (at, mid) => mid + (at - mid) * k;
    held = {
      x:
        whole || d.across * s > a.w
          ? null
          : toward(fx - (fx - (w / 2 + s0 * p.x)) * f, a.x + a.w / 2),
      y:
        whole || d.down * s > a.h
          ? null
          : toward(fy - (fy - (h / 2 + s0 * p.y)) * f, a.y + a.h / 2),
    };
    pz.zoom(s, {
      animate: false,
      focal: { x: (fx - w / 2) * s, y: (fy - h / 2) * s },
    });
  }

  // The box being drawn with Shift+drag, or null: its pointer, and where on
  // the screen it started. `boxed` is its outline.
  let box = null,
    boxed = null;
  // Its sides in the overlay, with the other corner at the pointer.
  function sides(e) {
    const o = overlay.getBoundingClientRect();
    return {
      l: Math.min(e.clientX, box.x) - o.left,
      r: Math.max(e.clientX, box.x) - o.left,
      t: Math.min(e.clientY, box.y) - o.top,
      b: Math.max(e.clientY, box.y) - o.top,
    };
  }
  function endBox() {
    box = null;
    boxed.hidden = true;
  }
  // A crosshair while Shift is held or a box is drawn.
  function crosshair(e) {
    overlay.classList.toggle("panzoom-crosshair", !!box || e.shiftKey);
  }
  // Zooms so that a box (its sides, in the overlay) fills the space for the
  // image, up to max-zoom. Only its part over the image that shows counts, and
  // less than a few px of that (a click, a box beside the image) does nothing.
  function zoomToBox({ l, r, t, b }) {
    if (!pz) return;
    stopBounce();
    const a = area(),
      d = dims(),
      s = pz.getScale(),
      p = pz.getPan(),
      // The middle of the image.
      ix = d.w / 2 + s * p.x,
      iy = d.h / 2 + s * p.y;
    l = Math.max(l, a.x, ix - (d.across * s) / 2);
    r = Math.min(r, a.x + a.w, ix + (d.across * s) / 2);
    t = Math.max(t, a.y, iy - (d.down * s) / 2);
    b = Math.min(b, a.y + a.h, iy + (d.down * s) / 2);
    if (r - l < 4 || b - t < 4) return;
    // No smaller than now, as the box lies within the space.
    const z = Math.min(
        pz.getOptions().maxScale,
        s * Math.min(a.w / (r - l), a.h / (b - t)),
      ),
      x = a.x + a.w / 2 + ((ix - (l + r) / 2) * z) / s,
      y = a.y + a.h / 2 + ((iy - (t + b) / 2) * z) / s;
    glide(() => {
      held = {
        x: d.across * z > a.w ? null : x,
        y: d.down * z > a.h ? null : y,
      };
      pz.zoom(z, { animate: false, force: true });
      pz.pan((x - d.w / 2) / z, (y - d.h / 2) / z, {
        animate: false,
        force: true,
      });
    });
  }

  // Tells screen readers what a turn or a step to another image did; on the
  // screen it shows by itself.
  function say(text) {
    spoken.textContent = "";
    setTimeout(() => {
      spoken.textContent = text;
    }, 50);
  }
  const zoomMiddle = (factor) => {
    const a = area(),
      box = overlay.getBoundingClientRect();
    glide(() =>
      zoomAt(factor, box.left + a.x + a.w / 2, box.top + a.y + a.h / 2),
    );
  };
  const isUpright = () => turned.angle % 360 === 0 && turned.mirror === 1;
  // How far the image is turned on the screen, clockwise: 0, 90, 180 or -90.
  const angleNow = () => {
    const a = (((turned.angle * turned.mirror) % 360) + 360) % 360;
    return a === 270 ? -90 : a;
  };
  // Turns the image a quarter clockwise (1) or counterclockwise (-1), or
  // flips it left to right, as seen on the screen. At the opening view it
  // opens again the new way round; zoomed or panned, the zoom stays, and so
  // does the spot in the middle of the screen, as far as the ends allow.
  function turn(quarters) {
    if (!pz) return;
    const change = () => {
      stopBounce();
      const was = atOpening(),
        s = pz.getScale(),
        p = pz.getPan(),
        a = area(),
        d = dims(),
        mx = a.x + a.w / 2,
        my = a.y + a.h / 2,
        // From the middle of the space to the middle of the image.
        dx = d.w / 2 + s * p.x - mx,
        dy = d.h / 2 + s * p.y - my;
      turned = quarters
        ? {
            // Under a flip, clockwise on the screen is the other way.
            angle: turned.angle + 90 * quarters * turned.mirror,
            mirror: turned.mirror,
          }
        : { angle: turned.angle, mirror: -turned.mirror };
      fit(true);
      if (was) return;
      const o = pz.getOptions(),
        z = Math.min(o.maxScale, Math.max(o.minScale, s)),
        cx = quarters ? -dy * quarters : -dx,
        cy = quarters ? dx * quarters : dy;
      pz.zoom(z, { animate: false, force: true });
      pz.pan(
        (mx + (cx * z) / s - d.w / 2) / z,
        (my + (cy * z) / s - d.h / 2) / z,
        { animate: false, force: true },
      );
    };
    glide(change, TURN_MS);
    say(
      quarters
        ? `Rotated ${quarters > 0 ? "right" : "left"}`
        : turned.mirror < 0
          ? "Flipped"
          : "Flipped back",
    );
  }
  // Back to the opening view, fitted to the space there is now. Not with
  // Panzoom's own animated reset: it moves scale and (unscaled) translate
  // separately, so a collage opened tiny flies far off the screen.
  function resetView() {
    if (pz) fit(true);
  }
  // The reset key and button: the opening view, with any turn or flip
  // undone. The angle goes to the nearest full turn, the short way back.
  function resetAll() {
    if (!pz) return;
    if (isUpright()) {
      glide(resetView);
      return;
    }
    glide(() => {
      turned = { angle: 360 * Math.round(turned.angle / 360), mirror: 1 };
      resetView();
    }, TURN_MS);
    say("Rotation and flip undone");
  }

  // A double-click or double-tap at (px, py): at the opening view, zooms in
  // DOUBLE_ZOOM times there (up to max-zoom), as photo viewers do on a
  // phone. Once zoomed or panned, back to the opening view. A touch screen
  // can then zoom without a pinch (WCAG 2.5.1). A turn and flip stay, unless
  // there is no toolbar: a touch screen has no other way to undo them then.
  function doubleZoom(px, py) {
    if (atOpening()) glide(() => zoomAt(DOUBLE_ZOOM, px, py));
    else if (toolbar.hidden && !isUpright()) resetAll();
    else glide(resetView, BACK_MS);
  }

  // Pan the view by (dx, dy) screen px: the image moves the other way.
  // Panzoom's translate is in unscaled px, so divide by the scale. A pan
  // that runs into an end of the image (where it is larger than the
  // screen) goes up to BOUNCE px past it and slides back, to show the end.
  // `more`: this pan continues a run (a held scroll or key). A run bounces
  // once: later pans into the same end let that bounce finish, then hold
  // the image at the end, instead of each starting the bounce again.
  function panPx(dx, dy, more) {
    if (!pz) return;
    if (!more) runBounced = false;
    const s = pz.getScale(),
      o = overflow();
    // During a bounce Panzoom's pan is the point past the end it slides to.
    const p = pz.getPan(),
      from = contained(p.x, p.y, s);
    const tx = from.x - dx / s,
      ty = from.y - dy / s,
      c = contained(tx, ty, s);
    const ex = o.x ? (tx - c.x) * s : 0,
      ey = o.y ? (ty - c.y) * s : 0; // px past the end
    const past = Math.abs(ex) >= 0.5 || Math.abs(ey) >= 0.5;
    const still =
      Math.abs(c.x - from.x) * s < 0.5 && Math.abs(c.y - from.y) * s < 0.5;
    if (bouncing && more && past && still) return;
    stopBounce();
    if (!past) runBounced = false;
    if (reducedMotion() || !past || runBounced) {
      pz.pan(c.x, c.y, { animate: false, force: true });
      return;
    }
    runBounced = true;
    const bx = (ex < 0 ? -1 : 1) * Math.min(BOUNCE, Math.abs(ex));
    const by = (ey < 0 ? -1 : 1) * Math.min(BOUNCE, Math.abs(ey));
    slideTo(c.x + bx / s, c.y + by / s, OUT, "ease-out", () => {
      slideTo(c.x, c.y, BACK, "ease-in-out");
    });
  }

  // Pan the view by a fraction of the screen.
  function panBy(fx, fy, more) {
    panPx(fx * overlay.clientWidth, fy * overlay.clientHeight, more);
  }

  // Ends the view of the shown image, with its zoom and any turn.
  function clearView() {
    endBox();
    if (pz) pz.destroy();
    pz = drawn = null;
    turned = { angle: 0, mirror: 1 };
    img.style.transform = "";
    delete img.dataset.fit;
  }

  // Shows gallery image `i`, fitted to the screen.
  function show(i) {
    stopBounce();
    const el = gallery[i];
    index = i;
    opts = options(el);
    restyle(el);
    const n = gallery.length,
      many = n > 1;
    prevBtn.hidden = nextBtn.hidden = counter.hidden = !many;
    greyOut(prevBtn, !opts.loop && i === 0);
    greyOut(nextBtn, !opts.loop && i === n - 1);
    counter.firstElementChild.textContent = `${i + 1} / ${n}`;
    counter.setAttribute("aria-label", `${i + 1} / ${n}, show gallery`);
    caption.innerHTML = opts.caption ? captionOf(el) : "";
    desc.innerHTML = opts.caption ? descriptionOf(el) : "";
    overlay.querySelector(".panzoom-hint-gallery").hidden = !many;
    caption.scrollTop = desc.scrollTop = 0;
    place();
    showFooter();
    overlay.setAttribute(
      "aria-label",
      `Image viewer${many ? `, image ${i + 1} of ${n}` : ""}`,
    );
    clearView();
    img.alt = el.alt || "";
    img.style.backgroundColor = backdropOf(el);
    load(sourceOf(el), el.currentSrc || el.src);
    const link = linkTo(el);
    shareBtn.hidden = !link;
    showGroups();
    // The address follows the image, on the viewer's own history entry, so
    // closing brings back the page's. Slides keep theirs (see linkTo()).
    if (inHistory && !isSlides()) setAddress({ panzoom: true }, link);
  }

  // The larger file to open for an image with `full-size`. The link around
  // the image has its path as quarto resolved it. An image added by a script
  // may have no link, only the attribute.
  function fullSizeOf(el) {
    const file = el.dataset.panzoomFullSize;
    return file && (el.closest("a.panzoom-link[href]")?.href || file);
  }

  // The file the viewer shows for an image.
  const sourceOf = (el) => fullSizeOf(el) || el.currentSrc || el.src;

  // Loads the next and previous images of the gallery once the open one is
  // there, so a step shows them at once. Only those two: any other still loading
  // is stopped. None if the reader asked the browser to save data, nor one in the
  // page itself.
  function loadNear() {
    const n = gallery.length,
      save = navigator.connection?.saveData;
    const files = [index + 1, index - 1]
      .map((i) => gallery[opts.loop ? (i + n) % n : i])
      .filter((el) => el && el !== gallery[index] && !save)
      .map((el) => new URL(sourceOf(el), document.baseURI).href)
      .filter((src) => !src.startsWith("data:"));
    stopNear(files);
    for (const src of new Set(files))
      if (!near.some((x) => x.src === src)) {
        const x = new Image();
        x.src = src;
        near.push(x);
      }
  }
  // Drops the images loaded early, except those in `keep`.
  function stopNear(keep = []) {
    near = near.filter((x) => {
      if (keep.includes(x.src)) return true;
      x.removeAttribute("src");
      return false;
    });
  }

  // Loads `src` into the viewer and fits it once it has loaded. Each load
  // gets a number, and only the latest one's events count: a slow image
  // that finishes after the viewer closed, or after another image was
  // shown, does nothing. While loading, the image is hidden, and after a
  // moment "Loading image" shows. If it fails, `fallback` (the image on the
  // page) loads in its place, and if that fails too, a message says so.
  function load(src, fallback) {
    const id = ++loadId;
    clearTimeout(loadTimer);
    overlay.classList.remove("panzoom-error");
    overlay.classList.add("panzoom-loading");
    status.textContent = "";
    loadTimer = setTimeout(() => {
      if (id === loadId) status.textContent = "Loading image\u2026";
    }, 300);
    img.onload = () => {
      if (id === loadId) loaded();
    };
    img.onerror = () => {
      if (id !== loadId) return;
      if (src !== fallback) load(fallback, fallback);
      else failed();
    };
    img.src = src;
    // Vector images stay sharp when zoomed only if the browser may redraw
    // them at the new scale (see panzoom.css).
    img.classList.toggle(
      "panzoom-vector",
      /\.svg([?#]|$)/i.test(img.src) || /^data:image\/svg/i.test(img.src),
    );
    if (img.complete && img.naturalWidth) loaded();
  }

  function loaded() {
    // Once per load (a cached image is complete at once, and fires load too).
    if (!overlay.classList.contains("panzoom-loading")) return;
    clearTimeout(loadTimer);
    overlay.classList.remove("panzoom-loading");
    status.textContent = "";
    fit();
    if (asked) setView(asked);
    loadNear();
  }

  function failed() {
    clearTimeout(loadTimer);
    overlay.classList.remove("panzoom-loading");
    overlay.classList.add("panzoom-error");
    status.textContent = "The image could not be loaded.";
  }

  // Steps through the gallery; returns false at either end without `loop`,
  // and for a swipe (`swiped`) with it too: as in lightbox, a swipe stops
  // at the first and last image, so a strong drag can't wrap around.
  function step(delta, swiped) {
    let n = gallery.length,
      i = index + delta;
    if (n < 2 || !delta) return false;
    if (i < 0 || i >= n) {
      if (!opts.loop || swiped) return false;
      i = (i + n) % n;
    }
    goTo(i);
    say(`Image ${i + 1} of ${n}`);
    return true;
  }

  // Shows image `i` of the gallery. Going away from the clicked image drops its
  // remembered click spot, so coming back to it also fits afresh, like every
  // other image.
  function goTo(i) {
    clicked = asked = null;
    show(i);
  }

  // Tells the page the viewer opened or closed: a `panzoomopen` or
  // `panzoomclose` event that bubbles up from the image it opened from, or
  // from the document for an image not on the page. `detail.image` is the
  // image either way.
  function announce(type, el) {
    (el.isConnected ? el : document).dispatchEvent(
      new CustomEvent(type, { bubbles: true, detail: { image: el } }),
    );
  }

  function open(el, point, pointer, view) {
    if (!overlay) build();
    closeGrid(true);
    asked = view || null;
    openScroll = { x: window.scrollX, y: window.scrollY };
    clicked = point ? { el: el, fx: point.fx, fy: point.fy } : null;
    returnFocus = document.activeElement;
    byPointer = !!pointer;
    touchHint = byPointer && lastPointer === "touch";
    gallery = galleryOf(el);
    const html = document.documentElement;
    if (!isOpen()) {
      pageStyle = {
        overflow: html.style.overflow,
        gutter: html.style.scrollbarGutter,
      };
      inerted = [];
      Array.prototype.forEach.call(document.body.children, (el) => {
        if (el === overlay) return;
        inerted.push({ el: el, was: el.inert });
        el.inert = true;
      });
      inFullscreen = isFullscreen() && !leavingFull;
      showFull();
    }
    if (!inHistory && !stepping && !inFullscreen) {
      pageAddress = location.href;
      history.pushState({ panzoom: true }, "");
      inHistory = true;
    }
    overlay.classList.add("open");
    wake();
    // Stop the page scrolling; keep the scrollbar's space, if it has one,
    // so the page behind doesn't shift sideways, and cover that space too.
    const bar = window.innerWidth - html.clientWidth;
    if (bar > 0) html.style.scrollbarGutter = "stable";
    overlay.style.right = `${-bar}px`;
    html.style.overflow = "hidden";
    // Firefox paints the page in the kept space, over the viewer (a point
    // there hits the page, where Chrome finds nothing): stop the viewer at
    // it, so the image is centered on the part that shows.
    if (
      bar > 0 &&
      document.elementFromPoint(
        window.innerWidth - Math.ceil(bar / 2),
        window.innerHeight / 2,
      ) === html
    ) {
      overlay.style.right = "0px";
    }
    show(Math.max(0, gallery.indexOf(el)));
    overlay.focus({ preventScroll: true });
    // QuartoPanzoom.open sends the close of a viewer it replaces. The same
    // image again sends nothing.
    if (openedFrom !== el) {
      openedFrom = el;
      announce("panzoomopen", el);
    }
  }

  // `fromHistory`: Back closed the viewer, so its history entry is gone.
  function close(fromHistory) {
    // Following a link in the caption scrolls the page itself.
    if (ownFull()) leaveFull(leaving ? null : openScroll);
    if (inHistory) {
      inHistory = false;
      if (fromHistory !== true) {
        stepping = true;
        // The page's address first: a step back that changes the hash has
        // Quarto scroll the page by the height of its navbar.
        if (!isSlides()) setAddress(history.state, pageAddress);
        history.back();
      }
      // Either way, the browser just put back the scroll position of the
      // entry below the viewer's, which may be an earlier #anchor jump
      // (see `openScroll`'s comment). Put it back, once that happens, to
      // where the page was when the viewer opened (same ordering as the
      // `leaving` case below).
      if (openScroll) {
        const pos = openScroll;
        const back = () => {
          setTimeout(() => {
            window.scrollTo(pos.x, pos.y);
          }, 0);
        };
        back();
        // Back changed the hash: once more, after Quarto's scroll.
        if (fromHistory === true && !isSlides()) {
          window.addEventListener("hashchange", back, { once: true });
          setTimeout(() => {
            window.removeEventListener("hashchange", back);
          }, 300);
        }
      }
    }
    closeSheet(true);
    closeGrid(true);
    stopBounce();
    clearView();
    // Forget the image being loaded (see load()), and stop downloading it.
    loadId++;
    clearTimeout(loadTimer);
    img.onload = img.onerror = null;
    img.removeAttribute("src");
    stopNear();
    overlay.classList.remove("open", "panzoom-loading", "panzoom-error");
    wake();
    restyle(null);
    status.textContent = "";
    inerted.forEach((o) => {
      o.el.inert = o.was;
    });
    inerted = [];
    if (pageStyle) {
      document.documentElement.style.overflow = pageStyle.overflow;
      document.documentElement.style.scrollbarGutter = pageStyle.gutter;
      pageStyle = null;
    }
    press = null;
    overlay.classList.remove("dragging");
    gallery = [];
    // Opened with the mouse or a tap: no focus ring on the image focus
    // returns to, though a key (Esc) may have closed the viewer, until the
    // next key press.
    if (byPointer) document.documentElement.classList.add("panzoom-no-ring");
    if (returnFocus?.focus) returnFocus.focus({ preventScroll: true });
    returnFocus = null;
    const from = openedFrom;
    openedFrom = null;
    if (from) announce("panzoomclose", from);
    closed();
  }

  // Calls the `onClose` of the viewer that just closed, if it has one.
  function closed() {
    const f = onClose;
    onClose = null;
    if (f) f();
  }
  // Capture phase, before the key moves focus (Tab).
  document.addEventListener(
    "keydown",
    () => {
      document.documentElement.classList.remove("panzoom-no-ring");
    },
    true,
  );

  // The controls Tab moves between: visible buttons that do something (and
  // the focused one), caption links, and a caption or description panel that scrolls (see markScrollable()).
  function focusables() {
    return Array.prototype.filter.call(
      (dialog() || overlay).querySelectorAll(
        "button, a[href], .panzoom-scrollable",
      ),
      (x) =>
        x.offsetParent !== null &&
        x.tabIndex >= 0 &&
        (x === document.activeElement ||
          !sheet.hidden ||
          x.getAttribute("aria-disabled") !== "true"),
    );
  }

  // A caption or description longer than its panel scrolls; make it a Tab
  // stop, so it can be scrolled from the keyboard (see scrollPanel()).
  // Checked again on resize, which changes what fits.
  function markScrollable() {
    [caption, desc].forEach((p) => {
      const on = !p.hidden && p.scrollHeight > p.clientHeight + 1;
      p.classList.toggle("panzoom-scrollable", on);
      if (on) {
        p.tabIndex = 0;
        p.setAttribute("role", "region");
        p.setAttribute("aria-label", p === caption ? "Caption" : "Description");
      } else {
        p.removeAttribute("tabindex");
        p.removeAttribute("role");
        p.removeAttribute("aria-label");
        if (document.activeElement === p)
          overlay.focus({ preventScroll: true });
      }
    });
  }

  // Scrolls a focused caption or description panel for a scrolling key, as
  // the browser would (its own scrolling is prevented, see onKey()).
  // Returns false for other keys.
  function scrollPanel(p, e) {
    const line = 40,
      page = Math.max(line, p.clientHeight - line);
    const by = {
      ArrowDown: line,
      ArrowUp: -line,
      PageDown: page,
      PageUp: -page,
      " ": e.shiftKey ? -page : page,
    }[e.key];
    if (e.key === "Home") p.scrollTop = 0;
    else if (e.key === "End") p.scrollTop = p.scrollHeight;
    else if (by !== undefined) p.scrollTop += by;
    else return false;
    return true;
  }

  function build() {
    overlay = document.createElement("div");
    overlay.className = "panzoom-overlay";
    classList(window.PANZOOM_OPTIONS?.cssClass).forEach((c) => {
      overlay.classList.add(c);
    });
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "Image viewer");
    overlay.tabIndex = -1;
    // `panzoom-exclude`: Panzoom ignores drags that start on these.
    overlay.innerHTML =
      '<img alt="" draggable="false">' +
      '<div class="panzoom-box" aria-hidden="true" hidden></div>' +
      '<button class="panzoom-counter panzoom-exclude" data-tip="Show gallery" ' +
      `aria-haspopup="dialog"><span></span>${icon("gallery")}</button>` +
      '<div class="panzoom-status panzoom-exclude" role="status"></div>' +
      '<div class="panzoom-spoken" role="status"></div>' +
      `<button class="panzoom-close panzoom-exclude" aria-label="Close">${icon("close")}</button>` +
      `<button class="panzoom-prev panzoom-exclude" aria-label="Previous image">${icon("prev")}</button>` +
      `<button class="panzoom-next panzoom-exclude" aria-label="Next image">${icon("next")}</button>` +
      // After previous and next, so Tab reaches the controls top to bottom.
      '<div class="panzoom-toolbar panzoom-exclude" role="group" aria-label="Controls">' +
      // In groups, which a stylesheet can give a background, with dividers.
      '<span class="panzoom-toolbar-group">' +
      tool("zoom-out", "Zoom out", "panzoom-zoom-out") +
      tool("zoom-in", "Zoom in", "panzoom-zoom-in") +
      tool("reset", "Reset view", "panzoom-reset") +
      "</span>" +
      '<span class="panzoom-toolbar-sep" aria-hidden="true"></span>' +
      '<span class="panzoom-toolbar-group">' +
      tool("rotate-left", "Rotate left", "panzoom-rotate-left") +
      tool("rotate-right", "Rotate right", "panzoom-rotate-right") +
      tool("flip", "Flip", "panzoom-flip", 'aria-pressed="false"') +
      "</span>" +
      '<span class="panzoom-toolbar-sep" aria-hidden="true"></span>' +
      '<span class="panzoom-toolbar-group">' +
      tool("caption", "Hide caption", "panzoom-caption-toggle") +
      tool("hint", "Hide hint", "panzoom-hint-line") +
      tool(
        "help",
        "All controls",
        "panzoom-hint-toggle",
        'aria-expanded="false" aria-controls="panzoom-sheet" aria-haspopup="dialog"',
      ) +
      "</span>" +
      '<span class="panzoom-toolbar-sep" aria-hidden="true"></span>' +
      '<span class="panzoom-toolbar-group">' +
      tool("share", "Copy link", "panzoom-share") +
      tool("full", "Full screen", "panzoom-full") +
      "</span>" +
      "</div>" +
      '<div class="panzoom-panel panzoom-exclude">' +
      '<div class="panzoom-caption"></div>' +
      '<div class="panzoom-description"></div>' +
      '<div class="panzoom-hint"><span class="panzoom-hint-keys"></span>' +
      '<span class="panzoom-hint-gallery"><span class="panzoom-hint-sep">&nbsp;&middot; </span>' +
      '<span class="panzoom-hint-part"></span></span></div>' +
      "</div>" +
      '<div class="panzoom-sheet panzoom-exclude" id="panzoom-sheet" role="dialog" aria-modal="true" aria-label="All controls" tabindex="-1" hidden>' +
      '<div class="panzoom-sheet-head"><span>All controls</span>' +
      `<button class="panzoom-sheet-close" aria-label="Close the list">${icon("close")}</button></div>` +
      '<div class="panzoom-sheet-list"><div class="panzoom-sheet-rows"></div>' +
      '<ul class="panzoom-sheet-gestures"></ul></div></div>' +
      '<div class="panzoom-gallery panzoom-exclude" role="dialog" aria-modal="true" aria-label="Gallery" tabindex="-1" hidden>' +
      '<div class="panzoom-sheet-head"><span>Gallery</span>' +
      `<button class="panzoom-gallery-close" aria-label="Close gallery">${icon("close")}</button></div>` +
      '<div class="panzoom-sheet-list"><ol role="list"></ol></div></div>';
    document.body.appendChild(overlay);
    img = overlay.querySelector("img");
    boxed = overlay.querySelector(".panzoom-box");
    closeBtn = overlay.querySelector(".panzoom-close");
    prevBtn = overlay.querySelector(".panzoom-prev");
    nextBtn = overlay.querySelector(".panzoom-next");
    toolbar = overlay.querySelector(".panzoom-toolbar");
    zoomOutBtn = overlay.querySelector(".panzoom-zoom-out");
    resetBtn = overlay.querySelector(".panzoom-reset");
    zoomInBtn = overlay.querySelector(".panzoom-zoom-in");
    flipBtn = overlay.querySelector(".panzoom-flip");
    captionBtn = overlay.querySelector(".panzoom-caption-toggle");
    hintLineBtn = overlay.querySelector(".panzoom-hint-line");
    hintBtn = overlay.querySelector(".panzoom-hint-toggle");
    fullBtn = overlay.querySelector(".panzoom-full");
    shareBtn = overlay.querySelector(".panzoom-share");
    counter = overlay.querySelector(".panzoom-counter");
    status = overlay.querySelector(".panzoom-status");
    spoken = overlay.querySelector(".panzoom-spoken");
    footer = overlay.querySelector(".panzoom-panel");
    caption = overlay.querySelector(".panzoom-caption");
    desc = overlay.querySelector(".panzoom-description");
    hint = overlay.querySelector(".panzoom-hint");
    sheet = overlay.querySelector(".panzoom-sheet");
    sheetList = overlay.querySelector(".panzoom-sheet-list");
    grid = overlay.querySelector(".panzoom-gallery");
    gridList = grid.querySelector(".panzoom-sheet-list");
    buildSheet();
    nameKeys(counter, keys().gallery);
    counter.addEventListener("click", openGrid);
    grid
      .querySelector(".panzoom-gallery-close")
      .addEventListener("click", () => closeGrid());
    closeBtn.addEventListener("click", () => {
      close();
    });
    img.addEventListener("panzoomchange", contain);
    prevBtn.addEventListener("click", () => {
      step(-1);
    });
    nextBtn.addEventListener("click", () => {
      step(1);
    });
    // The toolbar zooms around the middle of the image area, by the steps
    // of the + and - keys.
    zoomOutBtn.addEventListener("click", () => zoomMiddle(0.8));
    zoomInBtn.addEventListener("click", () => zoomMiddle(1.25));
    resetBtn.addEventListener("click", resetAll);
    captionBtn.addEventListener("click", () => toggleFooter("caption"));
    hintLineBtn.addEventListener("click", () => toggleFooter("hint"));
    // A click from the keyboard (Enter or Space) has no detail count.
    hintBtn.addEventListener("click", (e) =>
      openSheet(e.detail > 0 && lastPointer === "touch"),
    );
    for (const [name, way] of [
      ["rotate-left", -1],
      ["rotate-right", 1],
      ["flip", 0],
    ]) {
      const b = overlay.querySelector(`.panzoom-${name}`);
      b.addEventListener("click", () => turn(way));
      nameKeys(b, keys()[name]);
    }
    pickTools();
    nameKeys(zoomOutBtn, keys()["zoom-out"]);
    nameKeys(zoomInBtn, keys()["zoom-in"]);
    nameKeys(resetBtn, keys().reset);
    nameKeys(captionBtn, keys().caption);
    nameKeys(hintLineBtn, keys().hint);
    nameKeys(hintBtn, keys().help);
    shareBtn.addEventListener("click", copyLink);
    fullBtn.addEventListener("click", toggleFull);
    document.addEventListener("fullscreenchange", showFull);
    // Any input in the viewer brings the toolbar back (see wake()). A press
    // that finds it faded is noted first, so its click only brings it back.
    for (const type of ["pointermove", "pointerdown", "wheel", "keydown"])
      overlay.addEventListener(
        type,
        () => {
          if (type === "pointerdown")
            fadedTap = +getComputedStyle(toolbar).opacity < 0.5;
          wake();
        },
        { capture: true, passive: true },
      );
    overlay.addEventListener("focusin", wake);
    // A click from the keyboard (no detail count) always goes through.
    toolbar.addEventListener(
      "click",
      (e) => {
        if (fadedTap && e.detail > 0) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
        fadedTap = false;
      },
      true,
    );
    // A link in the caption or description (e.g. a cross-reference) leaves
    // the viewer. A plain click follows it once the viewer's history entry
    // is gone, so Back from there returns to the page, not the viewer.
    footer.addEventListener("click", (e) => {
      const a = e.target.closest("a[href]");
      if (!a) return;
      const plain =
        e.button === 0 &&
        !(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) &&
        (!a.target || a.target === "_self") &&
        !a.hasAttribute("download");
      if (plain && inHistory) {
        e.preventDefault();
        leaving = a.href;
      }
      close();
    });

    // Panzoom's own zoomWithWheel takes a fixed step per event, which makes
    // trackpad pinch (many small events) far too fast; scale by the delta.
    // Over the caption, the wheel scrolls a long caption instead.
    // Shift+wheel, and sideways trackpad scrolling, pan sideways instead;
    // Alt+wheel (Option on a Mac) pans up and down.
    overlay.addEventListener(
      "wheel",
      (e) => {
        if ([footer, sheet, grid].some((x) => x.contains(e.target))) return;
        e.preventDefault();
        if (e.ctrlKey && gesture) return;
        const unit = e.deltaMode === 1 ? 16 : 1;
        const more = e.timeStamp - lastWheel < RUN;
        if (e.altKey && !e.ctrlKey) {
          lastWheel = e.timeStamp;
          panPx(0, (e.deltaY || e.deltaX) * unit, more);
          return;
        }
        if (
          !e.ctrlKey &&
          (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))
        ) {
          lastWheel = e.timeStamp;
          // Some browsers turn Shift+wheel into deltaX, others keep deltaY.
          panPx((e.deltaX || e.deltaY) * unit, 0, more);
          return;
        }
        lastWheel = -Infinity;
        const dy = e.deltaY * unit;
        // ctrlKey = trackpad pinch (small deltas), so it gets a higher gain
        const zoom = () =>
          zoomAt(
            Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015)),
            e.clientX,
            e.clientY,
          );
        if (!e.ctrlKey && Math.abs(dy) >= NOTCH) glide(zoom);
        else zoom();
      },
      { passive: false },
    );

    // Desktop Safari reports a trackpad pinch as gesture events (scale since
    // the pinch began), not as ctrlKey wheel events; while one runs, any
    // ctrlKey wheel events are skipped so the pinch never counts twice. A
    // touch pinch (iOS) also sends them, but Panzoom already follows the
    // pointers, so they are ignored while a finger is down.
    let gesture = null;
    overlay.addEventListener("gesturestart", (e) => {
      e.preventDefault();
      gesture = press ? null : { scale: 1 };
    });
    overlay.addEventListener("gesturechange", (e) => {
      e.preventDefault();
      if (!gesture || press || !e.scale) return;
      zoomAt(e.scale / gesture.scale, e.clientX, e.clientY);
      gesture.scale = e.scale;
    });
    overlay.addEventListener("gestureend", (e) => {
      e.preventDefault();
      gesture = null;
    });

    // Panzoom handles the drag itself. A press and release on the background
    // without moving closes the viewer. On an image that fits the screen
    // (else the drag pans it), a swipe works as in lightbox: the image
    // follows it, sideways or up and down, and past SWIPE px sideways it
    // switches images (stopping at the first and last, even with `loop`),
    // past SWIPE_CLOSE px up or down it closes the viewer, and short of
    // those it slides back. A mouse swipes from the image only, along the
    // axis it moves first; a finger from anywhere, along the axis it has
    // moved most. Only a single finger (or the mouse) taps or swipes: once
    // a second finger is down (a pinch), lifting the fingers just ends the
    // gesture, whichever finger touched down last or rests on the
    // background.
    overlay.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest(".panzoom-exclude")) return;
      stopBounce();
      if (press) {
        press.ids.push(e.pointerId);
        press.multi = true;
        return;
      }
      const touch = e.pointerType === "touch",
        onImg = e.target === img,
        pans = overflow().any;
      press = {
        id: e.pointerId,
        ids: [e.pointerId],
        multi: false,
        sx: e.clientX,
        sy: e.clientY,
        onImg: onImg,
        pans: pans,
        touch: touch,
        swipes: !pans && (touch || onImg),
        axis: null,
      };
      overlay.classList.add("dragging");
    });
    document.addEventListener("pointermove", (e) => {
      if (!press || press.multi || !press.swipes || e.pointerId !== press.id)
        return;
      const dx = e.clientX - press.sx,
        dy = e.clientY - press.sy;
      if (!dx && !dy) return;
      if (press.touch || !press.axis)
        press.axis = Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
    });
    function release(e) {
      const i = press ? press.ids.indexOf(e.pointerId) : -1;
      if (i < 0) return;
      press.ids.splice(i, 1);
      if (press.ids.length) return;
      const single = !press.multi && e.type === "pointerup";
      const dx = e.clientX - press.sx,
        dy = e.clientY - press.sy;
      const moved = Math.abs(dx) + Math.abs(dy) > 3;
      const clickedBackground = single && !moved && !press.onImg;
      const swiped = single && press.swipes;
      const swipe =
        swiped &&
        press.axis === "x" &&
        Math.abs(dx) >= (press.touch ? SWIPE_TOUCH : SWIPE);
      const swipeClose =
        swiped &&
        press.axis === "y" &&
        Math.abs(dy) >=
          (press.touch ? SWIPE_CLOSE_TOUCH * window.innerHeight : SWIPE_CLOSE);
      // A second same-spot tap within DOUBLETAP_MS zooms in or resets (see
      // doubleZoom()), as "dblclick" below does for a mouse. WebKit never
      // synthesizes a "dblclick" from two taps once Panzoom's own
      // pointerdown handler has called preventDefault() on them (needed for
      // its drag/pinch gesture), so touch needs its own detection instead of
      // that event.
      const tap = single && !moved && e.pointerType === "touch";
      const doubleTap =
        tap &&
        lastTap &&
        e.timeStamp - lastTap.time < DOUBLETAP_MS &&
        Math.abs(e.clientX - lastTap.x) < DOUBLETAP_PX &&
        Math.abs(e.clientY - lastTap.y) < DOUBLETAP_PX;
      lastTap =
        tap && !doubleTap
          ? { time: e.timeStamp, x: e.clientX, y: e.clientY }
          : null;
      press = null;
      overlay.classList.remove("dragging");
      if (doubleTap) doubleZoom(e.clientX, e.clientY);
      else if (clickedBackground || swipeClose) close();
      else if (!(swipe && step(dx < 0 ? 1 : -1, true))) settle();
    }
    document.addEventListener("pointerup", release);
    document.addEventListener("pointercancel", release);
    // A release the page never got (a menu that opened during the press, say):
    // the same pointer moves with no button down, or presses again. Ends the
    // old press first, here and in Panzoom, which listens for this event too.
    function endLost(e) {
      if (e.pointerId !== box?.id && !press?.ids.includes(e.pointerId)) return;
      if (e.type === "pointermove" && e.buttons) return;
      document.dispatchEvent(
        new PointerEvent("pointercancel", {
          pointerId: e.pointerId,
          pointerType: e.pointerType,
          clientX: e.clientX,
          clientY: e.clientY,
        }),
      );
    }
    document.addEventListener("pointermove", endLost, true);
    overlay.addEventListener("pointerdown", endLost, true);

    // Shift+drag with a mouse or pen draws a box to zoom to. Caught on the way
    // down, so neither the press above nor Panzoom sees it, nor a second
    // pointer until the box is done.
    overlay.addEventListener(
      "pointerdown",
      (e) => {
        if (!box) {
          if (press || !e.shiftKey || e.button !== 0) return;
          if (e.pointerType === "touch" || e.target.closest(".panzoom-exclude"))
            return;
          stopBounce();
          box = { id: e.pointerId, x: e.clientX, y: e.clientY };
        }
        e.preventDefault();
        e.stopImmediatePropagation();
      },
      true,
    );
    document.addEventListener("pointermove", (e) => {
      crosshair(e);
      if (e.pointerId !== box?.id) return;
      const { l, r, t, b } = sides(e);
      boxed.style.cssText = `left:${l}px;top:${t}px;width:${r - l}px;height:${b - t}px`;
      boxed.hidden = false;
    });
    document.addEventListener("pointerup", (e) => {
      if (e.pointerId !== box?.id) return;
      const at = sides(e);
      endBox();
      crosshair(e);
      zoomToBox(at);
    });
    document.addEventListener("pointercancel", (e) => {
      if (e.pointerId === box?.id) endBox();
    });

    // Desktop double-click; see release() above for a double-tap's own path.
    // Some browsers also send "dblclick" after a double-tap: release() has
    // handled it already, and a second doubleZoom() would undo the first.
    overlay.addEventListener("dblclick", (e) => {
      if (lastPointer === "touch") return;
      if (!e.target.closest(".panzoom-exclude"))
        doubleZoom(e.clientX, e.clientY);
    });
    new ResizeObserver(refit).observe(footer);
    // Resize events can fire many times a frame; lay out once per frame.
    let resizeFrame = 0;
    window.addEventListener("resize", () => {
      if (resizeFrame) return;
      resizeFrame = requestAnimationFrame(() => {
        resizeFrame = 0;
        if (!isOpen()) return;
        // Such as Esc, which the browser took to leave full screen.
        endBox();
        place();
        showFooter();
        if (!overlay.classList.contains("panzoom-loading")) fit();
      });
    });
  }

  // The viewer is modal: while it is open, keys go to it and nowhere else.
  // Window capture phase is the earliest point an event can be caught, so
  // page shortcuts (e.g. focus-mode's arrows, Quarto search on keyup) never
  // see them. Only a window-capture listener registered before this one
  // can still run first, so register at script load, not on first open.
  // Browser shortcuts with Ctrl/Cmd/Alt, and function keys, pass through,
  // except Ctrl/Cmd+arrow (pan; see KEYS_PAN below).
  function onKey(e) {
    if (!isOpen()) return;
    crosshair(e);
    const pan =
      KEYS_PAN.indexOf(e.key) >= 0 && (e.ctrlKey || e.metaKey) && !e.altKey;
    if (!pan && (e.ctrlKey || e.metaKey || e.altKey)) return;
    // Function keys are browser features (F5 reload, F3 find, F7 caret
    // browsing), not page shortcuts, so they pass through too.
    if (/^F\d{1,2}$/.test(e.key)) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    if (e.type !== "keydown") return;
    const active = document.activeElement;
    const onControl = active !== overlay && overlay.contains(active);
    const action = actionOf(e);
    // Held down, only moving, zooming and scrolling go on.
    if (
      e.repeat &&
      !/^(Arrow\w+|Page\w+|Home|End|Tab)$/.test(e.key) &&
      !/^zoom/.test(action) &&
      !(e.key === " " && active.classList.contains("panzoom-scrollable"))
    )
      return;
    if (e.key === "Tab") {
      // Focus trap: cycle through the viewer's own controls.
      const list = focusables(),
        i = list.indexOf(active),
        n = list.length;
      if (n) list[e.shiftKey ? (i <= 0 ? n - 1 : i - 1) : (i + 1) % n].focus();
    } else if (!grid.hidden) gridKey(e, action);
    else if (box && e.key === "Escape") endBox();
    else if (!sheet.hidden && (action === "close" || e.key === "Escape"))
      closeSheet();
    else if (!sheet.hidden && !pan && /^Arrow(Up|Down)$/.test(e.key)) {
      // Up and Down move along the sheet's rows.
      const rows = ROWS.map((r) => r.button).filter((b) => !b.hidden),
        n = rows.length,
        i = rows.indexOf(active);
      rows[(i + (e.key === "ArrowDown" ? 1 : i < 0 ? 0 : -1) + n) % n].focus();
    } else if (e.key === "Escape" && ownFull()) leaveFull();
    else if (action === "close") close();
    // A focused caption or description panel takes the scrolling keys.
    else if (
      active.classList.contains("panzoom-scrollable") &&
      scrollPanel(active, e)
    )
      return;
    else if ((e.key === "Enter" || e.key === " ") && onControl) active.click();
    // Bare Left/Right always switch gallery images (doing nothing at
    // either end without `loop`, or at all without a gallery); bare
    // Up/Down do nothing. Ctrl/Cmd+arrow pans instead, any direction,
    // whether or not the image is larger than the screen that way.
    else if (pan && e.key === "ArrowLeft") panBy(-0.1, 0, e.repeat);
    else if (pan && e.key === "ArrowRight") panBy(0.1, 0, e.repeat);
    else if (pan && e.key === "ArrowUp") panBy(0, -0.1, e.repeat);
    else if (pan && e.key === "ArrowDown") panBy(0, 0.1, e.repeat);
    else if (e.key === "ArrowLeft") step(-1);
    else if (e.key === "ArrowRight") step(1);
    else if (e.key === "Home") step(-index);
    else if (e.key === "End") step(gallery.length - 1 - index);
    else if (action === "help") {
      if (sheet.hidden) openSheet(false);
      else closeSheet();
    }
    // The rest are rows of the list of all controls.
    else if (action) ROWS.find((r) => r.keys === action).run();
  }
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("keyup", onKey, true);

  // A revealjs slide change closes the viewer: the image belongs to the
  // slide left behind. Keys can't change the slide while the viewer is
  // open, but speaker view can, in the main window and in its own slide
  // panes, which change no URL. Without a step back: that would undo the
  // slide change. A history entry left behind is stepped over later (see
  // the popstate listener).
  document.addEventListener("slidechanged", () => {
    if (isOpen()) close(true);
  });

  window.addEventListener("popstate", (e) => {
    const ours = e.state?.panzoom;
    // A viewer opened in full screen has no entry (see `inFullscreen`), so
    // Back or Forward moves the page under it, such as to another revealjs
    // slide: close the viewer too.
    if (inFullscreen && !inHistory && isOpen()) {
      close(true);
      return;
    }
    if (stepping && !ours) {
      stepping = false;
      // Opened again before the step back landed: add its entry now.
      if (isOpen() && !inFullscreen) {
        pageAddress = location.href;
        history.pushState({ panzoom: true }, "");
        inHistory = true;
        const link = linkTo(gallery[index]);
        if (!isSlides()) setAddress({ panzoom: true }, link);
        return;
      }
    }
    if (inHistory && !ours) close(true);
    else if (leaving && !ours) {
      const href = leaving;
      leaving = null;
      // After the browser puts back the scroll position for this entry,
      // which would undo a jump to an anchor on the page.
      setTimeout(() => {
        location.assign(href);
      }, 0);
    }
    // Forward into the entry of a viewer since closed: step back over it.
    else if (ours && !inHistory) history.back();
  });
  // Full screen ended while a viewer opened in it is open: Escape, most
  // likely (see `inFullscreen`), so close the viewer too.
  [document].concat(framedIn.map((f) => f.doc)).forEach((doc) => {
    doc.addEventListener("fullscreenchange", () => {
      if (inFullscreen && !isFullscreen() && isOpen()) close();
    });
  });
  // Reloaded with the viewer open, on slides: its entry stays, but the viewer
  // doesn't. (Elsewhere the address opens it again.)
  if (history.state?.panzoom) history.replaceState(null, "");

  // Whether a marked image opens the viewer: not one inside the viewer, and
  // not one inside an author's link, which keeps its link. panzoom.lua's
  // own `a.panzoom-link` (the no-JS fallback) doesn't count.
  function opens(t) {
    if (overlay?.contains(t)) return false;
    const link = t.closest("a[href]");
    return !link || link.classList.contains("panzoom-link");
  }

  // The marked image an event targets, if it opens the viewer. Keys and
  // keyboard clicks on an `a.panzoom-link` target the link, not its image.
  function target(e) {
    let el = e.target;
    if (el.matches?.("a.panzoom-link")) el = el.querySelector(SELECTOR) || el;
    const t = el.closest?.(SELECTOR);
    return t && opens(t) ? t : null;
  }

  document.addEventListener(
    "pointerdown",
    (e) => {
      lastPointer = e.pointerType;
    },
    true,
  );

  // Capture phase, so this runs before other click handlers on the page;
  // preventDefault stops the `a.panzoom-link` around the image.
  document.addEventListener(
    "click",
    (e) => {
      const t = target(e);
      if (!t) return;
      // A modified click on the fallback link does what it does on any link
      // (a new tab or window, a download).
      if (
        (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) &&
        t.closest("a.panzoom-link[href]")
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      const r = t.getBoundingClientRect();
      const frac = (v) => Math.min(1, Math.max(0, v));
      // A click from the mouse or a tap counts one or more clicks in
      // `detail`; one made from the keyboard or a script, none, and has no
      // clicked spot: a strip opens at its start, as with Enter or Space.
      open(
        t,
        e.detail > 0 && r.width && r.height
          ? {
              fx: frac((e.clientX - r.left) / r.width),
              fy: frac((e.clientY - r.top) / r.height),
            }
          : null,
        e.detail > 0,
      );
    },
    true,
  );

  // Enter or Space on a focused marked image opens it, like a button.
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = target(e);
    if (!t) return;
    e.preventDefault();
    // Not a key still held from closing the viewer.
    if (!e.repeat) open(t);
  });

  // Make marked images reachable with Tab and announced as buttons. An
  // image in an `a.panzoom-link` is reached through the link (one Tab stop).
  // Each image is set up once (`data-panzoom-attached`), so a later scan
  // or a second copy of this script leaves it alone.
  function makeFocusable(root) {
    root = root || document;
    const found = Array.prototype.slice.call(root.querySelectorAll(SELECTOR));
    if (root.matches?.(SELECTOR)) found.unshift(root);
    found.forEach((img) => {
      if (img.dataset.panzoomAttached || !opens(img)) return;
      img.dataset.panzoomAttached = "true";
      const el = img.closest("a.panzoom-link") || img;
      el.tabIndex = 0;
      el.setAttribute("role", "button");
      el.setAttribute("aria-haspopup", "dialog");
      el.setAttribute(
        "aria-label",
        `${img.alt ? `${img.alt}: ` : ""}open in zoom viewer`,
      );
    });
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      makeFocusable();
      openAtLoad();
    });
  } else {
    makeFocusable();
    openAtLoad();
  }

  // Slides open it once they are ready: the first slide change would close
  // the viewer.
  function openAtLoad() {
    const deck = isSlides() && window.Reveal;
    if (deck && !deck.isReady?.())
      deck.on("ready", () => setTimeout(openLinked, 0));
    else openLinked();
  }
  // A link followed on the page it leads to. An entry of the viewer's own is
  // the popstate listener's.
  window.addEventListener("hashchange", () => {
    if (!history.state?.panzoom) openLinked();
  });

  function isOpen() {
    return !!overlay && overlay.classList.contains("open");
  }

  // For scripts on the page.
  //
  // open(img, { opener, onClose }) opens any <img> in the viewer, marked or
  // not, and returns whether it did. Called from a mouse click or a tap, it
  // shows the hint line of a clicked image. Called any other way, it shows
  // the hint line for Enter. Focus returns to `opener` (default: the focused
  // element) when the viewer closes, and `onClose` is then called, however
  // it closed.
  //
  // close() closes the viewer, if it is open.
  //
  // observe(root, { match }) watches `root` (default: the body) for images
  // added after the page loaded, and makes the marked ones reachable with
  // Tab, as those of the page are. `match`, a selector or a function of an
  // <img>, marks the images it accepts first (`.nopanzoom` ones excepted).
  // Returns { scan, disconnect }: scan() looks through `root` now,
  // disconnect() stops watching.
  //
  // The viewer also sends a `panzoomopen` event when it opens and a
  // `panzoomclose` event when it closes, from the image it opened from (see
  // announce()). Stepping through a gallery sends neither.
  window.QuartoPanzoom = {
    open: (el, o) => {
      o = o || {};
      if (!(el instanceof HTMLImageElement) || overlay?.contains(el))
        return false;
      // Opened over an open viewer: that one is done, and focus still
      // returns to where it was before either opened.
      const was = isOpen() ? returnFocus : null;
      // The click this call came from, if any: one from the mouse or a tap
      // counts its clicks in `detail`, one from the keyboard none (see the
      // click listener above).
      const ev = window.event;
      // The viewer it replaces sends its close event, then calls its onClose.
      if (isOpen() && openedFrom && openedFrom !== el) {
        announce("panzoomclose", openedFrom);
        openedFrom = null;
      }
      closed();
      open(el, null, ev instanceof MouseEvent && ev.detail > 0);
      returnFocus = o.opener || was || returnFocus;
      onClose = typeof o.onClose === "function" ? o.onClose : null;
      return true;
    },
    close: () => {
      if (isOpen()) close();
    },
    observe: (root, o) => {
      root = root || document.body;
      let match = o && typeof o === "object" ? o.match : undefined,
        queued = false;
      function accepts(img) {
        return typeof match === "function" ? match(img) : img.matches(match);
      }
      function scan() {
        queued = false;
        if (match) {
          root
            .querySelectorAll("img:not(.panzoom):not(.nopanzoom)")
            .forEach((img) => {
              if (!overlay?.contains(img) && accepts(img))
                img.classList.add("panzoom");
            });
        }
        makeFocusable(root);
      }
      // One scan for all the changes of a task.
      const observer = new MutationObserver(() => {
        if (queued) return;
        queued = true;
        queueMicrotask(scan);
      });
      observer.observe(root, { childList: true, subtree: true });
      scan();
      return {
        scan: scan,
        disconnect: () => {
          observer.disconnect();
        },
      };
    },
  };
})();
