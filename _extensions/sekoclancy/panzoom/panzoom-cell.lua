-- Reads the options of a code cell, for panzoom-descriptions.lua and
-- panzoom.lua.
--
-- Quarto writes the options into its markdown as JSON, in an attribute of the
-- cell. Pandoc then unescapes the attribute, though not all of it: `\\` becomes
-- `\`, and `\n` stays. So the TeX command `\nu` and a line break before a `u`,
-- `\\nu` and `\nu` in the JSON, look the same to a filter. originals() finds the
-- JSON as Quarto wrote it. panzoom-descriptions.lua, which runs first, puts it
-- back on the cell, in the attribute OPTIONS.
local OPTIONS = "data-panzoom-options"

-- Jupyter passes a nested cell option in an attribute of its own,
-- `quarto-private-N = {"key":"panzoom","value":{...}}`, where knitr writes
-- `panzoom = {...}`. Returns the attribute's name and the value's text, or nil.
local function private_value(text, key)
  return text:match('^%s*{%s*"key"%s*:%s*"' .. key:gsub("%-", "%%-") .. '"%s*,%s*"value"%s*:%s*(.-)%s*}%s*$')
end
local function jupyter_option(el, key)
  for k, v in pairs(el.attributes) do
    if k:match("^quarto%-private%-") then
      local value = private_value(v, key)
      if value then return k, value end
    end
  end
  return nil
end

-- The value of a text of JSON, or nil if it isn't valid.
local function decode(text)
  local ok, value = pcall(pandoc.json.decode, text, false)
  if ok then return value end
  return nil
end

-- The options of the cells in `markdown`, Quarto's input for Pandoc, in page
-- order: their JSON (`json`), and as a filter sees it (`seen`).
local function originals(markdown)
  local found = {}
  for _, start in ipairs({ "[%s{]panzoom='(){", "[%s{]quarto%-private%-%d+='(){" }) do
    for pos in markdown:gmatch(start) do
      local stop = pos
      while stop <= #markdown and markdown:sub(stop, stop) ~= "'" do
        stop = stop + (markdown:sub(stop, stop) == "\\" and 2 or 1)
      end
      local written = markdown:sub(pos, stop - 1)
      local div = pandoc.read("::: {x='" .. written .. "'}\n:::", "markdown").blocks[1]
      local seen = div and div.attributes and div.attributes.x
      -- `\'` is the attribute's escape, not JSON's.
      local json = written:gsub("\\(.)", function(c) return c == "'" and "'" or "\\" .. c end)
      if seen and start:find("private") then
        seen, json = private_value(seen, "panzoom"), private_value(json, "panzoom")
      end
      if seen and json and decode(json) then table.insert(found, { pos = pos, json = json, seen = seen }) end
    end
  end
  table.sort(found, function(a, b) return a.pos < b.pos end)
  return found
end

-- Takes the `panzoom` option off a cell: "true", "false", JSON for the nested
-- form, or nil. `found` (see originals()) is the options not taken yet. If a
-- cell's aren't there (another filter made or changed it), they stay as they
-- are.
local function take_option(el, found)
  local value = el.attributes[OPTIONS]
  el.attributes[OPTIONS] = nil
  if value then return value end
  local name = "panzoom"
  value = el.attributes[name]
  if value == nil then name, value = jupyter_option(el, name) end
  if value == nil then return nil end
  el.attributes[name] = nil
  if value:sub(1, 1) ~= "{" then return value end
  for i, one in ipairs(found or {}) do
    if one.seen == value then return table.remove(found, i).json end
  end
  return value
end

-- Reads the JSON of a cell's options. Returns the values (a list or map as its
-- text), the text of each, and the keys in order; or nil if it isn't valid.
local function parse_options(json)
  if decode(json) == nil then return nil end
  local cfg, raws, order = {}, {}, {}
  local depth, key, from, pos = 0, nil, nil, 1
  while pos <= #json do
    local c = json:sub(pos, pos)
    if c == '"' then
      local stop = pos + 1
      while stop <= #json and json:sub(stop, stop) ~= '"' do
        stop = stop + (json:sub(stop, stop) == "\\" and 2 or 1)
      end
      if depth == 1 and key == nil then
        key = decode(json:sub(pos, stop))
        from = (json:find(":", stop, true) or stop) + 1
        stop = from - 1
      end
      pos = stop
    elseif c == "{" or c == "[" then
      depth = depth + 1
    elseif c == "}" or c == "]" or c == "," then
      if depth == 1 and key then
        local raw = json:sub(from, pos - 1):match("^%s*(.-)%s*$")
        local value = decode(raw)
        if type(value) == "number" then value = tonumber(raw) end
        if type(value) == "table" or type(value) == "userdata" or value == nil then value = raw end
        cfg[key], raws[key] = value, raw
        table.insert(order, key)
        key = nil
      end
      if c ~= "," then depth = depth - 1 end
    end
    pos = pos + 1
  end
  return cfg, raws, order
end

-- The items of a list of strings, or nil if an item isn't a string.
local function string_list(raw)
  local items = decode(raw)
  if type(items) ~= "table" or raw:sub(1, 1) ~= "[" then return nil end
  for _, item in ipairs(items) do
    if type(item) ~= "string" then return nil end
  end
  return items
end

-- A description's markdown, without blank lines in `$$...$$`, where they end
-- the math: Jupyter doubles each line break of a YAML `|` block.
local function description(text)
  return (text:gsub("%$%$.-%$%$", function(math) return (math:gsub("\n%s*\n", "\n")) end))
end

return {
  OPTIONS = OPTIONS,
  jupyter_option = jupyter_option,
  originals = originals,
  take_option = take_option,
  parse_options = parse_options,
  string_list = string_list,
  description = description,
}
