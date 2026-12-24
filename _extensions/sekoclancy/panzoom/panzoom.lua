-- panzoom: full-screen pan/zoom viewer for figures.
--
-- Images get the viewer when they:
--   * sit inside a code cell with `#| panzoom: true` (or per-cell options,
--     `#| panzoom: { max-zoom: 6, hint: false }`), or inside a `.panzoom`
--     div, including labeled figures and subfigure layouts,
--   * carry the class themselves (`![](x.png){.panzoom}`), or
--   * are block images (figures, or alone in a paragraph) in a document with
--     `panzoom: true` (or `auto`, or `match: auto` in the options map) -- the
--     same images Quarto's `lightbox: true` takes.
-- `.nopanzoom` opts an image or every image in a div out, `#| panzoom:
-- false` a whole cell, and `panzoom: false` the whole document (as
-- `lightbox: false` does).
-- The document setting takes the forms Quarto's `lightbox:` does.
--
-- Cell options (`max-zoom`, `hint`, `caption`, `group`, `fit`,
-- `desc-position`, `toolbar`, and the styling options below) become
-- `data-panzoom-*` attributes on the cell's images; document options
-- (`max-zoom`, `hint`, `caption`, `loop`, `fit`, `desc-position`,
-- `toolbar`, `css-class`, `keys`) go to
-- `window.PANZOOM_OPTIONS`; the document's color options
-- (`backdrop`, `panel-background`, `panel-color`, `link-color`) set the
-- viewer's CSS variables in a <style> rule. The styling options
-- (`css-class` and the colors) also work for one cell, or for one markdown
-- image as attributes (`![](x.png){.panzoom backdrop="black"}`); panzoom.js
-- applies them while that image is shown.
-- Captions and galleries are built in panzoom.js from the rendered page.
-- A description (`description` on an image or cell) becomes a hidden
-- `.panzoom-desc` div after the image's top-level block, which Quarto
-- renders like any text (citations, cross-references, math); the image
-- points to it with `data-panzoom-desc`, and panzoom.js shows a copy.
-- Images inside links are always left
-- alone, so the link keeps working.
--
-- Every marked image also gets `.nolightbox`, so Quarto's built-in GLightbox
-- leaves it alone -- no need for `#| lightbox: false` on the chunk.
--
-- In auto mode, an explicit lightbox request wins: images with `.lightbox`,
-- `.nolightbox`, or inside a cell with `#| lightbox:` options (or
-- `#| lightbox: false`) are left to Quarto. Conversely, a cell marked for
-- panzoom (`#| panzoom:` or `classes: panzoom`) has its `#| lightbox:`
-- options removed, because Quarto would otherwise add `.lightbox` to its
-- images, and that beats `.nolightbox`.

if not quarto.doc.is_format("html:js") then return {} end

local match_auto = false

-- Color options and the CSS variables they set (see panzoom.css).
local COLORS = {
  { "backdrop", "--panzoom-backdrop" },
  { "panel-background", "--panzoom-panel-bg" },
  { "panel-color", "--panzoom-panel-fg" },
  { "link-color", "--panzoom-link" },
}
local IS_COLOR = {}
for _, pair in ipairs(COLORS) do IS_COLOR[pair[1]] = true end

-- British spellings, read as the option they name.
local ALIASES = {
  ["panel-colour"] = "panel-color",
  ["link-colour"] = "link-color",
}

-- `_brand.yml` color roles and the Bootstrap variables Quarto sets from
-- them.
local BRAND_ROLES = {
  ["foreground"] = "--bs-body-color",
  ["background"] = "--bs-body-bg",
  ["link"] = "--bs-link-color",
}
for _, role in ipairs({ "primary", "secondary", "success", "info", "warning", "danger", "light", "dark" }) do
  BRAND_ROLES[role] = "--bs-" .. role
end

-- A color named in the document `_brand.yml` (a palette name or a
-- role) as a CSS variable, so it follows a light and a dark brand: a
-- palette name through the `--brand-<name>` variable Quarto writes for
-- it, a role through the Bootstrap variable. The light value (else the
-- dark one) is the fallback, for a theme without the variable (revealjs,
-- or a brand for one mode only). Anything else is a CSS color, kept as
-- written.
local function brand_color(text)
  if quarto.brand == nil or quarto.brand.get_color_css == nil then return text end
  local found
  for _, mode in ipairs({ "light", "dark" }) do
    if found == nil and quarto.brand.has_mode(mode) then
      found = quarto.brand.get_color_css(mode, text)
    end
  end
  if found == nil then return text end
  local var = BRAND_ROLES[text] or "--brand-" .. text:gsub("[^%w_%-]+", "-")
  return "var(" .. var .. ", " .. found .. ")"
end

-- The color options as CSS declarations (validate_document has already
-- removed values that could end the rule).
local function color_rules(cfg)
  local decls = {}
  for _, pair in ipairs(COLORS) do
    local key, var = pair[1], pair[2]
    if cfg[key] ~= nil then
      table.insert(decls, var .. ": " .. brand_color(pandoc.utils.stringify(cfg[key])) .. ";")
    end
  end
  return decls
end

-- Option checks, worded as Quarto's own YAML validation, which extensions
-- can't add to (Quarto 1.9). Each problem is recorded as it is found and
-- all are reported together at the end, which then stops the render, as
-- Quarto does for a bad `lightbox:` option. A filter only runs after the
-- page's code has run, so the report comes after that.
local problems = {}

local function problem(lines)
  table.insert(problems, lines)
end

-- Edit distance, for "Did you mean ...?".
local function distance(a, b)
  local prev = {}
  for j = 0, #b do prev[j] = j end
  for i = 1, #a do
    local cur = { [0] = i }
    for j = 1, #b do
      local cost = a:sub(i, i) == b:sub(j, j) and 0 or 1
      cur[j] = math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
    end
    prev = cur
  end
  return prev[#b]
end

local function closest(key, known)
  local best, best_d = nil, 3
  for _, k in ipairs(known) do
    local d = distance(key, k)
    if d < best_d then best, best_d = k, d end
  end
  return best
end

-- `document_only`: the key is a document option given in a cell or on an
-- image, so the message says where it goes instead of guessing.
local function unknown_key(key, known, where, document_only)
  local lines = { "property name " .. key .. " is invalid",
    "\u{2139} The error happened in location " .. where .. "." }
  local guess = not document_only and closest(key, known)
  if document_only then
    table.insert(lines, "\u{2139} " .. key .. " applies to the whole document. Set it under panzoom: in the YAML header.")
  elseif guess then
    table.insert(lines, "\u{2139} Did you mean " .. guess .. "?")
  end
  problem(lines)
end

local function bad_value(key, shown, expected, where, text)
  local lines = { 'Field "' .. key .. '" has value ' .. shown .. ", which must instead be " .. expected,
    "\u{2139} The error happened in location " .. where .. "." }
  -- Words YAML 1.1 read as booleans, or a quoted boolean.
  local word = text and text:lower()
  if word == "true" or word == "yes" or word == "on" or word == "false" or word == "no" or word == "off" then
    table.insert(lines, "\u{2139} Quarto uses YAML 1.2, which interprets booleans strictly.")
    local b = (word == "true" or word == "yes" or word == "on") and "true" or "false"
    table.insert(lines, "\u{2139} Try using " .. b .. " instead.")
  end
  problem(lines)
end

-- Renames the British spellings among `keys` to the options they name,
-- in each of `maps` (key -> value) and in `keys` itself. An option given
-- both ways is a problem, and keeps its `-color` value. `where(key)` says
-- where the key is.
local function rename_aliases(maps, keys, where)
  for i = #keys, 1, -1 do
    local key = keys[i]
    local name = ALIASES[key]
    if name ~= nil then
      local both = maps[1][name] ~= nil
      if both then
        problem({ 'Field "' .. key .. '" is the same option as "' .. name .. '", which is also given',
          "\u{2139} The error happened in location " .. where(key) .. "." })
        table.remove(keys, i)
      else
        keys[i] = name
      end
      for _, map in ipairs(maps) do
        if not both then map[name] = map[key] end
        map[key] = nil
      end
    end
  end
end

local function one_of(values)
  local quoted = {}
  for _, v in ipairs(values) do table.insert(quoted, "`" .. v .. "`") end
  return "one of: " .. table.concat(quoted, ", ")
end

local FITS = { "auto", "contain", "height", "width" }
-- Where the caption and description go, as for Quarto's lightbox.
local POSITIONS = { "bottom", "top", "left", "right" }
-- Where the toolbar (zoom, reset, caption, hint) goes: a corner, centered
-- at the bottom or top, or `none`.
local TOOLBARS = {
  "bottom-right", "bottom-left", "bottom", "top-right", "top-left", "top",
  "none",
}
-- The buttons in it (as in panzoom.js), each a name in a list.
local TOOLS = { "zoom", "reset", "rotate", "flip", "caption", "help", "link", "full-screen" }
local BOOLEAN = "`true` or `false`"
-- `hint`: true or `show` (the default), `hide` (starts hidden), or false
-- (no hint line; its key does nothing).
local HINTS = { "show", "hide" }

-- What each option accepts: a check on the value, given as
-- { kind = "boolean" | "number" | "string" | "color" | "enum", values = ... }
-- ("strings": a string, or in a cell a list with one string per plot),
-- for the document's `panzoom:` map and for a cell's `#| panzoom:` map.
local DOCUMENT_OPTIONS = {
  ["match"] = { kind = "enum", values = { "auto" } },
  ["max-zoom"] = { kind = "number" },
  ["hint"] = { kind = "hint" },
  ["caption"] = { kind = "boolean" },
  ["loop"] = { kind = "boolean" },
  ["fit"] = { kind = "enum", values = FITS },
  ["desc-position"] = { kind = "enum", values = POSITIONS },
  ["toolbar"] = { kind = "enum", values = TOOLBARS },
  ["toolbar-buttons"] = { kind = "tools" },
  ["css-class"] = { kind = "string" },
  ["keys"] = { kind = "keys" },
}
for _, pair in ipairs(COLORS) do DOCUMENT_OPTIONS[pair[1]] = { kind = "color" } end
local CELL_OPTIONS = {
  ["max-zoom"] = { kind = "number" },
  ["hint"] = { kind = "hint" },
  ["caption"] = { kind = "boolean" },
  ["group"] = { kind = "string" },
  ["fit"] = { kind = "enum", values = FITS },
  ["desc-position"] = { kind = "enum", values = POSITIONS },
  ["toolbar"] = { kind = "enum", values = TOOLBARS },
  ["description"] = { kind = "strings" },
}
-- Options that style the viewer for one image: a cell option, or an
-- attribute on a markdown image.
local STYLE_OPTIONS = { ["css-class"] = { kind = "string" } }
for _, pair in ipairs(COLORS) do STYLE_OPTIONS[pair[1]] = { kind = "color" } end
for k, spec in pairs(STYLE_OPTIONS) do CELL_OPTIONS[k] = spec end

local function names(options)
  local list = {}
  for k in pairs(options) do table.insert(list, k) end
  table.sort(list)
  return list
end
local STYLE_NAMES = names(STYLE_OPTIONS)

-- Checks one value against its spec. `value` is a Lua boolean, number or
-- string, `text` its text (nil for a list or map), `shown` how to print it.
-- Returns true if the value can be used.
local function check(key, spec, value, text, shown, where)
  local ok, expected
  if spec.kind == "boolean" then
    ok, expected = type(value) == "boolean", BOOLEAN
  elseif spec.kind == "hint" then
    ok, expected = type(value) == "boolean", "`true`, `false`, `show`, or `hide`"
    for _, v in ipairs(HINTS) do
      if text == v then ok = true end
    end
  elseif spec.kind == "number" then
    local n = text and tonumber(text)
    ok, expected = n ~= nil and n > 0, "a number greater than 0"
  elseif spec.kind == "string" then
    ok, expected = text ~= nil and type(value) ~= "boolean", "a string"
  elseif spec.kind == "strings" then
    ok, expected = text ~= nil and type(value) ~= "boolean", "a string or a list of strings"
  elseif spec.kind == "color" then
    ok, expected = text ~= nil and type(value) ~= "boolean" and not text:find("[;{}<]"), "a CSS color"
  else
    ok, expected = false, spec.values[1] == "auto" and #spec.values == 1 and "'auto'" or one_of(spec.values)
    for _, v in ipairs(spec.values) do
      if text == v then ok = true end
    end
  end
  if not ok then bad_value(key, shown, expected, where, type(value) ~= "boolean" and text or nil) end
  return ok
end

-- A metadata value as Lua: a boolean, a number, the text of a string, or nil
-- (a list or a map), and how Quarto would print it.
local function meta_value(v)
  local t = pandoc.utils.type(v)
  if t == "boolean" then return v, tostring(v), tostring(v) end
  -- q2 passes a YAML number as a number; quarto passes its text.
  if t == "number" then return v, tostring(v), tostring(v) end
  if t == "Inlines" or t == "Blocks" or t == "string" then
    local s = pandoc.utils.stringify(v)
    -- A boolean written without quotes arrives as a boolean, so this one was
    -- quoted.
    if s == "true" or s == "false" then return s, s, '"' .. s .. '"' end
    return s, s, s
  end
  if t == "List" then
    local items = {}
    for _, x in ipairs(v) do table.insert(items, pandoc.utils.stringify(x)) end
    return nil, nil, "[" .. table.concat(items, ", ") .. "]"
  end
  return nil, nil, "a map"
end

-- The viewer's actions that `keys:` can rebind, in the order they are
-- reported, and their default keys (as in panzoom.js). Keys are named as in
-- KeyboardEvent.key: one character, or one of NAMED_KEYS.
local ACTIONS = { "caption", "hint", "help", "close", "reset", "zoom-in", "zoom-out", "rotate-right", "rotate-left", "flip" }
local DEFAULT_KEYS = {
  ["caption"] = { "c" },
  ["hint"] = { "h" },
  ["help"] = { "?", "/" },
  ["close"] = { "Escape" },
  ["reset"] = { "0" },
  ["zoom-in"] = { "+", "=" },
  ["zoom-out"] = { "-" },
  ["rotate-right"] = { "r" },
  ["rotate-left"] = { "R" },
  ["flip"] = { "f" },
}
-- Actions added after `keys:` was: their default keys give way to a page
-- that already uses the key for something else (as in panzoom.js).
local YIELDS = { ["help"] = true, ["rotate-right"] = true, ["rotate-left"] = true, ["flip"] = true }
local NAMED_KEYS = { "Escape", "Backspace", "Delete", "Insert" }
-- Keys the viewer keeps for itself: focus, buttons, panning, gallery
-- steps, and scrolling a long caption. (Function keys pass through to the
-- browser.)
local FIXED_KEYS = { "Tab", "Enter", "Space", "ArrowLeft", "ArrowRight", "ArrowUp",
  "ArrowDown", "PageUp", "PageDown", "Home", "End" }
local KEY = "one character, " .. table.concat(NAMED_KEYS, ", ") .. ", a list of these, or `false`"

-- Checks one key of an action; returns true if it can be used.
local function check_key(action, key, where)
  local ok = key ~= "" and not key:find("^%s$") and utf8.len(key) == 1
  for _, k in ipairs(NAMED_KEYS) do
    if key == k then ok = true end
  end
  if ok then return true end
  local lines = { 'Field "' .. action .. '" has value ' .. (key == "" and '""' or key) .. ", which must instead be " .. KEY,
    "\u{2139} The error happened in location " .. where .. "." }
  local fixed = key:find("^F%d%d?$") ~= nil
  for _, k in ipairs(FIXED_KEYS) do
    if key == k then fixed = true end
  end
  if fixed then
    table.insert(lines, "\u{2139} " .. key .. " already has its own use in the viewer.")
  elseif key == "" then
    table.insert(lines, '\u{2139} Markdown read the key as formatting: escape it with a backslash, as in "\\\\>".')
  end
  problem(lines)
  return false
end

-- Checks the document's `keys:` map, and replaces it with the valid
-- bindings, as action -> list of keys, or false for none. A key may serve
-- only one action, counting the defaults of the actions left out.
local function validate_keys(cfg)
  local t = pandoc.utils.type(cfg.keys)
  if t ~= "table" then
    local value, text, shown = meta_value(cfg.keys)
    bad_value("keys", shown, "a map of actions to keys", "panzoom:keys", text)
    cfg.keys = nil
    return
  end
  local keys = {}
  for _, action in ipairs(names(cfg.keys)) do
    local v = cfg.keys[action]
    local where = "panzoom:keys:" .. action
    if DEFAULT_KEYS[action] == nil then
      unknown_key(action, ACTIONS, where)
    elseif v == false then
      keys[action] = false
    elseif v == true then
      bad_value(action, "true", KEY, where)
    else
      local list = pandoc.utils.type(v) == "List" and v or { v }
      local good = {}
      for _, x in ipairs(list) do
        local key = pandoc.utils.stringify(x)
        if check_key(action, key, where) then table.insert(good, key) end
      end
      if #good == #list then keys[action] = good end
    end
  end
  local given = {} -- the keys the page names itself
  for _, list in pairs(keys) do
    for _, key in ipairs(list or {}) do given[key] = true end
  end
  local owner = {}
  for _, action in ipairs(ACTIONS) do
    local list = keys[action]
    if list == nil then list = DEFAULT_KEYS[action] end
    for _, key in ipairs(list or {}) do
      local other = owner[key]
      if keys[action] == nil and YIELDS[action] and given[key] then
        -- The viewer drops this default.
      elseif other then
        local lines = { 'Field "keys" gives the key ' .. key .. " to both " .. other .. " and " .. action,
          "\u{2139} The error happened in location panzoom:keys." }
        for _, a in ipairs({ other, action }) do
          if keys[a] == nil then
            table.insert(lines, "\u{2139} " .. key .. " is the default key of " .. a .. ": give " .. a .. " another key, or `false`.")
          end
        end
        problem(lines)
      else
        owner[key] = action
      end
    end
  end
  cfg.keys = keys
end

-- Checks the document's `toolbar-buttons:` list (or one name), and replaces
-- it with the valid names. The ? button can't go: without a keyboard, it is
-- the only way to the controls left out.
local function validate_tools(cfg)
  local v = cfg["toolbar-buttons"]
  local where = "panzoom:toolbar-buttons"
  local t = pandoc.utils.type(v)
  if t == "table" or t == "boolean" then
    local value, text, shown = meta_value(v)
    bad_value("toolbar-buttons", shown, "a list of " .. one_of(TOOLS), where, text)
    cfg["toolbar-buttons"] = nil
    return
  end
  local good, help = {}, false
  for _, x in ipairs(t == "List" and v or { v }) do
    local name = pandoc.utils.stringify(x)
    local known = false
    for _, k in ipairs(TOOLS) do known = known or k == name end
    if known then
      table.insert(good, name)
      help = help or name == "help"
    else
      local lines = { 'Field "toolbar-buttons" has value ' .. name .. ", which must instead be " .. one_of(TOOLS),
        "\u{2139} The error happened in location " .. where .. "." }
      local guess = closest(name, TOOLS)
      if guess then table.insert(lines, "\u{2139} Did you mean " .. guess .. "?") end
      problem(lines)
      help = true -- one report is enough
    end
  end
  if not help then
    quarto.log.warning("panzoom: toolbar-buttons leaves out `help`, but the ? button is shown anyway: "
      .. "it opens the list of all controls, with the ones left out. Add `help` to the list to stop this warning.")
  end
  cfg["toolbar-buttons"] = good
end

-- Checks the document's `panzoom:` value, and removes the options that
-- fail, so the rest of the filter uses their defaults until the report.
local function validate_document(cfg)
  local t = pandoc.utils.type(cfg)
  if cfg == nil or t == "boolean" then return end
  if t ~= "table" then
    local value, text, shown = meta_value(cfg)
    if text ~= "auto" then
      bad_value("panzoom", shown, "`true`, `false`, `auto` or a map of options", "panzoom", text)
    end
    return
  end
  local known = names(DOCUMENT_OPTIONS)
  -- Pandoc keeps no order for the map's keys: report them sorted.
  local keys = names(cfg)
  rename_aliases({ cfg }, keys, function(key) return "panzoom:" .. key end)
  table.sort(keys)
  for _, key in ipairs(keys) do
    local v = cfg[key]
    local spec = DOCUMENT_OPTIONS[key]
    if spec == nil then
      unknown_key(key, known, "panzoom:" .. key)
      cfg[key] = nil
    elseif spec.kind == "keys" then
      validate_keys(cfg)
    elseif spec.kind == "tools" then
      validate_tools(cfg)
    else
      local value, text, shown = meta_value(v)
      if not check(key, spec, value, text, shown, "panzoom:" .. key) then cfg[key] = nil end
    end
  end
end

-- Where a cell or div is, for the report: a cell's first line of code
-- (Jupyter's cell ids are random), else its id.
local function place(el)
  local code
  pandoc.Blocks({ pandoc.Div(el.content or {}) }):walk({
    CodeBlock = function(c)
      if code == nil then code = c.text:match("^%s*([^\n]*)") end
    end,
  })
  if code and code ~= "" then return "the cell starting `" .. code .. "`" end
  local id = el.identifier or el.attr and el.attr.identifier or ""
  if id ~= "" then return "#" .. id end
  return el.classes and el.classes:includes("cell") and "a code cell" or "a div"
end

-- Checks a cell's (or div's) parsed `#| panzoom:` map, and removes the
-- options that fail. Values come from parse_options: booleans, numbers,
-- quoted strings, or the raw text of anything else.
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

local function validate_cell(cfg, raw, el)
  local known = names(CELL_OPTIONS)
  rename_aliases({ cfg, raw }, raw.order, function(key) return "panzoom:" .. key .. ", in " .. place(el) end)
  for _, key in ipairs(raw.order) do
    local v = cfg[key]
    local where = "panzoom:" .. key .. ", in " .. place(el)
    local spec = CELL_OPTIONS[key]
    if spec == nil then
      unknown_key(key, known, where, DOCUMENT_OPTIONS[key] ~= nil)
      cfg[key] = nil
    else
      local text = tostring(v)
      -- Quotes only where they matter: a quoted boolean or number.
      local quoted = type(v) == "string" and raw[key]:match('^"')
      local shown = (quoted and (text == "true" or text == "false" or tonumber(text))) and raw[key] or text
      local value = v
      -- A list or map written in the cell arrives as raw text.
      local list = nil
      if type(v) == "string" and not raw[key]:match('^"') and raw[key]:match("^[%[{]") then
        value, text = nil, nil
        if spec.kind == "strings" then list = string_list(raw[key]) end
      end
      if list then
        cfg[key] = list
      elseif not check(key, spec, value, text, shown, where) then
        cfg[key] = nil
      end
    end
  end
end

-- Prints every problem, as Quarto prints YAML errors, and stops the render.
-- Quarto 1.11 prints a failed render's stderr a second time, so from 1.11
-- the report goes to stdout, which Quarto shows once.
local function report()
  if #problems == 0 then return nil end
  local out = quarto.version >= pandoc.types.Version("1.11") and io.stdout or io.stderr
  local file = quarto.doc.input_file and pandoc.path.filename(quarto.doc.input_file) or "the document"
  out:write("ERROR: Validation of panzoom options failed.\n")
  for _, lines in ipairs(problems) do
    out:write("ERROR: In file " .. file .. "\n")
    for _, line in ipairs(lines) do out:write(line .. "\n") end
  end
  out:write("ERROR: Render failed due to invalid panzoom options.\n")
  out:flush()
  os.exit(1)
end
-- `panzoom: false`: the filter does nothing at all.
local off = false
-- Descriptions waiting to be placed (see the last filter pass): id -> text.
local descriptions = {}
local n_descriptions = 0

-- The version in _extension.yml, which names the site_libs folder, so a new
-- release does not reuse the cached files of the old one.
local function extension_version()
  local file = io.open(quarto.utils.resolve_path("_extension.yml"), "r")
  local text = file:read("a")
  file:close()
  return text:match("\nversion:%s*([^%s]+)")
end

local function has(classes, name)
  return classes ~= nil and classes:includes(name)
end

-- Records a description's markdown and returns the id of the div it will
-- go in.
local function add_description(text)
  n_descriptions = n_descriptions + 1
  local id = "panzoom-desc-" .. n_descriptions
  descriptions[id] = text
  return id
end

local function mark(img)
  if has(img.classes, "nopanzoom") then return nil end
  -- `description="..."` (as for Quarto's lightbox), shown under the caption.
  local desc = img.attributes["description"]
  if desc ~= nil and desc ~= "" then
    img.attributes["data-panzoom-desc"] = add_description(desc)
    img.attributes["description"] = nil
  end
  -- `desc-position="..."` (as for Quarto's lightbox).
  local pos = img.attributes["desc-position"]
  if pos ~= nil then
    img.attributes["desc-position"] = nil
    if check("desc-position", { kind = "enum", values = POSITIONS }, pos, pos, pos,
        "desc-position, on the image " .. img.src) then
      img.attributes["data-panzoom-desc-position"] = pos
    end
  end
  -- `toolbar="..."` on the image itself: one of TOOLBARS.
  local bar = img.attributes["toolbar"]
  if bar ~= nil then
    img.attributes["toolbar"] = nil
    if check("toolbar", { kind = "enum", values = TOOLBARS }, bar, bar, bar,
        "toolbar, on the image " .. img.src) then
      img.attributes["data-panzoom-toolbar"] = bar
    end
  end
  -- `hint="..."` on the image itself: `true`, `false`, `show`, or `hide`.
  local hint = img.attributes["hint"]
  if hint ~= nil then
    img.attributes["hint"] = nil
    local v = hint == "true" or (hint ~= "false" and hint)
    if check("hint", { kind = "hint" }, v, hint, hint, "hint, on the image " .. img.src) then
      img.attributes["data-panzoom-hint"] = hint
    end
  end
  -- `full-size="..."`: a larger file, which the viewer opens in place of the
  -- one on the page.
  local full = img.attributes["full-size"]
  if full ~= nil then
    img.attributes["full-size"] = nil
    if full ~= "" then img.attributes["data-panzoom-full-size"] = full end
  end
  -- Styling options written on the image itself.
  local given = {}
  for key in pairs(ALIASES) do
    if img.attributes[key] ~= nil then table.insert(given, key) end
  end
  rename_aliases({ img.attributes }, given, function(key) return key .. ", on the image " .. img.src end)
  for _, key in ipairs(STYLE_NAMES) do
    local v = img.attributes[key]
    if v ~= nil then
      img.attributes[key] = nil
      local where = key .. ", on the image " .. img.src
      if check(key, STYLE_OPTIONS[key], v, v, v, where) then
        img.attributes["data-panzoom-" .. key] = IS_COLOR[key] and brand_color(v) or v
      end
    end
  end
  img.classes = img.classes:filter(function(c) return c ~= "lightbox" end)
  if not has(img.classes, "panzoom") then img.classes:insert("panzoom") end
  if not has(img.classes, "nolightbox") then img.classes:insert("nolightbox") end
  return img
end

-- Whether a JPEG's EXIF data turns it on its side: browsers then show it
-- with width and height swapped, and pandoc gives them unswapped.
local function on_its_side(bytes)
  if bytes:sub(1, 2) ~= "\xFF\xD8" then return false end
  local head = bytes:sub(1, 65536)
  local o = head:match("Exif%z%zII.-\x12\x01\x03%z\x01%z%z%z(.)")
    or head:match("Exif%z%zMM.-\x01\x12%z\x03%z%z%z\x01%z(.)")
  return o ~= nil and o:byte() >= 5
end

-- The size of a bitmap image in px, or nil: from the web, not found, or of
-- another kind (an SVG's own size is not always in px, and pandoc misreads
-- some WebP ones).
local function image_size(src)
  local file = src:gsub("[?#].*$", ""):gsub("%%(%x%x)", function(h) return string.char(tonumber(h, 16)) end)
  local ext = (file:match("%.(%w+)$") or ""):lower()
  if file:match("^%a[%w+.-]+:") or file:match("^//")
      or not has(pandoc.List({ "png", "jpg", "jpeg", "gif" }), ext) then
    return nil
  end
  local dir = quarto.doc.input_file and pandoc.path.directory(quarto.doc.input_file) or "."
  if file:sub(1, 1) == "/" then
    if not (quarto.project and quarto.project.directory) then return nil end
    file = quarto.project.directory .. file
  else
    file = pandoc.path.join({ dir, file })
  end
  local f = io.open(file, "rb")
  if not f then return nil end
  local bytes = f:read("a")
  f:close()
  local ok, size = pcall(pandoc.image.size, bytes)
  if not ok or not size or size.width < 1 or size.height < 1 then return nil end
  if on_its_side(bytes) then return size.height, size.width end
  return size.width, size.height
end

-- Has the browser load a marked image only as the reader gets near it. The
-- page keeps the image's place until then, so it doesn't jump and links
-- into it land right: the image needs its size, and one whose size is
-- unknown loads with the page, as does the first, which is likely on screen
-- at once. A `loading` attribute on the image is left as it is. Slides load
-- their images themselves, dashboard cards size theirs, and a
-- self-contained page has them all in it.
local n_lazy = 0
local lazy_page = not quarto.doc.is_format("revealjs") and not quarto.doc.is_format("dashboard")
local function load_lazily(img)
  if not lazy_page or img.attributes["loading"] ~= nil then return end
  n_lazy = n_lazy + 1
  if n_lazy == 1 then return end
  local w, h = image_size(img.src)
  if not w then return end
  -- Not a `height`: with one, quarto drops the image's `img-fluid`, which
  -- fits it to a phone. `auto`: the file's own shape, once loaded.
  if img.attributes["height"] == nil then
    if img.attributes["width"] == nil then img.attributes["width"] = tostring(w) end
    local style = img.attributes["style"]
    img.attributes["style"] = (style and style:gsub(";?%s*$", "; ") or "")
      .. "aspect-ratio: auto " .. w .. " / " .. h .. ";"
  elseif img.attributes["width"] == nil then
    return
  end
  img.attributes["loading"] = "lazy"
end

-- Images that auto mode leaves to Quarto's lightbox.
local function wants_lightbox(img)
  return has(img.classes, "lightbox") or has(img.classes, "nolightbox")
end

-- A paragraph holding nothing but one image: a block image, as Quarto's
-- lightbox sees it (`discoverFigure`).
local function sole_image(block)
  if (block.t == "Para" or block.t == "Plain") and #block.content == 1
      and block.content[1].t == "Image" then
    return block.content[1]
  end
end

-- Images inside links are never marked, so the link keeps working. But
-- with Quarto's lightbox on, Quarto drops the link around a captioned
-- image (Quarto 1.9 and 1.10 bug), and an image the author marked
-- `.panzoom` would then open the viewer instead of following its link. So
-- such an image gets `.nolightbox`, which keeps Quarto away, and the link;
-- in auto mode, where panzoom takes the figures lightbox would, so does
-- any image in a link (not one marked `.lightbox`, which is Quarto's).
local function keep_link(link)
  if off then return nil end
  local changed = false
  link.content = link.content:walk({
    Image = function(img)
      local ours = has(img.classes, "panzoom") or (match_auto and not has(img.classes, "lightbox"))
      if ours and not has(img.classes, "nolightbox") then
        img.classes:insert("nolightbox")
        changed = true
        return img
      end
    end,
  })
  if changed then return link, false end
  return nil, false
end

-- Gives every image in an opted-out cell or div (`#| panzoom: false`,
-- `panzoom=false`, or `.nopanzoom`) `.nopanzoom`, so a `match: auto` site
-- default or an ancestor `.panzoom` element can't still mark it: JS only
-- opens `img.panzoom`, never an image merely inside a `.panzoom` container.
local function opt_out(el)
  local filter = {
    Image = function(img)
      if not has(img.classes, "nopanzoom") then img.classes:insert("nopanzoom") end
      return img
    end,
  }
  if el.walk then return el:walk(filter) end
  el.content = el.content:walk(filter)
  return el
end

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
local function parse_options(value)
  local body = value:match("^%s*{(.*)}%s*$")
  if body == nil then return {}, { order = {} } end
  local starts = {}
  local first_s, first_e, first_key = body:find('^%s*"([%w_%-]+)"%s*:')
  if first_s == nil then return {}, { order = {} } end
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
  local cfg, raws = {}, { order = {} }
  for i, k in ipairs(starts) do
    local stop = starts[i + 1] and starts[i + 1].s - 1 or #body
    local raw = body:sub(k.e + 1, stop):gsub("^%s+", ""):gsub("[%s,]+$", "")
    raws[k.key] = raw
    table.insert(raws.order, k.key)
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
  return cfg, raws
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

-- Removes a cell option in either form.
local function drop_option(el, key)
  el.attributes[key] = nil
  local k = jupyter_option(el, key)
  if k then el.attributes[k] = nil end
end

-- The key, among a cell's per-image attributes, of its list of
-- descriptions: { texts = ..., used = how many plots have taken one }.
local EACH_DESCRIPTION = {}

-- Reads a cell's `#| panzoom:` option. Quarto passes it as an attribute:
-- "true"/"false", or JSON for the nested form. Returns false to opt the cell
-- out, otherwise true plus the per-image data attributes for its options.
local function cell_option(el)
  local value = el.attributes["panzoom"]
  if value == nil then
    local k
    k, value = jupyter_option(el, "panzoom")
    if k == nil then return nil end
    el.attributes[k] = nil
  end
  el.attributes["panzoom"] = nil
  if value == "false" then return false end
  local attrs = {}
  if value ~= "true" and value:sub(1, 1) ~= "{" then
    -- The YAML hint only fits a code cell; a div's `panzoom=` isn't YAML.
    local is_cell = el.classes and el.classes:includes("cell")
    bad_value("panzoom", value, "`true`, `false` or a map of options", "panzoom, in " .. place(el),
      is_cell and value or nil)
  end
  if value:sub(1, 1) == "{" then
    local cfg, raws = parse_options(value)
    validate_cell(cfg, raws, el)
    local keys = { "max-zoom", "hint", "caption", "group", "fit", "desc-position", "toolbar" }
    for _, key in ipairs(STYLE_NAMES) do table.insert(keys, key) end
    for _, key in ipairs(keys) do
      if cfg[key] ~= nil then
        local v = tostring(cfg[key])
        attrs["data-panzoom-" .. key] = IS_COLOR[key] and brand_color(v) or v
      end
    end
    if type(cfg.description) == "string" and cfg.description ~= "" then
      attrs["data-panzoom-desc"] = add_description(line_breaks(cfg.description))
    elseif type(cfg.description) == "table" then
      -- One description per plot, in order (as `fig-cap` lists).
      attrs[EACH_DESCRIPTION] = { texts = cfg.description, used = 0 }
    end
  end
  return true, attrs
end

-- A cell's list of descriptions longer than its plots is a problem.
local function check_descriptions(attrs, el)
  local each = attrs and attrs[EACH_DESCRIPTION]
  if each and #each.texts > each.used then
    problem({ 'Field "description" has ' .. #each.texts .. " items, which must instead be at most " .. each.used ..
      ", one for each plot", "\u{2139} The error happened in location panzoom:description, in " .. place(el) .. "." })
  end
end

-- Walks `el` and marks every image in it, except those inside links.
-- `attrs` (optional) are per-cell options, copied onto each marked image.
local function mark_all(el, attrs)
  return el:walk({
    traverse = "topdown",
    Link = keep_link,
    -- A cell inside a `.panzoom` div can still opt out (`#| panzoom: false`)
    -- or set its own options, which win over the div's.
    Div = function(div)
      local on, own = cell_option(div)
      if on == false or has(div.classes, "nopanzoom") then return opt_out(div), false end
      if on then
        drop_option(div, "lightbox")
        local merged = {}
        for k, v in pairs(attrs or {}) do merged[k] = v end
        for k, v in pairs(own) do merged[k] = v end
        local marked = mark_all(div, merged)
        check_descriptions(own, div)
        return marked, false
      end
    end,
    Image = function(img)
      local own_group = img.attributes["group"] ~= nil
      img = mark(img)
      if img and attrs then
        for k, v in pairs(attrs) do
          if k == EACH_DESCRIPTION then
            v.used = v.used + 1
            local text = v.texts[v.used]
            if text ~= nil and text ~= "" and img.attributes["data-panzoom-desc"] == nil then
              img.attributes["data-panzoom-desc"] = add_description(line_breaks(text))
            end
          -- A div's group yields to an image's own `group="..."`.
          elseif not (k == "data-panzoom-group" and own_group) then
            img.attributes[k] = v
          end
        end
      end
      return img
    end,
  })
end

-- Reads the `panzoom:` metadata and attaches the JS/CSS. Like Quarto's
-- `lightbox:`, it is `true` or `auto` (every block image), `false` (off),
-- or a map of options, where `match: auto` means every block image.
local function setup(meta)
  -- Written by quarto for pandoc from `embed-resources`.
  if PANDOC_WRITER_OPTIONS and PANDOC_WRITER_OPTIONS.embed_resources then lazy_page = false end
  local options = {}
  local colors = {}
  local cfg = meta.panzoom
  -- `panzoom:` with nothing under it, such as all its options in comments.
  if cfg ~= nil and type(cfg) ~= "boolean" and pandoc.utils.type(cfg) ~= "table"
      and pandoc.utils.stringify(cfg) == "" then
    cfg = nil
  end
  validate_document(cfg)
  if cfg == false then
    off = true
    return
  elseif cfg == true or (pandoc.utils.type(cfg) == "Inlines" and pandoc.utils.stringify(cfg) == "auto") then
    match_auto = true
  elseif cfg ~= nil and pandoc.utils.type(cfg) == "table" then
    if cfg.match ~= nil then
      match_auto = pandoc.utils.stringify(cfg.match) == "auto"
    end
    if cfg["max-zoom"] ~= nil then
      options.maxZoom = tonumber(pandoc.utils.stringify(cfg["max-zoom"]))
    end
    if cfg.hint ~= nil then
      local h = cfg.hint
      if type(h) ~= "boolean" then h = pandoc.utils.stringify(h) end
      options.hint = h == "hide" and "hide" or h ~= false
    end
    if cfg.caption ~= nil then
      options.caption = cfg.caption ~= false
    end
    if cfg.loop ~= nil then
      options.loop = cfg.loop == true
    end
    if cfg.fit ~= nil then
      options.fit = pandoc.utils.stringify(cfg.fit)
    end
    if cfg["desc-position"] ~= nil then
      options.descPosition = pandoc.utils.stringify(cfg["desc-position"])
    end
    if cfg.toolbar ~= nil then
      options.toolbar = pandoc.utils.stringify(cfg.toolbar)
    end
    -- Already checked by validate_tools.
    if cfg["toolbar-buttons"] ~= nil then
      options.toolbarButtons = cfg["toolbar-buttons"]
    end
    -- As Quarto's `lightbox: css-class:`, but added to the viewer as
    -- written, next to `panzoom-overlay` (GLightbox replaces its skin).
    if cfg["css-class"] ~= nil then
      options.cssClass = pandoc.utils.stringify(cfg["css-class"])
    end
    -- Already checked and made plain by validate_keys.
    if cfg.keys ~= nil then
      options.keys = cfg.keys
    end
    colors = color_rules(cfg)
  end

  quarto.doc.add_html_dependency({
    name = "panzoom",
    version = extension_version(),
    -- Panzoom (https://github.com/timmywil/panzoom), then the viewer
    scripts = { "panzoom.min.js", "panzoom.js" },
    stylesheets = { "panzoom.css" },
  })
  quarto.doc.include_text(
    "in-header",
    "<script>window.PANZOOM_OPTIONS = " .. quarto.json.encode(options) .. ";</script>"
  )
  if #colors > 0 then
    quarto.doc.include_text("in-header",
      "<style>.panzoom-overlay { " .. table.concat(colors, " ") .. " }</style>")
  end
end

-- In auto mode, marks an image alone in a paragraph.
local function block_image(block)
  if off then return nil end
  local img = sole_image(block)
  if img and match_auto and not wants_lightbox(img) then
    mark(img)
    return block, false
  end
end

-- Handles a `.panzoom` container (div, code cell, or a labeled figure that
-- Quarto has already turned into a FloatRefTarget). In auto mode, also stops
-- at cells that carry their own `#| lightbox:` setting.
local function container(el)
  if off then return nil end
  local on, attrs = cell_option(el)
  if on == false or has(el.classes, "nopanzoom") then return opt_out(el), false end
  if on or has(el.classes, "panzoom") then
    drop_option(el, "lightbox")
    -- `group="..."` on a `.panzoom` div: every image in it joins one
    -- gallery (an image's own `group` or a cell's option still wins).
    local group = el.attributes and el.attributes["group"]
    if group ~= nil and has(el.classes, "panzoom") then
      el.attributes["group"] = nil
      if check("group", { kind = "string" }, group, group, group, "group, in " .. place(el)) then
        local merged = { ["data-panzoom-group"] = group }
        for k, v in pairs(attrs or {}) do merged[k] = v end
        attrs = merged
      end
    end
    -- A FloatRefTarget is a Quarto custom node without :walk(); its content
    -- is ordinary Pandoc AST (nested subfigures are plain Divs inside it).
    local cell = el
    if el.walk then
      el = mark_all(el, attrs)
    else
      el.content = mark_all(el.content, attrs)
    end
    check_descriptions(attrs, cell)
    return el, false
  end
  if match_auto and (el.attributes["lightbox"] ~= nil or jupyter_option(el, "lightbox")) then
    return nil, false
  end
end

-- Marks the images to open in panzoom.
local mark_pass = {
  traverse = "topdown",
  Div = container,
  Link = keep_link,
  Para = block_image,
  Plain = block_image,
  Figure = function(fig)
    if match_auto then
      return fig:walk({
        traverse = "topdown",
        Link = keep_link,
        Image = function(img)
          if not wants_lightbox(img) then return mark(img) end
        end,
      }), false
    end
  end,
  -- Inline images, and block images outside auto mode: explicit class only.
  Image = function(img)
    if has(img.classes, "panzoom") and not off then
      return mark(img)
    end
  end,
}
-- quarto turns labeled figures into FloatRefTarget nodes; q2 keeps them as
-- plain Divs and Figures, which the handlers above already cover.
if quarto.FloatRefTarget then mark_pass.FloatRefTarget = container end

-- Quarto turns a callout or a tabset into a node of its own before this
-- filter runs, so `{.callout-note .panzoom}` never reaches container(). Its
-- `.panzoom` (with a `group`) or `.nopanzoom` goes on a div around its
-- content instead, one for each tab, which the marking reads like any other;
-- `unwrap` takes the div away again.
local WRAPPER = "data-panzoom-wrapper"
local function wrap(attr, content)
  local class = has(attr.classes, "nopanzoom") and "nopanzoom" or "panzoom"
  local div = pandoc.Div(content, pandoc.Attr("", { class }, { [WRAPPER] = "true" }))
  if class == "panzoom" then div.attributes["group"] = attr.attributes["group"] end
  return pandoc.Blocks({ div })
end
local function is_ours(attr)
  return attr ~= nil and (has(attr.classes, "panzoom") or has(attr.classes, "nopanzoom"))
end
local wrap_pass = {}
if quarto.Callout then
  wrap_pass.Callout = function(el)
    if not is_ours(el.attr) then return nil end
    el.content = wrap(el.attr, el.content)
    return el
  end
end
if quarto.Tabset then
  wrap_pass.Tabset = function(el)
    if not is_ours(el.attr) then return nil end
    for i = 1, #el.tabs do
      el.tabs[i].content = wrap(el.attr, el.tabs[i].content)
    end
    return el
  end
end
local unwrap = {
  Div = function(div)
    if div.attributes[WRAPPER] then return div.content end
  end,
}

return {
  { Meta = setup },
  wrap_pass,
  mark_pass,
  unwrap,
  -- Without JavaScript, a marked image is a link to its own file, as with
  -- Quarto's lightbox; panzoom.js stops the link and opens the viewer.
  -- Images already inside a link keep that link.
  {
    traverse = "topdown",
    Link = function() return nil, false end,
    -- Quarto lays out a figure by its image's column class
    -- (`.column-margin`), but no longer sees it once the image is in a link,
    -- and moves only the image, leaving the caption behind. So the class
    -- goes on the figure.
    Figure = function(fig)
      if off then return nil end
      local moved = false
      fig.content = fig.content:walk({
        Image = function(img)
          if not has(img.classes, "panzoom") or has(img.classes, "nopanzoom") then return nil end
          local keep = img.classes:filter(function(c)
            if c:match("^column%-") then
              if not has(fig.classes, c) then fig.classes:insert(c) end
              moved = true
              return false
            end
            return true
          end)
          img.classes = keep
          return img
        end,
      })
      if moved then return fig end
    end,
    Image = function(img)
      if has(img.classes, "panzoom") and not has(img.classes, "nopanzoom") and not off then
        load_lazily(img)
        -- With `full-size`, the link goes to the larger file: quarto copies
        -- the file into the site, and fixes its path, only because of the
        -- link. panzoom.js reads the path from there.
        local file = img.attributes["data-panzoom-full-size"] or img.src
        local link = pandoc.Link({ img }, file, "", pandoc.Attr("", { "panzoom-link" }))
        -- An image with no alt text would leave the link with no name for
        -- screen readers.
        local alt = img.attributes["alt"]
        if #img.caption == 0 and (alt == nil or alt == "") then
          link.attributes["aria-label"] = "Open image"
        end
        return link, false
      end
    end,
  },
  -- Each description, as a hidden div right after the top-level block
  -- holding its image(s): there Quarto renders it like the text around it
  -- (citations in reading order), and never inside a figure or layout.
  {
    Pandoc = function(doc)
      if n_descriptions == 0 then return nil end
      local blocks = pandoc.Blocks({})
      for _, block in ipairs(doc.blocks) do
        blocks:insert(block)
        local ids = {}
        pandoc.Blocks({ block }):walk({
          Image = function(img)
            local id = img.attributes["data-panzoom-desc"]
            if id and descriptions[id] then
              table.insert(ids, id)
            end
          end,
        })
        for _, id in ipairs(ids) do
          if descriptions[id] then
            blocks:insert(pandoc.Div(pandoc.read(descriptions[id], "markdown").blocks,
              pandoc.Attr(id, { "panzoom-desc" })))
            descriptions[id] = nil
          end
        end
      end
      doc.blocks = blocks
      return doc
    end,
  },
  -- Last: every bad option at once, then stop (see `problems`).
  { Pandoc = report },
}
