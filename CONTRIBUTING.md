# Contributing

## Setup

Building the site needs [uv](https://docs.astral.sh/uv/) for the Python examples
and [rv](https://github.com/A2-ai/rv) for the R examples:

```bash
git clone https://github.com/sekoclancy/panzoom && cd panzoom
uv sync          # Python packages, from uv.lock
rv sync          # R packages, from rv.lock
```

## Build and preview

```bash
quarto render    # build the site into docs/
caddy run        # serve docs/ on port 4242 (or $CADDYPORT)
```

## Tests

See [tests/README.md](tests/README.md) for the suites and their setup.

## Publish

```bash
quarto publish gh-pages --no-prompt --no-browser
```

The first publish needs a `gh-pages` branch. Create it once, without touching
the working tree:

```bash
git branch gh-pages $(git commit-tree $(git hash-object -t tree /dev/null) -m "Initializing gh-pages branch")
git push origin gh-pages
```

## Update packages

```bash
uv lock --upgrade && uv sync    # Python, then commit uv.lock
rv upgrade                      # R, then commit rv.lock
```

R packages come from a dated snapshot, the `p3m.dev/cran/<date>` URL in
`rproject.toml`. Move its date forward first to get newer versions.
