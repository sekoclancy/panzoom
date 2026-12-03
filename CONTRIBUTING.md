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

## Release

1. Render the whole site and run every suite:

   ```bash
   quarto render
   (cd tests && npm run all)
   ```

2. In `CHANGELOG.md`, rename `## Unreleased` to the new version. Set the same
   `version:` in `_extensions/sekoclancy/panzoom/_extension.yml`, and commit as
   "Bump version to 0.3.1".

3. Render the pages that show the version, and check the front page:

   ```bash
   quarto render index.qmd
   quarto render changelog.qmd
   ```

4. Push, tag, and release, with the version section of `CHANGELOG.md` as the
   notes:

   ```bash
   git push
   git tag -a v0.3.1 -m "Release v0.3.1"
   git push origin v0.3.1
   awk '/^## /{p = ($2 == "0.3.1")} p' CHANGELOG.md > notes.md
   gh release create v0.3.1 --title v0.3.1 --notes-file notes.md
   ```

5. Publish the site as rendered:

   ```bash
   quarto publish gh-pages --no-render --no-prompt --no-browser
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
