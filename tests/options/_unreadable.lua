-- Adds a cell whose options aren't valid JSON, for unreadable.qmd.
function Pandoc(doc)
  doc.blocks:insert(pandoc.Div(pandoc.CodeBlock("plot(1)"),
    pandoc.Attr("", { "cell" }, { panzoom = '{"description":"Say "hi"."}' })))
  return doc
end
