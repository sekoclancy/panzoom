-- show-source: shows a markdown example's source and renders it below.
--
-- A code block marked `show-source` stays on the page as a markdown code
-- block, followed by its text parsed as markdown, so each example is written
-- once:
--
--   ```show-source
--   ![A photo](photo.jpg){.panzoom}
--   ```
--
-- A block marked `source` is only shown, the same way, for markdown that can't
-- be rendered from its source: a code cell (it runs before any filter), or a
-- shortcode shown escaped next to its use.
--
-- The marker is the one word after the fence, not a class next to
-- `markdown`: q2 rejects ```markdown {.show-source}, and panache
-- rewrites ```{.markdown .show-source} back to it.
--
-- Run it before Quarto reads the page's structure, so the parsed blocks
-- become figures, cross-references, lightbox, and panzoom images like
-- markdown written directly on the page:
--
--   filters:
--     - path: ../../_filters/show-source.lua
--       at: pre-ast
--
-- Options go in `#|` lines at the top of the block, as in a code cell. They
-- change how the source is shown, with the meaning quarto gives them on a
-- cell, and are left out of both the shown source and the rendered markdown:
--
--   ```show-source
--   #| code-overflow: scroll
--   ![A photo](photo.jpg){.panzoom}
--   ```
--
--   code-fold           true, false, or show: fold the source behind a summary
--   code-summary        the summary text of a folded source
--   code-overflow       wrap or scroll (default: the code-overflow of the page)
--   code-line-numbers   true or false: number the lines of the source
--   lst-label           an id that starts with lst-, for @lst-... references
--   lst-cap             the caption of the source, as "Listing N: ..."
--                       (needs lst-label)
--
-- An unknown option or value stops the render.

local MARKERS = { ["show-source"] = true, ["source"] = true }

-- Each option: checks its value, returning what it should be when it is
-- wrong, and changes the shown block.
local OPTIONS = {
  ["code-fold"] = function(shown, value)
    if value ~= "true" and value ~= "false" and value ~= "show" then
      return "true, false, or show"
    end
    shown.attributes["code-fold"] = value
  end,
  ["code-summary"] = function(shown, value)
    if value == "" then
      return "some text"
    end
    shown.attributes["code-summary"] = value
  end,
  ["code-overflow"] = function(shown, value)
    if value ~= "wrap" and value ~= "scroll" then
      return "wrap or scroll"
    end
    shown.classes:insert("code-overflow-" .. value)
  end,
  ["code-line-numbers"] = function(shown, value)
    if value ~= "true" and value ~= "false" then
      return "true or false"
    end
    shown.attributes["code-line-numbers"] = value
  end,
  ["lst-label"] = function(shown, value)
    if not value:match("^lst%-[%w%-_]+$") then
      return "an id that starts with lst-"
    end
    shown.identifier = value
  end,
  ["lst-cap"] = function(shown, value)
    if value == "" then
      return "some text"
    end
    shown.attributes["lst-cap"] = value
  end,
}

-- Splits the `#|` lines off the top of a block: its options, in order, as
-- { key, value }, and the rest of its text.
local function split_options(text)
  local options = {}
  while text:match("^#|") do
    local line, rest = text:match("^([^\n]*)\n?(.*)$")
    local key, value = line:match("^#|%s*([%w%-]+):%s*(.-)%s*$")
    if not key then
      error("show-source: not an option line: " .. line)
    end
    value = value:gsub('^"(.*)"$', "%1"):gsub("^'(.*)'$", "%1")
    table.insert(options, { key = key, value = value })
    text = rest
  end
  return options, text
end

-- Applies the options to the shown block. An unknown option or a wrong
-- value stops the render.
local function apply_options(shown, options)
  for _, option in ipairs(options) do
    local apply = OPTIONS[option.key]
    if not apply then
      error("show-source: unknown option: " .. option.key)
    end
    local want = apply(shown, option.value)
    if want then
      error("show-source: " .. option.key .. " should be " .. want .. ", not: " .. option.value)
    end
  end
  if shown.attributes["lst-cap"] and shown.identifier == "" then
    error("show-source: lst-cap needs an lst-label")
  end
end

function CodeBlock(el)
  local marker = el.classes[1]
  if not MARKERS[marker] then
    return nil
  end
  local options, text = split_options(el.text)
  local shown = el:clone()
  shown.text = text
  shown.classes[1] = "markdown"
  -- Shown like a code cell's code, so cell styling reaches it too.
  shown.classes:insert("cell-code")
  -- A markdown example: the themes wrap it flush left, unlike code.
  shown.classes:insert("markdown-example")
  if marker == "source" then
    -- Quarto leaves shortcodes in cell code alone, escaped ones too: show
    -- {{{< lipsum 4 >}}} as the shortcode it stands for.
    shown.text = shown.text:gsub("{{{<", "{{<"):gsub(">}}}", ">}}")
  end
  apply_options(shown, options)
  local blocks = pandoc.List({ pandoc.Div({ shown }, pandoc.Attr("", { "cell" })) })
  if marker == "show-source" then
    blocks:extend(pandoc.read(text, "markdown").blocks)
  end
  return blocks
end
