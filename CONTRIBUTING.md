# Contributing

## Setup

Building the site needs [uv](https://docs.astral.sh/uv/) for the Python examples
and [rv](https://github.com/A2-ai/rv) for the R examples:

```bash
git clone https://github.com/sekoclancy/panzoom && cd panzoom
uv sync          # Python packages, from uv.lock
rv sync          # R packages, from rv.lock
```

The tests drive Chrome Headless Shell through [Puppeteer](https://pptr.dev).
Install both once:

```bash
quarto install chrome-headless-shell --no-prompt
(cd tests && npm install)    # Puppeteer, axe-core, and Biome
```

## Update packages

```bash
uv lock --upgrade && uv sync    # Python, then commit uv.lock
rv upgrade                      # R, then commit rv.lock
```

R packages come from a dated snapshot, the `p3m.dev/cran/<date>` URL in
`rproject.toml`. Move its date forward first to get newer versions.

## Build and preview

```bash
quarto render    # build the site into docs/
caddy run        # serve docs/ on port 4242 (or $CADDYPORT)
```

## Tests

See [tests/README.md](tests/README.md) for the suites and their setup.

## Checks

[prek](https://prek.j178.dev) runs the checks in `prek.toml` before each commit:
[panache](https://panache.bz) formats and lints the Markdown and Quarto pages,
[Biome](https://biomejs.dev) the JavaScript (`panzoom.js` and the test scripts),
and a few general checks catch trailing spaces, broken YAML and the like. The
checks only report; fix with the formatters and commit again.

```bash
prek install                      # once, after (cd tests && npm install)
prek run --all-files              # every file: after upgrading panache or Biome
panache format .                  # fix the Markdown and Quarto formatting
(cd tests && npm run lint:fix)    # fix the JavaScript
```

Biome's version is pinned in `tests/package.json`; its settings are in
`biome.json`.

## Coverage

After adding a feature or tests, record which lines of the extension the suites
run. It measures the last commit, so commit first:

```bash
(cd tests && npm run coverage)
```

It renders the site and runs every suite on a copy. On a machine with more
cores, set `JOBS` and `WORKERS` to speed it up (see
[tests/README.md](tests/README.md)). Commit the changed files in
`tests/coverage/` as "Record coverage at `<commit>`":

- `runs.csv`: a row for each run
- `by-file.csv`: the share of each file that ran
- `uncovered-functions.csv`: the functions with lines that never ran

The uncovered code itself is in `staging/coverage/<date>-<commit>/uncovered.md`,
which git ignores.

## Release

1. If the viewer looks or behaves differently since the demo was last recorded,
   re-record it and commit the five files in `images/`:

   ```bash
   (cd tests && npm run demo)
   ```

2. Build the small copies of the viewer that pages load, and commit them if they
   changed. Until then, pages load `panzoom.js` and `panzoom.css` themselves, so
   this isn't needed while working on them:

   ```bash
   (cd tests && npm run minify)
   ```

3. In `CHANGELOG.md`, rename `## Unreleased` to the new version. Set the same
   `version:` in `_extensions/sekoclancy/panzoom/_extension.yml`, and commit as
   "Bump version to X.Y.Z".

4. Render the whole site, run every suite, then render the accessibility check
   into `_site-axe/` and test it. With `caddy run`, each page under `/axe/`
   lists its axe violations:

   ```bash
   quarto render
   (cd tests && npm run all)
   quarto render --profile axe
   (cd tests && npm run axe-site)
   ```

   `npm run all` runs 2 suites at a time; on a machine with more cores, set
   `JOBS` and `WORKERS` (see [tests/README.md](tests/README.md)).

   Then, with nothing else running, compare the size and speed of the viewer
   with the last release. `npm run all` leaves this out. If a number is over its
   limit for a good reason, say so in the commit. Add the run to
   `tests/bench/runs.csv` either way, and commit it:

   ```bash
   (cd tests && npm run bench)
   (cd tests && npm run bench:save)
   ```

5. Check that every page loads the new version. This should print one folder,
   `panzoom-X.Y.Z`:

   ```bash
   grep -rhoE --include='*.html' 'quarto-contrib/panzoom-[0-9.]+' docs | sort -u
   ```

6. Push, tag, and release, with the version section of `CHANGELOG.md` as the
   notes:

   ```bash
   v=X.Y.Z
   git push
   git tag -a v$v -m "Release v$v"
   git push origin v$v
   awk -v v=$v '/^## /{p = ($2 == v)} p' CHANGELOG.md > notes.md
   gh release create v$v --title v$v --notes-file notes.md
   ```

7. Publish the site as rendered. gh-pages has no prek config, so the variable
   lets its commit through:

   ```bash
   PREK_ALLOW_NO_CONFIG=1 quarto publish gh-pages --no-render --no-prompt --no-browser
   ```

### Quarto Publish Setup

The first publish needs a `gh-pages` branch. Create it once, without touching
the working tree:

```bash
git branch gh-pages $(git commit-tree $(git hash-object -t tree /dev/null) -m "Initializing gh-pages branch")
git push origin gh-pages
```
