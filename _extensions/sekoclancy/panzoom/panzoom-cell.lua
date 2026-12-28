-- Reads the options of a code cell, for panzoom.lua and
-- panzoom-descriptions.lua, which must read a description the same way.

-- Reads the `#| panzoom: { ... }` attribute. It looks like JSON, but
-- knitr/Quarto (1.9) write string values unescaped: a description with a
-- quote or a backslash (`$\theta$`) is invalid JSON, or decodes to the
-- wrong text (`\t` becomes a tab). So split it at the `,"key":`
-- boundaries ourselves and keep strings exactly as written.
--
-- A description can itself contain `, "key":` (JSON-like text, say). Quarto
-- writes its own boundaries with no space after the comma, and a string
-- value ends in a quote, so a boundary counts only as `,"key":` straight
-- after a complete value: a closing quote if the value is a string. Only
-- a description containing `","key":` exactly is still split there.
-- Returns the values, their text as written, and the keys in order.
local function parse_options(value)
  local body = value:match("^%s*{(.*)}%s*$")
  if body == nil then return {}, {}, {} end
  local starts = {}
  local first_s, first_e, first_key = body:find('^%s*"([%w_%-]+)"%s*:')
  if first_s == nil then return {}, {}, {} end
  table.insert(starts, { s = first_s, e = first_e, key = first_key })
  local pos = first_e + 1
  while true do
    local s, e, key = body:find(',"([%w_%-]+)":', pos)
    if s == nil then break end
    local current = starts[#starts]
    local raw = body:sub(current.e + 1, s - 1):gsub("^%s+", "")
    local complete = raw ~= "" and (raw:sub(1, 1) ~= '"' or (#raw >= 2 and raw:sub(-1) == '"'))
    if complete then
      table.insert(starts, { s = s + 1, e = e, key = key })
    end
    pos = s + 1
  end
  local cfg, raws, order = {}, {}, {}
  for i, k in ipairs(starts) do
    local stop = starts[i + 1] and starts[i + 1].s - 1 or #body
    local raw = body:sub(k.e + 1, stop):gsub("^%s+", ""):gsub("[%s,]+$", "")
    raws[k.key] = raw
    table.insert(order, k.key)
    if raw:sub(1, 1) == '"' and raw:sub(-1) == '"' and #raw >= 2 then
      cfg[k.key] = raw:sub(2, -2)
    elseif raw == "true" or raw == "false" then
      cfg[k.key] = raw == "true"
    elseif tonumber(raw) ~= nil then
      cfg[k.key] = tonumber(raw)
    else
      cfg[k.key] = raw
    end
  end
  return cfg, raws, order
end

-- A line break in an option's string (a YAML `|` block) arrives as the
-- two characters `\n`: knitr and Jupyter write it JSON-escaped, and Pandoc,
-- which unescapes the quotes and backslashes, leaves `\n` alone. Read as
-- markdown, `\nEach` would be a LaTeX command and vanish, so turn `\n`
-- back into a line break. Not inside `$...$` or `$$...$$`, where `\nabla`
-- or `\neq` is TeX; outside math, `\n...` could only be a command HTML
-- drops anyway.
local function line_breaks(text)
  if not text:find("\\n") then return text end
  local out, i, inside = {}, 1, nil
  while i <= #text do
    local c = text:sub(i, i)
    if c == "\\" then
      if text:sub(i + 1, i + 1) == "n" and not inside then
        table.insert(out, "\n")
      else
        -- An escape, kept whole (so `\$` isn't a math delimiter).
        table.insert(out, text:sub(i, i + 1))
      end
      i = i + 2
    elseif c == "$" then
      local d = text:sub(i, i + 1) == "$$" and "$$" or "$"
      if inside == nil then inside = d elseif inside == d then inside = nil end
      table.insert(out, d)
      i = i + #d
    else
      table.insert(out, c)
      i = i + 1
    end
  end
  return table.concat(out)
end

-- Jupyter passes a nested cell option in an attribute of its own,
-- `quarto-private-N = {"key":"panzoom","value":{...}}`, where knitr writes
-- `panzoom = {...}`; the value has the same unescaped strings (see
-- parse_options). Returns the attribute's name and the value's text, or nil.
local function jupyter_option(el, key)
  for k, v in pairs(el.attributes) do
    if k:match("^quarto%-private%-") then
      local value = v:match('^%s*{%s*"key"%s*:%s*"' .. key:gsub("%-", "%%-") .. '"%s*,%s*"value"%s*:%s*(.-)%s*}%s*$')
      if value then return k, value end
    end
  end
  return nil
end

-- The items of a list of strings written in a cell (`["a","b"]`, the
-- strings unescaped as in parse_options), or nil if an item isn't a string.
-- An item containing `","` exactly is split there.
local function string_list(raw)
  local body = raw:match("^%[%s*(.-)%s*%]$")
  if body == nil then return nil end
  if body == "" then return {} end
  if #body < 2 or body:sub(1, 1) ~= '"' or body:sub(-1) ~= '"' then return nil end
  local items, pos = {}, 2
  while true do
    local s, e = body:find('"%s*,%s*"', pos)
    if s == nil then break end
    table.insert(items, body:sub(pos, s - 1))
    pos = e + 1
  end
  table.insert(items, body:sub(pos, -2))
  return items
end

return {
  parse_options = parse_options,
  line_breaks = line_breaks,
  jupyter_option = jupyter_option,
  string_list = string_list,
}
