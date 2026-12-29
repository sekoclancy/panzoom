-- Reads the options of a code cell, for panzoom.lua and
-- panzoom-descriptions.lua, which must read a description the same way.

-- What a value that starts with each of these ends with.
local CLOSING = { ['"'] = '"', ["["] = "]", ["{"] = "}" }

-- Reads the `#| panzoom: { ... }` attribute. It looks like JSON, but
-- knitr/Quarto (1.9) write string values unescaped: a description with a
-- quote or a backslash (`$\theta$`) is invalid JSON, or decodes to the
-- wrong text (`\t` becomes a tab). So split it at the `,"key":`
-- boundaries ourselves and keep strings exactly as written.
--
-- A description can itself contain `, "key":` (JSON-like text, say). Quarto
-- writes its own boundaries with no space after the comma, and a string
-- value ends in a quote, so a boundary counts only as `,"key":` straight
-- after a complete value: one that ends in the quote or bracket it starts
-- with. Only a description containing `","key":` exactly (in a list,
-- `],"key":`) is still split there.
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
    local closing = CLOSING[raw:sub(1, 1)]
    local complete = raw ~= "" and (closing == nil or (#raw >= 2 and raw:sub(-1) == closing))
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

-- TeX commands that start with n. In math, `\n` and one of these is the
-- command, and any other `\n` a line break.
local TEX_N = {}
for name in ([[nabla natural ncong ne nearrow neg negthickspace negthinspace
  neq newcommand newline nexists ngeq ngeqq ngeqslant ngtr ni nLeftarrow
  nleftarrow nLeftrightarrow nleftrightarrow nleq nleqq nleqslant nless nmid
  nobreakspace nolimits nonumber normalsize not notag notin notni nparallel
  nprec npreceq nRightarrow nrightarrow nshortmid nshortparallel nsim
  nsubseteq nsubseteqq nsucc nsucceq nsupseteq nsupseteqq ntriangleleft
  ntrianglelefteq ntriangleright ntrianglerighteq nu nVDash nVdash nvDash
  nvdash nwarrow]]):gmatch("%a+") do
  TEX_N[name] = true
end

-- Whether math has a line break, written `\n`, at `pos`.
local function breaks_at(text, pos)
  local word = text:match("^\\(n%a*)", pos)
  return word ~= nil and not TEX_N[word]
end

-- The last character of the math that `delim` (`$` or `$$`) opens at `i`, or
-- nil if it is just a dollar sign. Pandoc's rules for `$...$`: no space or
-- line break inside next to either `$`, no digit after it, and no blank line.
local function math_end(text, i, delim)
  local pos, inline = i + #delim, delim == "$"
  local space = false
  if inline and (text:find("^%s", pos) or breaks_at(text, pos)) then return nil end
  while pos <= #text do
    if text:sub(pos, pos + #delim - 1) == delim and not (inline and (space or text:find("^%d", pos + 1))) then
      return pos + #delim - 1
    end
    if breaks_at(text, pos) then
      if inline and text:find("^%s*\\n", pos + 2) and breaks_at(text, text:find("\\", pos + 2, true)) then return nil end
      space = true
      pos = pos + 2
    else
      space = text:find("^%s", pos) ~= nil
      pos = pos + (text:sub(pos, pos) == "\\" and 2 or 1)
    end
  end
  return nil
end

-- Turns `\n` into line breaks in math. Several in a row become one: Jupyter
-- doubles them, and math can't have a blank line.
local function math_line_breaks(math)
  local out, i = {}, 1
  while i <= #math do
    if breaks_at(math, i) then
      if out[#out] ~= "\n" then table.insert(out, "\n") end
      i = i + 2
    else
      local n = math:sub(i, i) == "\\" and 2 or 1
      table.insert(out, math:sub(i, i + n - 1))
      i = i + n
    end
  end
  return table.concat(out)
end

-- A line break in an option's string (a YAML `|` block) arrives as the
-- two characters `\n`: knitr and Jupyter write it JSON-escaped, and Pandoc,
-- which unescapes the quotes and backslashes, leaves `\n` alone. Read as
-- markdown, `\nEach` would be a LaTeX command and vanish, so turn `\n`
-- back into a line break. In math, `\nabla` or `\neq` is TeX (see TEX_N);
-- outside it, `\n...` could only be a command HTML drops anyway.
local function line_breaks(text)
  if not text:find("\\n") then return text end
  local out, i = {}, 1
  while i <= #text do
    local c = text:sub(i, i)
    if c == "\\" then
      -- Another escape is kept whole (so `\$` isn't a math delimiter).
      table.insert(out, text:sub(i + 1, i + 1) == "n" and "\n" or text:sub(i, i + 1))
      i = i + 2
    elseif c == "$" then
      local delim = text:sub(i, i + 1) == "$$" and "$$" or "$"
      local stop = math_end(text, i, delim)
      table.insert(out, stop and math_line_breaks(text:sub(i, stop)) or delim)
      i = (stop or i + #delim - 1) + 1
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
-- Quarto writes no space around the comma, so `"yes", "no"` in an item stays;
-- one containing `","` exactly is split there.
local function string_list(raw)
  local body = raw:match("^%[%s*(.-)%s*%]$")
  if body == nil then return nil end
  if body == "" then return {} end
  if #body < 2 or body:sub(1, 1) ~= '"' or body:sub(-1) ~= '"' then return nil end
  local items, pos = {}, 2
  while true do
    local s, e = body:find('","', pos, true)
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
