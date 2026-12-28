-- Reads the markdown of every `description`, on an image or a code cell, into
-- a hidden div after the top-level block it is in. Quarto runs this filter
-- before those of the page (`at: pre-ast` in _extension.yml), so they all find
-- the text of descriptions, wherever panzoom is in the list. panzoom.lua then
-- takes the divs of the images it opens, and removes the others.

if not quarto.doc.is_format("html:js") then return {} end

local cell = dofile(quarto.utils.resolve_path("panzoom-cell.lua"))

-- The descriptions of a cell, in order.
local function cell_descriptions(div)
  local value = div.attributes["panzoom"]
  if value == nil then
    local _
    _, value = cell.jupyter_option(div, "panzoom")
  end
  if value == nil or value:sub(1, 1) ~= "{" then return {} end
  local cfg, raws = cell.parse_options(value)
  local raw = raws["description"]
  if raw == nil then return {} end
  local texts = raw:sub(1, 1) == "[" and cell.string_list(raw) or { cfg["description"] }
  local out = {}
  for _, text in ipairs(texts) do
    if type(text) == "string" then table.insert(out, cell.line_breaks(text)) end
  end
  return out
end

return {
  {
    Pandoc = function(doc)
      local blocks = pandoc.Blocks({})
      for _, block in ipairs(doc.blocks) do
        blocks:insert(block)
        local texts = {}
        pandoc.Blocks({ block }):walk({
          traverse = "topdown",
          Div = function(div)
            for _, text in ipairs(cell_descriptions(div)) do table.insert(texts, text) end
          end,
          Image = function(img) table.insert(texts, img.attributes["description"]) end,
        })
        for _, text in ipairs(texts) do
          if text ~= "" then
            blocks:insert(pandoc.Div(pandoc.read(text, "markdown").blocks,
              pandoc.Attr("", {}, { ["data-panzoom-early"] = text })))
          end
        end
      end
      doc.blocks = blocks
      return doc
    end,
  },
}
