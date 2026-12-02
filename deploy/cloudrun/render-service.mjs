#!/usr/bin/env node
/**
 * Renders deploy/cloudrun/service.yaml for one deployment.
 *
 *   node deploy/cloudrun/render-service.mjs <vars-file> <image> <out.yaml>
 *
 * <vars-file> is a local, untracked KEY=value file of NON-secret instance values (default location
 * ~/.mindmosaic-dev/cloudrun.vars): PUBLIC_HOST, SUPABASE_ANON_KEY (publishable), STRIPE_PRICE_*, allow-listed
 * user ids, OPTIONAL=<comma list of #if: tags to keep>. Secret values never go here: they are Secret Manager refs.
 * Refuses: an unfilled ${...}, a production project id, a non-DEV image registry, or a secret-looking value.
 */
import fs from "node:fs";

const [varsFile, image, out] = process.argv.slice(2);
if (!varsFile || !image || !out) {
  console.error("usage: render-service.mjs <vars-file> <image> <out.yaml>");
  process.exit(2);
}
const vars = {};
for (const line of fs.readFileSync(varsFile, "utf8").split(/\r?\n/)) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
  if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
vars.PROJECT_ID ??= "mindmosaic-dev";
vars.IMAGE = image;
vars.GIT_SHA_SHORT = (/:([0-9a-f]{7,40})$/.exec(image)?.[1] ?? "manual").slice(0, 12);

if (/prod/i.test(vars.PROJECT_ID)) throw new Error("PROJECT_ID looks like production");
if (!image.startsWith(`europe-west9-docker.pkg.dev/${vars.PROJECT_ID}/mindmosaic/web`)) throw new Error("image is not from the DEV registry");
for (const [k, v] of Object.entries(vars)) {
  if (/^(sk|rk)_(live|test)_|^whsec_|^sb_secret_|service_role|postgres(ql)?:\/\//.test(v)) throw new Error(`${k} looks like a secret; secrets belong in Secret Manager`);
}

const keep = new Set((vars.OPTIONAL ?? "").split(",").map((s) => s.trim()).filter(Boolean));
const rendered = fs
  .readFileSync(new URL("./service.yaml", import.meta.url), "utf8")
  .split(/\r?\n/)
  .filter((line) => {
    const tag = /#if:([a-z0-9-]+)\s*$/.exec(line)?.[1];
    return !tag || keep.has(tag);
  })
  .map((line) => line.replace(/\s+#if:[a-z0-9-]+\s*$/, ""))
  .join("\n")
  .replace(/\$\{([A-Z0-9_]+)\}/g, (all, name) => {
    if (vars[name] === undefined || vars[name] === "") throw new Error(`unfilled placeholder ${all}`);
    return vars[name];
  });
fs.writeFileSync(out, rendered);
console.log(`rendered ${out} (optional: ${[...keep].join(",") || "none"})`);
