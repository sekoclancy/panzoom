/*
  Which code of the extension the tests run, as `just coverage` records for the
  R packages: renders the site and runs every suite of all.mjs on a copy of the
  committed code, with panzoom.js and the Lua filters recording the lines that
  run. A line of panzoom.js that runs only in part (one side of an `or`, say)
  counts as uncovered.

  Each run is a row of coverage/runs.csv. Beside it, by-file.csv and
  uncovered-functions.csv are of the latest run that passed. The uncovered code
  itself goes to staging/coverage/<date>-<commit>/ (not in git), with the logs.

  A line that ran is not a line that is checked: this finds code no suite
  reaches. everywhere.mjs lists the options and values that are checked.

  Left out: what a page does after a click takes it to another page, and tabs
  that a page opens itself.

  Usage, from tests/ (about 6 minutes on 40 cores):
    JOBS=8 WORKERS=32 npm run coverage
*/
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..");
const EXT = path.join("_extensions", "sekoclancy", "panzoom");
const LUA = [
  "panzoom.lua",
  "panzoom-cell.lua",
  "panzoom-descriptions.lua",
  "panzoom-version.lua",
];

const CHROME =
  process.env.CHROME ||
  path.join(
    os.homedir(),
    ".local/share/quarto/chrome-headless-shell/chrome-headless-shell-linux64/chrome-headless-shell",
  );

const started = Date.now();
const work = fs.mkdtempSync(path.join(os.tmpdir(), "panzoom-coverage."));
const copy = path.join(work, "repo"),
  records = path.join(work, "records");
const env = {
  ...process.env,
  COVERAGE_DIR: records,
  COVERAGE_JS: path.join(copy, EXT, "panzoom.js"),
};
const run = (command, args, options) =>
  new Promise((resolve) => {
    const child = spawn(command, args, options);
    let log = "";
    child.stdout.on("data", (d) => (log += d));
    child.stderr.on("data", (d) => (log += d));
    child.on("error", (e) => resolve({ code: 1, log: String(e) }));
    child.on("close", (code) => resolve({ code, log }));
  });

const say = async (command, ...args) =>
  (await run(command, args, { cwd: ROOT })).log.trim();
const commit = await say("git", "rev-parse", "--short", "HEAD");
if (await say("git", "status", "--porcelain"))
  console.log(
    `Uncommitted changes are not measured: coverage is of ${commit}.`,
  );
const now = () => new Date().toISOString().replace("T", " ").slice(0, 19);
const out = path.join(
  ROOT,
  "staging",
  "coverage",
  `${now().slice(0, 10)}-${commit}`,
);
fs.mkdirSync(out, { recursive: true });

// The filters as committed, by name.
const sources = {};

// Copies the commit, renders the site and runs the suites; whether all passed.
async function measure() {
  fs.mkdirSync(records);
  const clone = await run("git", ["clone", "-q", ROOT, copy], { cwd: work });
  if (clone.code !== 0) throw new Error(clone.log);
  await run("git", ["checkout", "-q", commit], { cwd: copy });
  // The installed libraries as links.
  for (const f of [".venv", "rv/library", "tests/node_modules"])
    if (fs.existsSync(path.join(ROOT, f)))
      fs.symlinkSync(path.join(ROOT, f), path.join(copy, f));
  if (fs.existsSync(path.join(ROOT, "_freeze")))
    fs.cpSync(path.join(ROOT, "_freeze"), path.join(copy, "_freeze"), {
      recursive: true,
    });
  // Without the small copies, pages load the readable files.
  for (const f of ["viewer.min.js", "viewer.min.css"])
    fs.rmSync(path.join(copy, EXT, f), { force: true });

  // Each filter notes a line the first time it runs, and, for each function, the
  // lines it has. On the first line, so the others keep their numbers.
  const RECORD = `if not PANZOOM_COVERAGE then PANZOOM_COVERAGE = true
  local out = io.open(os.getenv("COVERAGE_DIR") .. "/" .. os.tmpname():match("[^/]+$") .. ".lua.txt", "a")
  local seen, known = {}, setmetatable({}, { __mode = "k" })
  debug.sethook(function(_, line)
    local fn = debug.getinfo(2, "f").func
    local file = known[fn]
    if file == nil then
      local at = debug.getinfo(2, "SL")
      file = at.source:match("(panzoom[%w-]*%.lua)$") or false
      known[fn] = file
      local f = file and file .. " F " .. at.linedefined
      if f and not seen[f] then
        seen[f] = true
        local lines = {}
        for l in pairs(at.activelines) do lines[#lines + 1] = l end
        out:write(f, " ", table.concat(lines, ","), "\\n")
      end
    end
    if not file then return end
    local l = file .. " L " .. line
    if not seen[l] then seen[l] = true; out:write(l, "\\n"); out:flush() end
  end, "l")
end `.replace(/\n\s*/g, " ");
  for (const f of LUA) {
    const file = path.join(copy, EXT, f);
    sources[f] = fs.readFileSync(file, "utf8");
    fs.writeFileSync(file, RECORD + sources[f]);
  }

  const step = async (name, ...args) => {
    const t = Date.now();
    const r = await run(...args);
    console.log(
      `${name}: exit ${r.code}, ${((Date.now() - t) / 1000).toFixed(0)} s`,
    );
    return r;
  };
  const site = await step("render", "quarto", ["render"], { cwd: copy, env });
  fs.writeFileSync(path.join(out, "render.log"), site.log);
  if (site.code !== 0) {
    console.log(site.log.slice(-3000));
    return false;
  }
  const hook = pathToFileURL(
    path.join(copy, "tests", "coverage-hook.mjs"),
  ).href;
  const suites = await step("suites", "node", ["all.mjs"], {
    cwd: path.join(copy, "tests"),
    env: { ...env, NODE_OPTIONS: `--import=${hook}` },
  });
  fs.writeFileSync(path.join(out, "suites.log"), suites.log);
  if (suites.code !== 0)
    console.log(suites.log.split("== Summary")[1] || suites.log.slice(-3000));

  return suites.code === 0;
}
const passed = await measure();

const report = [];
const rows = [],
  functions = [];
const files = fs.readdirSync(records);
// The code that never ran, as runs of lines: [first line, last line].
const runs = (missed) => {
  const list = [];
  for (const n of [...missed].sort((a, b) => a - b))
    if (list.length && n === list.at(-1)[1] + 1) list.at(-1)[1] = n;
    else list.push([n, n]);
  return list;
};
// `inside(line)`: the name of the function a line is in.
const describe = (file, lines, code, missed, inside) => {
  const total = code.size,
    covered = total - missed.size;
  rows.push([file, covered, total]);
  if (!missed.size) return;
  report.push(`\n## ${file}\n`);
  const perFunction = new Map();
  for (const n of [...missed].sort((a, b) => a - b))
    perFunction.set(inside(n), (perFunction.get(inside(n)) || 0) + 1);
  for (const [name, count] of perFunction) functions.push([file, name, count]);
  // Lines without code between two missed ones belong to the gap.
  const gap = new Set(missed);
  for (const n of missed)
    for (let i = n + 1; i <= lines.length && !code.has(i); i++) gap.add(i);
  const byName = new Map();
  for (const [a, b] of runs(gap)) {
    const name = inside(a);
    const text = lines.slice(a - 1, b);
    while (text.length && !/[\w]/.test(text.at(-1))) text.pop();
    if (!text.length) continue;
    const count = [...missed].filter((n) => n >= a && n <= b).length;
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push([text[0].trim(), count]);
  }
  for (const [name, list] of byName) {
    report.push(`- \`${name}\``);
    for (const [text, count] of list)
      report.push(
        `  - \`\` ${text.slice(0, 90)} \`\`${count > 1 ? ` (${count} lines)` : ""}`,
      );
  }
};

{
  const source = fs.readFileSync(env.COVERAGE_JS, "utf8");
  const ran = new Uint8Array(source.length);
  for (const f of files.filter((f) => f.endsWith(".js.bin")))
    fs.readFileSync(path.join(records, f)).forEach((x, i) => {
      if (x) ran[i] = 1;
    });
  // Comments out, with every character in its place.
  const bare = source.replace(
    /("(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`|\/(?![/*])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/)|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
    (m, kept) => kept ?? m.replace(/[^\n]/g, " "),
  );
  const lines = source.split("\n");
  const code = new Set(),
    missed = new Set();
  let at = 0;
  bare.split("\n").forEach((line, n) => {
    const own = [...line]
      .map((c, i) => [c, at + i])
      .filter(([c]) => /\w/.test(c));
    if (own.length) {
      code.add(n + 1);
      if (own.some(([, i]) => !ran[i])) missed.add(n + 1);
    }
    at += line.length + 1;
  });
  const inside = (n) => {
    for (let i = n; i > 0; i--) {
      const m = /^ {2}(?:async )?(?:function (\w+)|const (\w+) =)/.exec(
        lines[i - 1],
      );
      if (m) return m[1] || m[2];
      if (i < n && /^ {2}\S.*\($/.test(lines[i - 1]))
        return lines[i - 1].trim();
    }
    return "top level";
  };
  describe("panzoom.js", lines, code, missed, inside);
}

const notes = files
  .filter((f) => f.endsWith(".lua.txt"))
  .flatMap((f) => fs.readFileSync(path.join(records, f), "utf8").split("\n"));
for (const file of LUA) {
  const lines = sources[file].split("\n");
  const ran = new Set(),
    code = new Set(),
    called = new Set();
  for (const note of notes) {
    const [name, kind, n, list] = note.split(" ");
    if (name !== file) continue;
    if (kind === "L") ran.add(Number(n));
    else {
      called.add(Number(n));
      for (const l of (list || "").split(",")) if (l) code.add(Number(l));
    }
  }
  // Lua names the lines only of functions that ran: take all the code of the
  // others.
  lines.forEach((line, i) => {
    if (!/\bfunction\b/.test(line.replace(/--.*/, "")) || called.has(i + 1))
      return;
    const indent = /^\s*/.exec(line)[0];
    if (/\bend\b/.test(line)) return;
    for (let j = i + 1; j < lines.length; j++) {
      if (lines[j].startsWith(`${indent}end`)) break;
      if (/^\s*[^\s-]/.test(lines[j])) code.add(j + 1);
    }
  });
  const missed = new Set([...code].filter((n) => !ran.has(n)));
  // `end` counts as a line where a function returned earlier.
  for (const n of missed)
    if (
      !/\w/.test(
        (lines[n - 1] || "").replace(/\bend\b/g, "").replace(/--.*/, ""),
      )
    ) {
      missed.delete(n);
      code.delete(n);
    }
  const inside = (n) => {
    for (let i = n; i > 0; i--) {
      const m = /^(?:local )?function ([\w.]+)|^local (\w+) = \{$/.exec(
        lines[i - 1],
      );
      if (m) return m[1] || m[2];
      if (/^return \{/.test(lines[i - 1])) return "filters";
    }
    return "top level";
  };
  describe(file, lines, code, missed, inside);
}

fs.writeFileSync(
  path.join(out, "uncovered.md"),
  `# Uncovered code at ${commit}\n${report.join("\n")}\n`,
);

// As write.csv() writes them in the R packages.
const csv = (list) =>
  `${list
    .map((row) =>
      row
        .map((v) =>
          typeof v === "number" ? v : `"${String(v).replace(/"/g, '""')}"`,
        )
        .join(","),
    )
    .join("\n")}\n`;
const share = (covered, lines) => Number(((100 * covered) / lines).toFixed(2));
const tables = path.join(HERE, "coverage");
fs.mkdirSync(tables, { recursive: true });
const covered = rows.reduce((sum, r) => sum + r[1], 0),
  total = rows.reduce((sum, r) => sum + r[2], 0);
const history = path.join(tables, "runs.csv");
if (!fs.existsSync(history))
  fs.writeFileSync(
    history,
    csv([
      [
        "date",
        "commit",
        "status",
        "percent",
        "covered",
        "lines",
        "minutes",
        "quarto",
        "chrome",
      ],
    ]),
  );
fs.appendFileSync(
  history,
  csv([
    [
      `${now()} UTC`,
      commit,
      passed ? "passed" : "failed",
      share(covered, total),
      covered,
      total,
      Number(((Date.now() - started) / 60000).toFixed(1)),
      await say("quarto", "--version"),
      (await say(CHROME, "--version")).split(" ").at(-1),
    ],
  ]),
);
if (passed) {
  fs.writeFileSync(
    path.join(tables, "by-file.csv"),
    csv([
      ["file", "covered", "lines", "percent"],
      ...rows.map(([f, ran, n]) => [f, ran, n, share(ran, n)]),
    ]),
  );
  fs.writeFileSync(
    path.join(tables, "uncovered-functions.csv"),
    csv([["file", "function", "uncovered"], ...functions]),
  );
}
for (const [f, ran, n] of rows)
  console.log(`${share(ran, n).toFixed(2).padStart(6)}%  ${f}`);
console.log(
  `coverage ${passed ? "ok" : "FAILED"}: ${share(covered, total)}% of ${commit}; ${path.relative(ROOT, out)}/uncovered.md`,
);
fs.rmSync(work, { recursive: true, force: true });
if (!passed) process.exitCode = 1;
