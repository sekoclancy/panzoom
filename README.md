# panzoom

> [!WARNING]
> This extension is experimental and not guaranteed to work. Its behavior may
> change without notice.

A [Quarto](https://quarto.org) extension that opens figures in a full-screen
viewer, built on [Panzoom](https://github.com/timmywil/panzoom) and inspired by
the built-in Quarto
[lightbox](https://quarto.org/docs/output-formats/html-lightbox-figures.html).
Rotating, flipping, the floating toolbar, and smooth zooming follow
[OpenSeadragon](https://openseadragon.github.io).

**Live demo:** <https://sekoclancy.github.io/panzoom/>

![Opening a gallery image, zooming with the wheel, dragging, resetting with a
double-click, turning the image from the list of all controls, stepping to the
next image, and zooming in on a wide figure and panning it right, down, left,
and up with Ctrl/Cmd+arrow keys.](images/demo.gif)

## Installation

You can install this extension using the Quarto CLI (Quarto >=1.8.27):

```bash
quarto add sekoclancy/panzoom
```

This will install the extension under the `_extensions` subdirectory. If you're
using version control, you will want to check in this directory.

## Usage

Open every figure in the viewer, for one document in its YAML header, or for a
whole project in `_quarto.yml`:

```yaml
---
filters:
  - panzoom
panzoom: true
---
```

Or leave out `panzoom: true` and select images one at a time:

````markdown
```{r}
#| panzoom: true

plot(pressure)
```

![A photo.](photo.jpg){.panzoom}
````

Scroll, pinch, or double-click to zoom, drag to pan, and press Esc to close.
[Controls](https://sekoclancy.github.io/panzoom/controls.html) lists every
mouse, touch, and keyboard control.

## Options

Options go under `panzoom:` in the YAML header, or under `#| panzoom:` for one
cell:

```yaml
panzoom:
  max-zoom: 8
  loop: true
  toolbar: top
  desc-position: right
```

````markdown
```{r}
#| panzoom:
#|   group: pressure
#|   description: "Pressure rises with temperature."

plot(pressure)
plot(pressure, log = "y")
```
````

The [reference](https://sekoclancy.github.io/panzoom/reference.html) lists every
option, key, and color.

## Features

- Zoom toward the pointer in steps up to `max-zoom`, on any screen
- A toolbar to zoom, reset, show the caption or the hint, and go full screen
- [Captions and
  descriptions](https://sekoclancy.github.io/panzoom/examples/g-captions-r.html)
  with math, citations, and cross-references
- [Galleries](https://sekoclancy.github.io/panzoom/examples/f-cell-options-r.html)
  from groups, subfigures, and layouts
- [Wide and tall
  figures](https://sekoclancy.github.io/panzoom/examples/h-wide-and-tall-r.html)
  open readable, at the spot clicked
- [R](https://sekoclancy.github.io/panzoom/examples/c-global-r.html) and
  [Python](https://sekoclancy.github.io/panzoom/examples/k-global-python.html)
  code cells, markdown images, and
  [divs](https://sekoclancy.github.io/panzoom/examples/p-divs-r.html)
- [revealjs
  slides](https://sekoclancy.github.io/panzoom/formats/u-revealjs-r.html) and
  [dashboards](https://sekoclancy.github.io/panzoom/formats/v-dashboard-r.html)
- [Colors](https://sekoclancy.github.io/panzoom/examples/n-color-options-r.html)
  and [CSS](https://sekoclancy.github.io/panzoom/examples/o-css-r.html) for a
  page or a single image
- Keyboard access, and [self-contained
  documents](https://sekoclancy.github.io/panzoom/reference.html#self-contained-documents)
  that work offline

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). 2026
