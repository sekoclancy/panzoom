/*
  Builds the small copies of the viewer that pages load, viewer.min.js and
  viewer.min.css, from panzoom.js and panzoom.css, with the esbuild that comes
  with Quarto. Each starts with the SHA-1 of the file it was built from: while
  that file has changed since, the filter loads the file itself (viewer_file()
  in panzoom.lua). So this is only needed for a release.

  Usage, from tests/:
    npm run minify
*/
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const EXT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../_extensions/sekoclancy/panzoom",
);
const tools = path.join(
  execFileSync("quarto", ["--paths"], { encoding: "utf8" }).split(/\r?\n/)[0],
  "tools",
);
const esbuild = fs
  .readdirSync(tools, { recursive: true })
  .find((f) => /^esbuild(\.exe)?$/.test(path.basename(f)));
if (!esbuild) throw new Error(`no esbuild in ${tools}`);

const kb = (text) => `${(gzipSync(text).length / 1024).toFixed(1)} KB`;
for (const type of ["js", "css"]) {
  const source = fs.readFileSync(path.join(EXT, `panzoom.${type}`));
  const small = execFileSync(
    path.join(tools, esbuild),
    ["--minify", `--loader=${type}`],
    { input: source, encoding: "utf8" },
  );
  const sha = createHash("sha1").update(source).digest("hex");
  const text = `/* panzoom.${type} ${sha}, minified */\n${small}`;
  fs.writeFileSync(path.join(EXT, `viewer.min.${type}`), text);
  console.log(`viewer.min.${type}: ${kb(source)} to ${kb(text)}, gzipped`);
}
