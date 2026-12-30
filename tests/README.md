# Tests

Scripts that open the rendered pages in headless Chrome, click each image, and
check the viewer. They save a screenshot of each step for a person to look at;
nothing is compared pixel by pixel.

## Quick start

Set up a clone as in [Setup](../CONTRIBUTING.md#setup) in CONTRIBUTING.md, then,
from the repo root, once:

```bash
quarto install chrome-headless-shell --no-prompt
(cd tests && npm install)
```

Render, then run the tests from `tests/`:

```bash
quarto render
cd tests && npm run all
```

  | Command                | Checks                                                                                                                                                                                                          |
  | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `npm test`             | The front page and the example pages (A–T): the viewer per image, zoom, pan, keys, galleries, captions                                                                                                          |
  | `npm run touch`        | The viewer on an emulated phone: tap, pinch, drag, swipe                                                                                                                                                        |
  | `npm run mobile-nav`   | The site's menus on an emulated phone: the sidebar's last link and every navbar Examples item can be reached and tapped                                                                                         |
  | `npm run loading`      | Slow and failed images: loading message, late arrivals, error message                                                                                                                                           |
  | `npm run nojs`         | Every page with JavaScript off: each marked image links to its file                                                                                                                                             |
  | `npm run contrast`     | Text contrast on the page, in the viewer, and in the list of all controls, in light and dark mode, and that the viewer follows the theme                                                                        |
  | `npm run lightbox`     | Caption text, band colors, and backdrop the same as lightbox, light and dark                                                                                                                                    |
  | `npm run a11y`         | axe-core at WCAG 2.2 AAA plus best practices, on panzoom's own markup in each page and on the open viewer, light and dark. Results axe can't decide are listed ("needs review") and don't fail it               |
  | `npm run axe-site`     | Quarto's axe report on every page of the site, light and dark, and alt text that repeats the caption; fails on anything not in its list of exceptions. For a release: needs `quarto render --profile axe` first |
  | `npm run standalone`   | Renders and checks the pages outside the site (self-contained, math, `panzoom:` forms, other formats)                                                                                                           |
  | `npm run offline`      | The standalone and site pages with no network                                                                                                                                                                   |
  | `npm run bench`        | Weight and speed against the last run saved (`bench:save` adds one to [bench/runs.csv](bench/runs.csv)), and beside timmywil/panzoom alone, lightbox and no viewer                                              |
  | `npm run options`      | Misspelled and wrong options: each mistake reported, as Quarto words it, and the render stopped; descriptions that look like options come through whole                                                         |
  | `npm run descriptions` | Descriptions in a cell's options, without a render: TeX commands, line breaks, quotes and random text in a description come through whole                                                                       |
  | `npm run coverage`     | Which code the suites run, on a copy of the last commit: adds a row to [coverage/runs.csv](coverage/runs.csv), and lists the functions with uncovered lines. Not part of `npm run all`                          |
  | `npm run everywhere`   | Test options in every place they can be set (header, R and Python cells, images, divs), with plain, awkward and wrong values; prints a table of what is covered                                                 |
  | `npm run suggest`      | "Did you mean …?" for a misspelled option, key or button: the same suggestions as the installed Quarto's own code                                                                                               |
  | `npm run api`          | `window.QuartoPanzoom`: `open`, `onClose` on each way of closing, `observe`; the `panzoomopen` and `panzoomclose` events; the hint after the button on the front page; printing with the viewer open            |
  | `npm run share`        | Share links: each opens its image in a new tab; the address while stepping, after closing, and on a reload; the copy button; slides                                                                             |
  | `npm run view`         | Links to a zoomed, panned, turned or flipped image: each way to change the view, then its link in a new tab and in windows of other sizes; the short link after a reset; the box shown if copying fails         |
  | `npm run zoom`         | Smooth zoom: keys, buttons, double-click, and wheel glide in a straight line in about 200 ms, fast steps add up, a press ends the glide, none with reduced motion                                               |
  | `npm run keys`         | Keys, buttons and focus: reset after the caption is hidden or shown, buttons at their limit, held keys, + and -, Caps Lock                                                                                      |
  | `npm run lazy`         | Lazy images: which marked images load late, each with its place kept at the right size, far ones not fetched, and none on slides, the dashboard, or self-contained pages                                        |
  | `npm run panel`        | The list of all controls: how it opens and closes, each row, its keys, focus, the rest of the viewer meanwhile, its place for each toolbar place, axe in light and dark                                         |
  | `npm run gallery`      | The gallery panel: how it opens and closes, picking an image, its keys, focus, names, and size; Home and End; axe on the viewer, light and dark                                                                 |
  | `npm run rotate`       | Rotate and flip: which way, the fit and pan limits on its side, zooming at the pointer, a turn while zoomed in, reset, the next image, the keys and rows                                                        |
  | `npm run box`          | Shift+drag: the boxed part fills the space at each view, turned and flipped, max-zoom, a box partly or wholly off the image, a tiny one, Esc; no pan, no other image, no close; reset                           |
  | `npm run toolbar`      | `toolbar-buttons`: the buttons and dividers for several lists, the ? button always there, rotate and flip buttons, every button on a phone at each toolbar place                                                |
  | `npm run formats`      | The Formats pages: revealjs slides alone and in the U frame, and the dashboard (V)                                                                                                                              |
  | `npm run order`        | The order of `#\|` options in every `.qmd`: `panzoom` first, the alt text and captions last; pages with markdown examples list `show-source.lua` first, at `pre-ast`                                            |
  | `npm run all`          | Every suite above, except `axe-site`, `offline`, `bench`, and `demo`, a few at a time (below); every suite runs, and a summary lists each one's result                                                          |

`npm run all` runs 2 suites at a time, longest first; set `JOBS` for more.
`WORKERS` is how many Chromes a suite that shares out its work may use at once:
`npm test` (by default more on a machine with more cores, up to 16), and
`npm run a11y` and `npm run axe-site` (2). On a big machine:

```bash
JOBS=8 WORKERS=32 npm run all
WORKERS=32 npm test
```

`zoom` and `lazy` run last, by themselves: other suites can throw off what they
measure. `nojs` waits for `standalone`, whose pages it reads. Each suite's
output is printed whole when it ends.

Each prints one line per page and exits with an error if a check fails. The
tests read `docs/`, so render again after changing the extension or a page. To
check one page:

```bash
quarto render examples/d-selecting-r.qmd                 # from the repo root
node browser.mjs ../docs/examples/d-selecting-r.html     # from tests/
```

Quarto's own axe check (Quarto 1.10 or later) shows each page's violations at
WCAG 2.2 AAA plus best practices on the page itself. It renders into
`_site-axe/`, not `docs/`, and never sees the open viewer:

```bash
quarto render --profile axe    # then, with caddy run, open /axe/
```

`npm run axe-site` reads those reports and fails on any violation it doesn't
name as an exception.

## Setup

  | Need                                                                           | For                         | Install                                            |
  | ------------------------------------------------------------------------------ | --------------------------- | -------------------------------------------------- |
  | [Quarto](https://quarto.org) 1.9.36 or later                                   | Rendering                   |                                                    |
  | R 4.6 and [rv](https://github.com/A2-ai/rv)                                    | The R pages                 | `rv sync` ([Setup](../CONTRIBUTING.md#setup))      |
  | Python 3.14 venv                                                               | Pages J–M, Q, and T         | `uv sync` ([Setup](../CONTRIBUTING.md#setup))      |
  | [Node.js](https://nodejs.org) 22.12 or later                                   | The scripts                 |                                                    |
  | Chrome Headless Shell (about 115 MB)                                           | The browser the tests drive | `quarto install chrome-headless-shell --no-prompt` |
  | Puppeteer (`puppeteer-core`, pinned in [package-lock.json](package-lock.json)) | Controlling Chrome          | `cd tests && npm install`                          |

Set `CHROME=/path/to/chrome` to use another Chrome or Chromium.

## Example pages

The example pages are in [examples/](../examples/), rendered with the site and
published at <https://sekoclancy.github.io/panzoom/>. Each page starts with a
note on the expected result.

A–D render the same cases four ways: A with lightbox alone, B with marked images
and lightbox for the rest, C with panzoom on every figure (`match: auto`), and D
with marked images and no lightbox. J and K do the same for Jupyter: lightbox
alone, and `panzoom: true`.

The site also shows the viewer in two other formats, in [formats/](../formats/):
revealjs slides in a frame (U) and a dashboard (V).

Pages that need a YAML header or output of their own can't be part of the site.
Those in [standalone/](standalone/) render as plain documents
(`npm run standalone`). Those in [options/](options/) check option errors, and
most hold mistakes that stop the render (`npm run options`). The comment at the
top of [standalone.mjs](standalone.mjs) and of [options.mjs](options.mjs) lists
their pages.

## Checks

`npm test` ([browser.mjs](browser.mjs)) clicks every image, records the result
(**panzoom**, **glightbox**, **navigation** for a link, or **nothing**), and
runs the checks below. Each shows in the page's summary line as `... ok`, or in
capitals when it fails. Attributes on a case's heading set its expected results,
as in `## Title {expect-fit="height"}`.

  | Summary                                       | Assumptions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
  | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `options ok`                                  | The viewer opened matches `expect-open` (one value, or one per image); and `expect-caption="none"`, `expect-hint`, `expect-hint-row` (the Hint line row of the list of controls), `expect-max-zoom`, `expect-format="svg"`, `expect-class` and `expect-no-class` (a class the viewer must have, or must not), `expect-overlay` and `expect-band` (backdrop and caption band colors), `expect-desc-position` (where the caption shows, in panzoom or lightbox), `expect-toolbar` (where the toolbar shows, or `none`), `expect-toolbar-colors` (the toolbar's background, a focused button's, and its icon), and `expect-fade="none"` (the toolbar still shows after 3.6 s with no input) where set; on a case, a `;` list gives these one value per image |
  | `fit ok`                                      | The opening view matches `expect-fit` (`contain`, `height`, `width`), in a 1280 × 900 window and four others (1440 × 780, 1920 × 950, 1920 × 1080, 2560 × 1300); `expect-zoom-out` says whether it can zoom out further                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
  | `real size ok`                                | `expect-scale="1"`: a small image opens at its own size                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
  | `zoom anchor ok`, `fast zoom ok`              | Wheel zoom keeps the point under the cursor within 3 px, also with several steps in one frame                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
  | `containment ok`                              | Arrow keys and drags stop at a collage's ends; an image shown whole doesn't move                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
  | `focal point ok`                              | A strip clicked on the page opens at that spot; `0` returns there; from the keyboard it starts at its end                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
  | `shift-scroll ok`                             | Shift+scroll pans the way `shift-scroll` says (`x`, `none`, `zoomed-x`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
  | `alt-scroll ok`                               | Alt+scroll pans the way `alt-scroll` says (`y`, `none`, `zoomed-y`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
  | `gallery ok`                                  | ←/→, the buttons, and a swipe step through a gallery; zoomed in, → pans instead; PageUp/PageDown don't change image; no wrap without `loop`; focus stays in the viewer at the last image                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
  | `style steps ok`                              | Stepped through with the buttons, each image of an `expect-steps` gallery shows its own caption and styling, none kept from the image before it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
  | `back ok`                                     | Back closes the viewer and stays on the page; Esc leaves no history entry; Forward doesn't reopen; Back closes a gallery; a caption link is followed, and Back returns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
  | `large galleries ok`                          | In a gallery of wide or tall figures, → pans and the next button switches; a wide figure stops clear of the buttons, a held → stops at its end, and → at the end switches                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
  | `toolbar ok`                                  | The toolbar stays on the screen, clear of the other controls and the caption band, its buttons zoom and reset, the caption button toggles the caption, the hint button opens the list of controls, and a focused button shows its name in a tooltip                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
  | `caption clear ok`                            | An image that fits the screen stays clear of the caption band, on whichever side it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
  | `anchors ok`                                  | `expect-anchors`: each labeled figure keeps its id and its number ("Figure N"), holds an image panzoom marked, and a cross-reference on the page links to it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
  | `descriptions ok`, `references ok`, `math ok` | Descriptions show; citations and cross-references are resolved and their links work, and a case marked `expect-references` shows at least one; math is typeset wherever the page's is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
  | `links ok`                                    | Every link to a spot on the site (`#id`, on the page or another) has an element with that id: section references and links to cases                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
  | `show-source ok`                              | Each `show-source` and `source` block in the `.qmd` is shown on the rendered page, in order, with the same text                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
  | `panel scroll ok`                             | A caption or description marked `expect-scroll` (page G) is reached with Tab and scrolled by the arrows, Page Up/Down, Home, End, and Space, without moving the image or the page. At phone width (390 px) it still scrolls, stays within its height cap and on the screen, and the hint stays clear of it                                                                                                                                                                                                                                                                                                                                                                                                                                                |
  | `short panels ok`                             | Only a panel marked `expect-scroll` scrolls. Short captions and descriptions don't                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
  | `gallery hint ok`                             | In a 768 px window, the first image of an `expect-steps` gallery shows its hint line on at most two lines                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
  | `hint keys ok`                                | The hint line names the key for the list of all controls, unless it is switched off                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
  | `backdrop ok`                                 | Every image is shown on an opaque backdrop                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
  | `isolation ok`                                | Keys pressed in the viewer don't reach the page behind it (Ctrl+key and function keys do), and a widget at z-index 10000 stays underneath                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
  | `keyboard ok`                                 | Tab reaches the image, Enter or Space opens it, zoomed in the arrows pan both ways, Tab stays in the viewer, Esc closes, focus returns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
  | `page still ok`                               | Opening the viewer doesn't shift the page behind it where scrollbars take up room                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

A console error, a page error, or a failed request for one of the page's own
files fails the page, unless `KNOWN_ERRORS` or `KNOWN_FAILED_REQUESTS` in
browser.mjs lists it as expected (from Quarto or a math library, with the
reason). Requests to other sites are counted, and their failures reported, but
don't fail the run. Each page gets a folder in `results/` with `report.md`, a
screenshot per click (`cNN-M.png`: image M of case NN), and `results.json`.

For example, the summary line for page B:

```
b-mixed-r: 19 images, {"panzoom":13,"glightbox":4,"navigation":1,"nothing":1}, 0 console errors, isolation ok, keyboard ok, gallery ok, back ok, fit n/a, links ok, backdrop ok, caption clear ok, hint keys ok, fast zoom ok, zoom anchor ok, options ok, descriptions ok, references ok, math ok (page: typeset), 13 external requests, containment ok, short panels ok, page still ok -> results/b-mixed-r/report.md
```

the first row of its `report.md` (the Classes and Wrapper columns left out):

  | Case            | Img | Opened      | Details                                                                                                                                                                                                                   | Zoom× | Anchor px | Drag px | Reset | Esc | Bg click |
  | --------------- | --- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | --------- | ------- | ----- | --- | -------- |
  | 1. Single image | 1   | **panzoom** | caption: Sunset at Chilmark Beach, Martha’s Vineyard.; 1 / 1; 2400×1364 px, shown 861×489, on rgb(255, 255, 255); opens: contain; description: Chilmark has some of the best beaches. credit: Chilmark Beach; hint hidden | 4.48  | 100       | 170     | yes   | yes | yes      |

and its screenshot, `c01-1.png`:

![The viewer open on case 1 of page B: the beach photo over the dimmed page,
with its caption and description below.](images/example-screenshot.jpg)

A few cases open nothing on purpose: Opt out a cell on A–D (`lightbox: false`),
Image in a link on A (Quarto drops the link around a captioned image), Inline
image on A and C (inline images aren't automatic), and every unmarked image on D.

## Other suites

  | Suite                | Opens                                                                                                                                                 | Fails when                                                                                                                                                                                                                                                 |
  | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `npm run touch`      | B and F on an emulated phone (390 × 844)                                                                                                              | Tap, pinch, one-finger pan, double-tap, swipe, or tap outside misbehaves, a pinch with one finger on the background closes the viewer, or a caption set beside the image doesn't show below it                                                             |
  | `npm run mobile-nav` | A on two emulated phones (390 × 664 and 375 × 560)                                                                                                    | The sidebar doesn't end at the screen bottom, a swipe doesn't reach its last link or a tap doesn't open it, the page behind scrolls, or an Examples menu item is off screen or doesn't open                                                                |
  | `npm run loading`    | B and H, served with chosen images held back or refused                                                                                               | A slow image shows no "Loading image" or doesn't fit, a late one changes the viewer after it closed or moved on, a failed one shows no error or blocks Esc and focus return, or a `full-size` file loads with the page or has no fallback                  |
  | `npm run nojs`       | Every page, JavaScript off                                                                                                                            | A marked image doesn't link to its own file (or its `full-size` one, or to the link the author gave it), the link fails, or an image is linked with `panzoom: false`. Dead links on self-contained pages are reported, not failed                          |
  | `npm run contrast`   | Every page, light and dark                                                                                                                            | Text on the page or in the viewer is under 4.5:1 (3:1 for large text), or the caption band doesn't take the page colors (`theme ok`, except on N and O). Text over images, math, the navbar, and the footer aren't measured                                |
  | `npm run lightbox`   | Case 3 on A and D, light and dark                                                                                                                     | The backdrop, band colors, or caption and description text (font, size, weight, line height, color) differ from lightbox. Layout isn't compared                                                                                                            |
  | `npm run offline`    | The standalone pages rendered with no network, then every page with outside requests blocked (Linux only)                                             | Any `npm test` check fails. Math stays raw TeX                                                                                                                                                                                                             |
  | `npm run bench`      | [bench/panzoom.qmd](bench/panzoom.qmd), rendered and measured; the same page with timmywil/panzoom alone, lightbox and no viewer, for comparison only | The viewer's files are over the size limit in [bench.mjs](bench.mjs), the page is over 5% heavier than in the last run of [bench/runs.csv](bench/runs.csv), or a time is 1.5 times as long and over 10 ms longer (30 ms for page load and a 4× slowed CPU) |

To check a self-contained file rendered online:
`node standalone.mjs && node browser.mjs --offline standalone/self-contained*.html`.

After an intended change, or on another machine or Quarto version, run
`npm run bench:save` and commit `bench/runs.csv`. `--no-render` skips the
renders, and `--rounds N` changes their number.

## Other Quarto versions

Every Quarto release since 1.4 is on PyPI as `quarto-cli`.
[tools/quarto-version.sh](../tools/quarto-version.sh) renders the site with one
of them in a copy of the repo, so `docs/` and `_freeze/` keep the usual build,
and runs `npm test`, `options`, `standalone`, and `nojs` there:

```bash
tools/quarto-version.sh 1.9.36    # from the repo root
```

  | Quarto                                                | Result                                                                            |
  | ----------------------------------------------------- | --------------------------------------------------------------------------------- |
  | 1.9.36, 1.9.38, 1.10.19, 1.11.9, 1.12.4 (pre-release) | All pass                                                                          |
  | 1.8.27                                                | Quarto stops with an error: it doesn't accept `at:` on the filter of an extension |

## Demo

`npm run demo` ([demo.mjs](demo.mjs)) records
[images/demo.gif](../images/demo.gif) for the README, and demo.mp4 with its
poster for the front page, from the rendered front page. Run it again after
changing `index.qmd` or the viewer, then commit the three files. It needs
ffmpeg, from `uv sync --group demo` or `FFMPEG=/path/to/ffmpeg`. A later plain
`uv sync` removes it again.

## Adding a case

Add a `## Title` section with any `expect-*` attributes, and an id (`{#sec-…}`)
if another page links to it, then render and run the tests. On A–D, add it to
all four pages: A without panzoom markers, B and D with them, C with A's markup.
Keep the title short, since the code shown below it carries the details.

### Markdown cases

Code cells show their own code, but Quarto has no way to show markdown source.
Write a markdown case once, as a `show-source` code block:

````markdown
```show-source
![Aquinnah](../../images/mv-1.jpg){#fig-md-a .panzoom}
```
````

[_filters/show-source.lua](../_filters/show-source.lua) keeps the block on the
page and renders its markdown right below it. Readers see the exact source of
the image they click, and that source can't drift from the case the tests check,
as a hand-made copy could. The filter belongs to the example site, not to the
panzoom extension.

List it first under `filters:` in the YAML header, at `pre-ast`:

```yaml
---
filters:
  - path: ../../_filters/show-source.lua
    at: pre-ast
  - panzoom
---
```

`pre-ast` runs it before Quarto builds figures and cross-references, so the
rendered markdown behaves as if it were written on the page. As an ordinary
filter it runs too late, so subfigure cross-references don't resolve and a
linked image keeps a link Quarto would otherwise drop.

Markdown around a code cell, such as a `.panzoom` div holding an R cell, can't
use it, because the cell runs before the filter does. Those examples show their
source in a `source` block next to a copy.

## Checking by hand

Run `quarto render`, then `caddy run` from the repo root, which serves `docs/`
on port 4242 (or `$CADDYPORT`); the front page links to the example pages.
Opening the files in `docs/` directly doesn't work, since browsers block
Quarto's module script on `file://`.

The scripts can't judge zoom smoothness on a wheel or a trackpad, touch on real
phones and tablets (iOS Safari especially), the sharpness of zoomed images, or
appearance in general. Only Chrome is tested, but desktop Firefox has been
checked by hand. Headless Chrome counts as a device without hover, so CSS that
checks `(hover: hover)` or `(pointer: fine)` treats it as a touch device.

On a phone (iOS Safari first) and in desktop Safari, open the live demo and
pages B, G, and I:

  | Check                                                                            | Where                               | Expected                                                    |
  | -------------------------------------------------------------------------------- | ----------------------------------- | ----------------------------------------------------------- |
  | Tap                                                                              | any marked image                    | the viewer opens                                            |
  | Pinch and drag                                                                   | page B, Grouped cells               | zooms toward the fingers, pans, stays on screen             |
  | Pinch with a finger on the background                                            | page B, Grouped cells               | the viewer stays open                                       |
  | Double-tap                                                                       | an image at its opening view        | zooms in 2 times at the spot                                |
  | Double-tap                                                                       | a zoomed image                      | back to the opening view                                    |
  | Swipe                                                                            | page B, Markdown subfigures         | the next image                                              |
  | Scroll a long description                                                        | page G, Long description            | it scrolls; the image and page don't move                   |
  | Rotate the phone, or resize the window                                           | any open image                      | refits; a long caption still scrolls                        |
  | Close                                                                            | the × button, or tap the background | closes; the page is where it was                            |
  | Tab, Enter, and Esc (desktop Safari, with "Press Tab to highlight each item" on) | page G, Long description            | Tab reaches the description; Esc returns focus to the image |
  | Wide figure                                                                      | page H                              | opens at screen height and pans sideways                    |

## Troubleshooting

- **Console errors about CORS or `file://`**: the page was opened as a file. Use
  `caddy run` or the test scripts, which serve it over HTTP.
- **`Failed to launch the browser process`**: the scripts can't find Chrome. Run
  `quarto install chrome-headless-shell --no-prompt`, or set `CHROME=`.
- **`... is not a file inside ...`**: the scripts only check rendered pages in
  this repo. Render first, and pass paths like
  `../docs/examples/d-selecting-r.html`.

## Credits

Cases 1, 2, and 9–11 on A–D come from the example document of
[quarto-ext/lightbox](https://github.com/quarto-ext/lightbox) (MIT, © Posit
Software) and Quarto's lightbox docs. The photos in [../images/](../images/) are
quarto-ext/lightbox's, from Unsplash under the [Unsplash
license](https://unsplash.com/license): [Chilmark
Beach](https://unsplash.com/photos/VBDJGOMCwps),
[Aquinnah](https://unsplash.com/photos/2iQnDPLIXwU), [Gingerbread
House](https://unsplash.com/photos/HQEtvlNzUyA), [Edgartown
Light](https://unsplash.com/photos/f59MyOfLpi8), [Edgartown
Sailboat](https://unsplash.com/photos/IiLiz7XpQpI).
