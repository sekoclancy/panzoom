/*
  "Did you mean ...?" for a misspelled name: the same suggestions as Quarto's
  own YAML errors. Takes the code out of the installed Quarto
  (`checkForNearbyCorrection` in its quarto.js) and out of panzoom.lua, gives
  both the same misspellings of panzoom's options, keys and toolbar buttons, and
  compares what they suggest. Needs no render.

  If a later Quarto has no such function, it says so and checks nothing.

  Usage, from tests/:
    npm run suggest
*/
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const lua = fs.readFileSync(
  path.join(HERE, "..", "_extensions/sekoclancy/panzoom/panzoom.lua"),
  "utf8",
);

// The code of panzoom.lua between two texts.
function part(from, to) {
  const i = lua.indexOf(from),
    j = lua.indexOf(to, i);
  if (i < 0 || j < 0) throw new Error(`not in panzoom.lua: ${from}`);
  return lua.slice(i, j);
}
const quoted = (s) => [...s.matchAll(/"([a-z][a-z-]*)"/g)].map((m) => m[1]);
const NAMES = {
  options: [
    ...quoted(part("local COLORS = {", "\n}")),
    ...quoted(part("local DOCUMENT_OPTIONS = {", "\n}").replace(/\{ .*/g, "")),
  ],
  keys: quoted(part("local ACTIONS = {", "}")),
  buttons: quoted(part("local TOOLS = {", "}")),
};

// Misspellings: some of each kind by hand, and random ones, the same each run.
const BY_HAND =
  "print rotat Full_Screen MAX_ZOOM maxzoom toolbar_button x hlep hink zoom-";
let seed = 1;
const random = (n) => {
  seed = (seed * 48271) % 2147483647;
  return seed % n;
};
function misspell(name) {
  const s = [...name];
  for (let k = 1 + random(4); k > 0; k--) {
    const i = random(s.length + 1),
      c = "abcdehilmnoprstuz-_AZ19"[random(23)],
      way = random(4);
    if (way === 0 || !s[i]) s.splice(i, 0, c);
    else if (way === 1) s.splice(i, 1);
    else s[i] = way === 2 ? c : s[i].toUpperCase();
  }
  return s.join("");
}

// Quarto's function, with stand-ins for what it calls: it gets the misspelled
// name and the known ones, and writes its suggestion into the error.
const [bin] = execFileSync("quarto", ["--paths"], { encoding: "utf8" }).split(
  "\n",
);
const source = fs.readFileSync(path.join(bin, "quarto.js"), "utf8");
function take(name) {
  const i = source.indexOf(`\nfunction ${name}(`);
  return i < 0 ? null : source.slice(i, source.indexOf("\n}\n", i) + 3);
}
const parts = ["editDistance", "checkForNearbyCorrection"].map(take);
const version = execFileSync("quarto", ["--version"], {
  encoding: "utf8",
}).trim();
if (parts.includes(null)) {
  console.log(`suggest: NOT CHECKED, Quarto ${version} has no such function`);
  process.exit();
}
const correct = new Function(
  "getBadKey",
  "possibleSchemaKeys",
  `${parts.join("").replace(/\bblue\d*\(/g, "String(")}
  return checkForNearbyCorrection;`,
)(
  (e) => e.key,
  (known) => known,
);
const quartos = (key, known) =>
  Object.values(
    correct({ key, schema: known, niceError: { info: {} } }).niceError.info,
  )[0] ?? "";

const cases = [];
for (const [list, known] of Object.entries(NAMES)) {
  const words = new Set(BY_HAND.split(" "));
  for (let i = 0; i < 300; i++)
    words.add(misspell(known[random(known.length)]));
  words.delete("");
  for (const word of words) cases.push({ list, known, word });
}

// panzoom's, all in one run of Quarto's Lua.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "panzoom-suggest-"));
let ours;
try {
  const script = path.join(dir, "suggest.lua");
  const table = (l) => `{ ${l.map((x) => JSON.stringify(x)).join(", ")} }`;
  fs.writeFileSync(
    script,
    `${part("local function distance(", "-- `document_only`")}
local known = { ${Object.entries(NAMES)
      .map(([k, l]) => `${k} = ${table(l)}`)
      .join(", ")} }
for _, c in ipairs({
${cases.map((c) => `  ${table([c.list, c.word])},`).join("\n")}
}) do
  local g = closest(c[2], known[c[1]])
  print("> " .. (g and "Did you mean " .. g .. "?" or ""))
end
`,
  );
  ours = execFileSync("quarto", ["run", script], { encoding: "utf8" })
    .split("\n")
    .filter((l) => l.startsWith("> "))
    .map((l) => l.slice(2));
} finally {
  fs.rmSync(dir, { recursive: true });
}

let failed = ours.length === cases.length ? 0 : 1,
  none = 0,
  several = 0;
if (failed)
  console.log(`FAILED ${ours.length} answers for ${cases.length} names`);
else
  cases.forEach(({ list, known, word }, i) => {
    const want = quartos(word, known);
    if (!want) none++;
    if (/ or /.test(want)) several++;
    if (ours[i] === want) return;
    failed++;
    if (failed <= 10)
      console.log(
        `FAILED ${word} (${list}): "${ours[i]}", Quarto says "${want}"`,
      );
  });
// All three kinds of answer came up.
if (!failed && (!none || !several || none === cases.length)) {
  failed++;
  console.log(
    `FAILED too few kinds of answers: ${none} none, ${several} several`,
  );
}
console.log(
  failed
    ? `suggest: ${failed} FAILED`
    : `suggest ok: ${cases.length} misspellings, as Quarto ${version} (${none} with no suggestion, ${several} with several)`,
);
process.exitCode = failed ? 1 : 0;
