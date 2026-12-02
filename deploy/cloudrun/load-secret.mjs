#!/usr/bin/env node
/**
 * Loads ONE value from a local env file into ONE Secret Manager secret, without ever printing it.
 *
 *   node deploy/cloudrun/load-secret.mjs <ENV_VAR_NAME> <secret-name> [env-file]
 *   node deploy/cloudrun/load-secret.mjs --generate <secret-name>        # 32 random bytes, hex
 *
 * The value goes to `gcloud secrets versions add --data-file=-` over stdin: no argv, no temp file, no trailing newline.
 * Only mm-dev-* secrets are accepted, so this cannot be pointed at anything else by mistake.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const generate = args[0] === "--generate";
const [a, b, c] = generate ? [undefined, args[1], undefined] : args;
const secretName = b;
if (!secretName || !/^mm-dev-[a-z0-9-]+$/.test(secretName) || (!generate && !a)) {
  console.error("usage: load-secret.mjs <ENV_VAR_NAME> <mm-dev-secret> [env-file] | --generate <mm-dev-secret>");
  process.exit(2);
}

let value;
if (generate) {
  value = randomBytes(32).toString("hex");
  // The owner needs a generated value (e.g. the edge-gate access key), so keep one copy in a private local file
  // OUTSIDE the repository: MM_CREDENTIALS_DIR, default ~/.mindmosaic-dev. Never printed.
  const dir = process.env.MM_CREDENTIALS_DIR || path.join(os.homedir(), ".mindmosaic-dev");
  if (path.resolve(dir).startsWith(path.resolve("."))) {
    console.error("ABORT: MM_CREDENTIALS_DIR must be outside the repository");
    process.exit(2);
  }
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const out = path.join(dir, `${secretName}.env`);
  fs.writeFileSync(out, `${secretName.replace(/^mm-dev-/, "").replace(/-/g, "_").toUpperCase()}=${value}\n`, { mode: 0o600 });
  console.log(`generated value saved to ${out} (not shown)`);
} else {
  const file = path.resolve(c ?? ".env.local");
  const line = fs.readFileSync(file, "utf8").split(/\r?\n/).find((l) => l.startsWith(`${a}=`));
  value = line?.slice(a.length + 1).trim().replace(/^["']|["']$/g, "");
  if (!value) {
    console.error(`ABORT: ${a} not found or empty in ${file}`);
    process.exit(2);
  }
}

const res = spawnSync("gcloud", ["secrets", "versions", "add", secretName, "--data-file=-"], {
  input: value,
  encoding: "utf8",
  shell: process.platform === "win32",
});
if (res.status !== 0) {
  console.error(`gcloud failed: ${(res.stderr || "").split("\n")[0]}`);
  process.exit(1);
}
console.log(`added a new version to ${secretName} (${value.length} chars, value not shown)`);
