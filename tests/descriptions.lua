--[[
  Reads cell options with panzoom-cell.lua, without a render: descriptions
  written as knitr and Jupyter pass them must come back the same, whatever is
  in them. The descriptions-*.qmd pages of options.mjs check that knitr and
  Jupyter do pass them this way.
  - TeX commands that start with n, known or a page's own, and lines that start
    with every letter, so that a line break and a letter look like a command;
  - quotes, commas, brackets and text like more options, alone and in lists;
  - random texts of the characters that matter, the same each run;
  - cells whose original text isn't found.

  Usage, from tests/: npm run descriptions
]]
local here = pandoc.path.directory(PANDOC_SCRIPT_FILE)
local cell = dofile(pandoc.path.join({ here, "..", "_extensions", "sekoclancy", "panzoom", "panzoom-cell.lua" }))
local failed, checked = 0, 0
local function check(name, want, got)
  checked = checked + 1
  if want == got then return end
  failed = failed + 1
  print("FAILED " .. name .. "\n  expected " .. tostring(want) .. "\n  got      " .. tostring(got))
end

-- The markdown of a cell with these options, by engine.
local WRITE = {
  knitr = function(json) return "::: {.cell panzoom='" .. json:gsub("'", "\\'") .. "'}\nx\n:::\n" end,
  jupyter = function(json)
    return "::: {.cell quarto-private-1='" .. ('{"key":"panzoom","value":' .. json .. "}"):gsub("'", "\\'")
      .. "' execution_count=1}\nx\n:::\n"
  end,
}

-- Reads a page of cells as the filters do; returns each cell's options as JSON.
local function read(markdown, lose)
  local found = lose and {} or cell.originals(markdown)
  local out = {}
  for _, div in ipairs(pandoc.read(markdown, "markdown").blocks) do
    table.insert(out, cell.take_option(div, found))
  end
  return out, found
end

local function shown(text) return (text:gsub("\n", "\\n")) end

-- All on one page, so each cell must also find its own text.
local function round_trip(name, texts)
  for engine, write in pairs(WRITE) do
    local page, lists = {}, {}
    for i, text in ipairs(texts) do
      local s = pandoc.json.encode(text)
      table.insert(page, write('{"group":"g","description":' .. s .. ',"hint":false}'))
      table.insert(lists, write('{"description":[' .. s .. ',"end"],"max-zoom":' .. i .. "}"))
    end
    local ones, left = read(table.concat(page, "\n"))
    check(name .. ", " .. engine .. ": cells found", 0, #left)
    for i, text in ipairs(texts) do
      local cfg, _, order = cell.parse_options(ones[i])
      check(name .. ", " .. engine .. ": " .. shown(text), text, cfg.description)
      check(name .. ", " .. engine .. ", the options with " .. shown(text), "group description hint g false",
        table.concat(order, " ") .. " " .. tostring(cfg.group) .. " " .. tostring(cfg.hint))
    end
    for i, json in ipairs((read(table.concat(lists, "\n")))) do
      local cfg, raws = cell.parse_options(json)
      local items = cell.string_list(raws.description) or {}
      check(name .. ", " .. engine .. ", in a list: " .. shown(texts[i]), texts[i] .. "|end|" .. i,
        table.concat(items, "|") .. "|" .. tostring(cfg["max-zoom"]))
    end
  end
end

local math = {}
for command in ([[nabla ne neq neg ni not nu nmid notin nonumber nleq nrightarrow
  norm nicefrac num nobreak negmedspace newcommand n]]):gmatch("%a+") do
  table.insert(math, "The $\\" .. command .. "{x}$ here.")
  table.insert(math, "$$\n\\" .. command .. " x\n$$")
  -- The same, but a line break before the letters.
  table.insert(math, "$$\n" .. command:sub(2) .. " x\n$$")
  table.insert(math, "$a +\n" .. command:sub(2) .. "$ and\n" .. command:sub(2))
end
for letter in ("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"):gmatch(".") do
  table.insert(math, "$$\n" .. letter .. " = 1 \\\\\n" .. letter .. " = \\n" .. letter .. "\n$$")
end
round_trip("math", math)

round_trip("text", {
  [[It costs $5
now, or \$6
with $x$.]],
  "Code `df$x`\nand `$y`.", "Say \"hi\", then stop.", [[Compare a,"hint":true,"b":"c", more]],
  [[Answers "yes","no" and "yes", "no"]], [[{"a": 1, "b": [2, 3]}]], [=[],"hint":[ and },"hint":{]=], "It's 'one'",
  [[C:\new\table \ and \\ and \"]], "<b>&amp; & café</b> \u{2028}", "Tab\there", "a\n\nb", "", " ", "5", "true", "null",
})

local seed = 1
local function random(n)
  seed = (seed * 48271) % 2147483647
  return seed % n + 1
end
local PARTS = { "\\", "\n", "n", "u", "e", "i", "$", "$$", '"', "'", ",", ":", "[", "]", "{", "}", " ", "&", "<", "/", "é",
  '","', '":', "hint", "\\n", "\t", "#", "`" }
local texts = {}
for _ = 1, 300 do
  local text = {}
  for _ = 1, random(12) do table.insert(text, PARTS[random(#PARTS)]) end
  table.insert(texts, table.concat(text))
end
round_trip("random", texts)

-- Lists that aren't all text are no descriptions.
for _, raw in ipairs({ '["a",3,"b"]', "[1]", "[null]", '{"a":"b"}' }) do
  check("not a list of texts: " .. raw, nil, cell.string_list(raw))
end
check("an empty list", 0, #cell.string_list("[]"))

-- Blank lines end math; elsewhere they separate paragraphs.
check("blank lines in math", "a\n\n$$\nu\nv\n$$\n\nb", cell.description("a\n\n$$\n\nu\n\n\nv\n\n$$\n\nb"))

-- Without the original text: used as they are, or not at all.
for engine, write in pairs(WRITE) do
  local plain = read(write('{"description":"A plain one.","hint":false}'), true)[1]
  check("original not found, " .. engine, "A plain one.", (cell.parse_options(plain) or {}).description)
  local quotes = read(write('{"description":"Say \\"hi\\".","hint":false}'), true)[1]
  check("original not found, with quotes, " .. engine, nil, (cell.parse_options(quotes)))
end

print(failed > 0 and ("descriptions: " .. failed .. " of " .. checked .. " FAILED") or ("descriptions ok: " .. checked .. " checks"))
if failed > 0 then os.exit(1) end
