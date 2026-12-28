-- Uppercases `[text]{.test-upper}`. The filter-*.qmd pages list it before or
-- after panzoom, to check that it reaches descriptions either way.
function Span(el)
  if el.classes:includes("test-upper") then
    return pandoc.Str(pandoc.utils.stringify(el):upper())
  end
end
