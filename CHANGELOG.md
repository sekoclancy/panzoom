## Unreleased

### Added

- A copied link opens the image with the same zoom, position, rotation, and
  flip. Pressing `0` resets all of them. A double-click resets only the zoom and
  position.
- Clicking the counter of a gallery, or pressing `g`, shows all its images with
  their captions. Click one to open it. `keys: gallery` changes the key. The
  `--panzoom-gallery-*` CSS variables change its colors and sizes.
- Home and End show the first and last image of a gallery.
- The next and previous images of a gallery load early, so stepping to them is
  quicker.

### Fixed

- With `toolbar: none`, a double-tap or double-click on a zoomed image also
  undoes rotation and flip. A touch screen had no other way to do it.
- The image can be dragged, pinched, and zoomed with Shift+drag while "Link
  copied" shows over it.
- The page no longer jumps when some photos with EXIF orientation data load.

## 0.8.0

### Added

- A hint button in the toolbar hides or shows the hint line. On a phone, it is
  in the toolbar only if `toolbar-buttons` includes `hint`.
- Shift+drag with the mouse zooms to the box you draw.

### Changed

- The tooltips of the caption and hint buttons say "Hide" or "Show", depending
  on whether the caption or hint line is showing.
- "Did you mean …?" follows Quarto's rule for misspelled options. It guesses
  less often for short names and more often for changes of case or hyphens.
- The list of all controls is at most half as tall as the viewer and scrolls
  under its title. On a phone, the image moves into the space above the list.
- The list of all controls leaves out "Copy link" and "Full screen" when they
  are already in the toolbar.
- The hint line mentions the `?` key only when there is no toolbar. It has more
  space above it.

### Fixed

- On a phone, "Link copied" and other messages show over the list of all
  controls.
- A lone `$` no longer drops words from a cell's `description` over several
  lines.
- An equation in a cell's `description` is allowed to span multiple lines.
- Quoted words with a comma between them no longer stop the render in a list of
  descriptions.
- A number in a list of descriptions is reported as an error.
- Options in the page's header keep `--` and straight quotes. Before,
  `var(--my-color)` had no effect as a color.
- The error for a wrong value suggests `true` or `false` only for options that
  allow them.
- Hiding or showing the caption or the hint line no longer moves a zoomed image
  sideways to the middle.

## 0.7.0

### Added

- The list of all controls shows how far the image is rotated.

### Changed

- panzoom needs Quarto 1.9.36 or later.
- The `0` key and the reset button also undo rotations and flips. A double-click
  still goes back to the opening view without undoing them. The button is now
  named "Reset view".
- The key for "Rotate left" is shown as Shift+r, not Shift+R.

### Fixed

- A filter listed before panzoom, such as highlight-text, now changes the text
  of descriptions too, not only of captions.
- Code annotations work on a cell with a panzoom description.
- A cell option named `order` is reported as unknown, as others are, instead of
  stopping the render with a Lua error.
- `.nopanzoom` on a labeled figure works inside a `.panzoom` div.
- An image with a link and a caption keeps its link inside a `.panzoom` div or
  cell when lightbox is on.
- A description that is only a number is reported as an error, not left out
  without a word. Put it in quotes to show it.
- The `group` of a `.panzoom` div, callout, or tabset works inside another
  `.panzoom` div.
- Reset and zooming out fit the image to its space after the caption or hint
  line was hidden or shown while zoomed.
- A button that reaches its limit keeps the focus. Enter pressed once more no
  longer resets the zoom, or goes back an image.
- A key held down does its action once: Enter on the close button no longer
  opens the viewer again. Holding a key still pans, zooms, scrolls, and changes
  images.
- The + and - keys zoom around the middle of the space for the image, as the
  buttons do, not around the middle of the window.
- Letter keys work with Caps Lock on.
- An image fits the space above a caption whose math or font loads late.
- Links in the caption and description have the color of the slide theme on
  revealjs slides, and are readable on a dark one.
- The gallery counter is clear of a toolbar at the top left when the caption is
  at the top.
- The focus ring of a toolbar button has the outline set with
  `--panzoom-toolbar-outline`, so it shows on a light image with bare icons.
- The image no longer follows the mouse with no button down after the browser
  missed its release.

## 0.6.1

### Added

- `.panzoom` works in the braces of a callout or a tabset, as in
  `{.callout-note .panzoom}`, with a `group` too. So does `.nopanzoom`.
- A file with every option at its default, `_panzoom.yml`, in the extension
  folder. A copy of it, named under `metadata-files:` in `_quarto.yml`, sets the
  options for a whole project.
- A CSS variable for the size of the toolbar buttons, `--panzoom-toolbar-size`.
- A page for all controls on the website.

### Changed

- The `?` or `/` key opens the list of all controls, and the `h` key hides or
  shows the hint line again, as before 0.6.0. Under `keys`, `help` is the list
  and `hint` the hint line. A page that set `hint` to change the key of the list
  now sets `help`.
- The list of all controls covers the toolbar and caption where the window is
  too short for it, is taller on a phone, and has a shadow at an edge with more
  of the list past it.

### Fixed

- The toolbar buttons in revealjs slides, and on other pages without Bootstrap,
  were half their size.
- `panzoom:` with all its options in comments no longer stops the render.

## 0.6.0

### Added

- A list of all controls, with their keys. The ? button in the toolbar or the
  `h` key opens it, and each control in it works with a click or a tap.
- Rotate and flip the image, with the `r`, `R`, and `f` keys or in the list of
  all controls. The `keys` option can change the keys (`rotate-right`,
  `rotate-left`, `flip`).
- A document option, `toolbar-buttons`, for the buttons in the toolbar, such as
  `[zoom, reset, rotate, help]`. Controls left out stay in the list of all
  controls. The ? button is always shown.
- A full screen button in the toolbar. Esc leaves full screen, and closes the
  viewer when pressed again. Browsers without full screen for pages, such as
  Safari on an iPhone, don't show the button.
- A "Copy link" button in the toolbar. The link opens the page with this image
  in the viewer, at its place in its gallery. The address of the page follows
  the image while the viewer is open.
- An image option, `full-size`, for a larger file. The page shows the small
  image, and the viewer opens the larger one.
- The tooltip of a toolbar button names its key, such as "Zoom in (+)".
- CSS variables for the look of the toolbar: `--panzoom-toolbar-radius`,
  `--panzoom-toolbar-group-bg`, `--panzoom-toolbar-gap`,
  `--panzoom-toolbar-divider`, `--panzoom-toolbar-hover-bg`, and
  `--panzoom-toolbar-tooltip-bg`.

### Changed

- The `h` key and the ? button open the list of all controls. They no longer
  hide the hint line; "Hint line" in the list does. `hint: false` removes the
  line and keeps the button.
- The hint line is shorter: how to zoom, pan, and close, and the key for the
  list of all controls.
- The toolbar floats over the image and takes no space from it, so the image is
  centered in the open area. It can cover a corner of an image that fills the
  screen, until it fades out.
- Each group of toolbar buttons has a dark see-through background, in place of
  the outline around each icon. For the bare icons of 0.5.0, set
  `--panzoom-toolbar-group-bg: transparent` and
  `--panzoom-toolbar-outline: rgba(0, 0, 0, 0.8)`. A page that sets
  `--panzoom-toolbar-bg` may want the first of these too.
- On a narrow screen, a toolbar with more buttons than fit has a second row.
- Zooming with the keys, the toolbar, a double-click, or a mouse wheel, and
  resetting the zoom, glides to the new view instead of jumping. With "reduce
  motion" set on the device, it still jumps.
- Images that open in the viewer load as the reader gets near them (`loading` is
  `lazy`), so a page with many plots opens faster. The page keeps their place
  until then. The first image, SVG and WebP images, and images from other
  websites load with the page, as before. So does an image with
  `loading="eager"`.

## 0.5.0

### Added

- A toolbar with zoom out, zoom in, and reset buttons. The image opens clear of
  it.
- A toolbar position option, `toolbar`. It puts the toolbar in another corner,
  at the top or bottom center, or removes it (`none`), for a document, a cell,
  or an image.
- Toolbar color CSS variables, `--panzoom-toolbar-bg` and
  `--panzoom-toolbar-fg`.
- A thin dark outline on each toolbar icon, so the icons show on light and dark
  images. `--panzoom-toolbar-outline` sets its color.
- A toolbar fade after 3 seconds with no input. Any input brings the toolbar
  back. `--panzoom-toolbar-fade-delay` sets the delay, and `none` turns the fade
  off.
- A caption button in the toolbar. It hides or shows the caption and
  description.
- A hint button in the toolbar. It hides or shows the hint line. With
  `hint: false` there is no hint button.
- Each toolbar button shows its name in a tooltip on hover and keyboard focus.
- On a touch screen, the toolbar buttons are 44 px square.

### Changed

- A double-click or double-tap at the opening view zooms in 2 times at that
  spot, so a touch screen can zoom without a pinch. Once zoomed or panned, it
  goes back to the opening view, as before. The hint line says "double-click to
  zoom".
- The close, previous, and next buttons show SVG icons in place of the ×, ‹, and
  › characters, so they look the same in every font.
- The close, previous, and next buttons are a few pixels larger at the default
  font size.
- A viewer opened by a tap shows the hint line, naming the touch gestures.

## 0.4.0

### Added

- `panzoomopen` and `panzoomclose` events, sent when the viewer opens and
  closes.

### Changed

- In a gallery, the hint line ends with "← → for other images", in place of
  "previous/next buttons for other images".

### Fixed

- A `.nopanzoom` div leaves out every image inside it, including images marked
  `.panzoom` and images in a `.panzoom` div around it. The class used to work
  only on images.
- A viewer opened by `QuartoPanzoom.open()` shows the hint line for how it was
  opened: the mouse controls after a click, none after a tap, and the keys after
  Enter or Space. It used to name the keys every time.
- `QuartoPanzoom.open()` opens an unmarked image in a group on its own. It used
  to open the first marked image of the group in its place, or fail with an
  error when no marked image shared the group.
- In revealjs the viewer closes when speaker view changes the slide. This works
  in the main window and in the slide panes of speaker view. The viewer used to
  stay open over the next slide.
- With one zoom key switched off, the keyboard hint says which way the other
  zooms: "+ to zoom in" or "- to zoom out". It used to say "- to zoom".

## 0.3.2

No changes to viewer behavior.

### Changed

- panzoom.js and the test scripts are linted and formatted with Biome, and prek
  runs the checks before each commit (see CONTRIBUTING.md).

### Fixed

- `QuartoPanzoom.observe()` ignores options that aren't an object: a string such
  as `"img"` used to throw.

## 0.3.1

### Changed

- Opened from the keyboard, the hint line names the keys for zooming, panning,
  and resetting ("+ and - to zoom", "Ctrl+arrows to pan", "0 to reset") in place
  of the mouse actions.
- `match`, `loop`, or `keys` in a cell stops the render with a note to set it in
  the YAML header, not a guess at another option.
- The bundled panzoom license file has been renamed to LICENSE.

### Fixed

- The hint line in the viewer meets 7:1 contrast on a white page (80% of the
  text color, was 70%).
- In a frame put in full screen by the page around it, such as slides with a
  Full screen button, leaving full screen closes the viewer too, and the viewer
  adds no history entry.
- Back or Forward in full screen closes the viewer. It used to stay open while
  the page under it moved, such as to another revealjs slide.

## 0.3.0

### Added

- A `panzoom-version` shortcode, which prints the installed version.
- A swipe up or down closes the viewer: 65 px with a mouse, 30% of the screen
  height with a finger, to match the behavior of lightbox.

### Changed

- Swipes on an image that fits the screen work like in lightbox. The image
  follows the swipe, and a swipe switches images from 40 px with a mouse (more
  than 30 px with a finger), not 50 px. A mouse swipes from the image only, so a
  drag on the background no longer switches images. A swipe stops at the first
  and last image even with `loop`, and only the buttons and arrow keys wrap.

### Fixed

- Captions in the viewer use the slide font in revealjs, and a sans-serif font
  on pages without a theme, not the browser default serif.
- In full screen (revealjs `f`), Escape closes the viewer along with full
  screen, and opening the viewer no longer leaves full screen in Firefox.
- An image zoomed to just under the screen size pans when dragged, not swipes to
  the next image.
- Dragging an image past its end no longer shakes it.
- Zooming out to the whole image no longer snaps on the last step, and the image
  stays inside the margins on the way.
- A held scroll or arrow key into the end of an image bounces once, then holds
  the image at the end. Before, the image hung past the end until the scroll
  stopped.

## 0.2.1

### Fixed

- The viewer files go to `panzoom-<version>/` under `site_libs/`, so browsers
  load the new files after an upgrade. 0.2.0 still used `panzoom-0.1.0/`.

## 0.2.0

### Changed

- Left and Right always change the gallery image. Ctrl/Cmd+arrow pans, in any
  direction, while the image is larger than the screen. In 0.1.0 the bare arrow
  keys panned an image larger than the screen.

### Added

- `window.QuartoPanzoom`, a JavaScript API: `open()` and `close()` for the
  viewer, and `observe()` for images added after the page loads.
- `description` under `#| panzoom:` takes a list, one description per plot of
  the cell.
- CSS variables for each control: `--panzoom-close-*`, `--panzoom-nav-*`,
  `--panzoom-counter-*`, `--panzoom-status-*`, and `--panzoom-hint-fg`.
  `--panzoom-button-bg` and `--panzoom-button-fg` stay as the shared default.
- System colors (`Canvas`, `CanvasText`, `LinkText`, `Highlight`) as the last
  fallback, for pages without the Quarto or Bootstrap variables and for forced
  colors.

### Fixed

- A double-tap on a touch screen goes back to the opening view.
- On touch screens, a tap near the top-right corner of a labeled figure opens
  the image, not the figure anchor link.
- Closing the viewer on a page reached through a `#anchor` link keeps the scroll
  position.
- Stepping to another gallery image no longer keeps the clicked spot of the
  first one.
- Printing with the viewer open prints the page.
- Hint text can be selected and copied.
