-- Reads the markdown of every `description`, on an image or a code cell, into
-- a hidden div after the top-level block it is in. Quarto runs this filter
-- before those of the page (`at: pre-ast` in _extension.yml), so they all find
-- the text of descriptions, wherever panzoom is in the list. panzoom.lua then
-- takes the divs of the images it opens, and removes the others. It also puts
-- the options of each cell back as Quarto wrote them (see panzoom-cell.lua).

if not quarto.doc.is_format("html:js") then return {} end

local cell = dofile(quarto.utils.resolve_path("panzoom-cell.lua"))

-- The options of the cells, as Quarto wrote them.
local function read_input()
  local text = {}
  for _, name in ipairs(PANDOC_STATE.input_files) do
    local file = io.open(name, "rb")
    if file then
      table.insert(text, file:read("a"))
      file:close()
    end
  end
  return cell.originals(table.concat(text, "\n"))
end

-- The descriptions in a cell's options, in order.
local function cell_descriptions(json)
  local cfg, raws = cell.parse_options(json)
  local raw = raws and raws["description"]
  if raw == nil then return {} end
  local out = {}
  for _, text in ipairs(raw:sub(1, 1) == "[" and cell.string_list(raw) or { cfg["description"] }) do
    if type(text) == "string" then table.insert(out, cell.description(text)) end
  end
  return out
end

return {
  {
    Pandoc = function(doc)
      local blocks = pandoc.Blocks({})
      local found = read_input()
      for _, block in ipairs(doc.blocks) do
        local texts = {}
        blocks:extend(pandoc.Blocks({ block }):walk({
          traverse = "topdown",
          Div = function(div)
            local value = cell.take_option(div, found)
            if value == nil then return nil end
            div.attributes[cell.OPTIONS] = value
            if value:sub(1, 1) == "{" then
              for _, text in ipairs(cell_descriptions(value)) do table.insert(texts, text) end
            end
            return div
          end,
          Image = function(img) table.insert(texts, img.attributes["description"]) end,
        }))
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
