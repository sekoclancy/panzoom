/*
  Reads the markdown examples of a .qmd: its code blocks marked
  `show-source` or `source` (_filters/show-source.lua). Used by order.mjs
  and browser.mjs.
*/

const OPEN = /^(`{3,})[ \t]*(show-source|source)\s*$/;
const FENCE = /^(`{3,})/;

// The marked blocks of `text`, in order: { marker, line, text }, `line`
// counted from 1, and `text` as the reader sees it on the page: without
// its `#|` option lines, a ```{{r}} fence shown as ```{r}, as quarto shows
// it in any code block, and for `source`, `{{{<` and `>}}}` as `{{<` and
// `>}}`. A marker in another code block is that block's content, not a
// block of its own.
export function markerBlocks(text) {
  const lines = text.split("\n");
  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(FENCE);
    if (!m) continue;
    const fence = m[1];
    const open = lines[i].match(OPEN);
    const start = i;
    const body = [];
    while (++i < lines.length) {
      const close = lines[i].match(/^(`{3,})\s*$/);
      if (close && close[1].length >= fence.length) break;
      body.push(lines[i]);
    }
    if (!open) continue;
    // Options (`#|` lines at the top) are left out of the shown source.
    while (body[0]?.startsWith("#|")) body.shift();
    let shown = body.join("\n").replace(/^(`{3,})\{\{([^{}]+)\}\}/gm, "$1{$2}");
    if (open[2] === "source")
      shown = shown.replaceAll("{{{<", "{{<").replaceAll(">}}}", ">}}");
    blocks.push({ marker: open[2], line: start + 1, text: shown });
  }
  return blocks;
}

// Fences that name a marker as a class (```{.markdown .show-source},
// ```markdown {.source}): show-source.lua only sees the marker as the one
// word after the fence. Returns the line numbers, counted from 1.
export function markerClasses(text) {
  return text
    .split("\n")
    .map((l, i) =>
      /^`{3,}.*\{[^}]*\.(show-source|source)\b/.test(l) ? i + 1 : 0,
    )
    .filter(Boolean);
}
