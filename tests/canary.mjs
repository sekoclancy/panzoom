/*
  Canary for the `full-size` image option, which opens a larger file in the
  viewer. The same option is requested for lightbox in q2, with the name
  `lightbox-full-size`:
  https://github.com/quarto-dev/q2/issues/1660

  Passes while that issue is open. Fails once it closes, whatever name
  quarto chose: compare it with `full-size`, then update or delete this
  file. Skipped when GitHub can't be reached.

  Usage, from tests/:
    npm run canary
*/
const ISSUE = "quarto-dev/q2/issues/1660";
const url = `https://github.com/${ISSUE}`;

let issue;
try {
  const res = await fetch(`https://api.github.com/repos/${ISSUE}`, {
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  issue = await res.json();
} catch (error) {
  console.log(`skipped  could not check ${url} (${error.message})`);
  process.exit(0);
}

if (issue.state === "open") {
  console.log(`ok      lightbox-full-size is still open in q2: ${url}`);
} else {
  console.log(
    `FAILED  the lightbox-full-size request in q2 is closed (${issue.state_reason || "no reason given"}). Compare the name quarto chose with full-size: ${url}`,
  );
  process.exitCode = 1;
}
