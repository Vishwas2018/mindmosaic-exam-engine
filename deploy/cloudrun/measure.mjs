#!/usr/bin/env node
/**
 * Minimal latency probe for a running container or service (no dependencies, no secrets in output).
 *   node deploy/cloudrun/measure.mjs <base-url> <path>[,<path>...] [requests=60] [concurrency=4]
 * Sends the edge gate secret from MM_EDGE_GATE_SECRET if set. Prints status mix and p50/p95/max per path.
 */
const [base, pathList, nArg, cArg] = process.argv.slice(2);
if (!base || !pathList) {
  console.error("usage: measure.mjs <base-url> <paths> [requests] [concurrency]");
  process.exit(2);
}
const n = Number(nArg ?? 60);
const conc = Number(cArg ?? 4);
const headers = process.env.MM_EDGE_GATE_SECRET ? { "x-mm-edge-gate": process.env.MM_EDGE_GATE_SECRET } : {};
const pct = (a, p) => a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))];
for (const path of pathList.split(",")) {
  const times = [];
  const codes = {};
  let next = 0;
  async function worker() {
    while (next++ < n) {
      const t = performance.now();
      const res = await fetch(base + path, { headers, redirect: "manual" });
      await res.arrayBuffer();
      times.push(performance.now() - t);
      codes[res.status] = (codes[res.status] ?? 0) + 1;
    }
  }
  const start = performance.now();
  await Promise.all(Array.from({ length: conc }, worker));
  times.sort((x, y) => x - y);
  const secs = (performance.now() - start) / 1000;
  console.log(
    `${path} n=${n} c=${conc} status=${JSON.stringify(codes)} p50=${pct(times, 50).toFixed(0)}ms p95=${pct(times, 95).toFixed(0)}ms max=${times.at(-1).toFixed(0)}ms rps=${(n / secs).toFixed(1)}`,
  );
}
