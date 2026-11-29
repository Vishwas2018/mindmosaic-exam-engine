#!/usr/bin/env node
/**
 * Prepares the Stripe SANDBOX for billing readiness against the Cloud Run DEV service. Cloud Run counterpart of
 * configure-preview.mjs (which edits Vercel env and is left untouched).
 *
 *   node scripts/billing-readiness/configure-cloudrun.mjs <key-file> <cloud-run-url>
 *
 * <key-file> is a local, untracked env file holding the sandbox secret key:  STRIPE_SECRET_KEY=sk_test_...
 *
 * Hard guards (any failure aborts before anything is written): TEST key only; /v1/account must be the sandbox
 * acct_1StznKDtPH5dvWkm; the URL must be a mindmosaic-dev run.app service. Nothing is written to Google Cloud or
 * Vercel: the signing secret goes to a local 0600 file and the command that loads it into Secret Manager is printed
 * WITHOUT the value, for the owner to run.
 *
 * Idempotent: resolves the four prices by lookup key, creates or reuses ONE webhook endpoint tagged
 * mindmosaic_platform=cloudrun, and creates the default customer-portal configuration if none exists.
 * The webhook path is allow-listed by the app's edge gate (it verifies the Stripe signature itself), so no bypass
 * token is appended to the endpoint URL.
 */
import fs from "node:fs";

const SANDBOX_ACCOUNT = "acct_1StznKDtPH5dvWkm";
const WEBHOOK_EVENTS = [
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.payment_failed",
  "invoice.paid",
];
const LOOKUPS = [
  "mindmosaic_individual_monthly",
  "mindmosaic_individual_annual",
  "mindmosaic_family_monthly",
  "mindmosaic_family_annual",
];

function abort(message) {
  console.error(`ABORT: ${message}`);
  process.exit(2);
}

const [keyFile, serviceUrl] = process.argv.slice(2);
if (!keyFile || !serviceUrl) abort("usage: configure-cloudrun.mjs <key-file> <cloud-run-url>");
if (!/^https:\/\/mindmosaic-dev-[a-z0-9-]+\.(?:[a-z0-9-]+\.)?run\.app$/.test(serviceUrl)) {
  abort("second argument must be the mindmosaic-dev Cloud Run URL");
}
const keyEnv = {};
for (const line of fs.readFileSync(keyFile, "utf8").split(/\r?\n/)) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
  if (m) keyEnv[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const KEY = keyEnv.STRIPE_SECRET_KEY ?? "";
if (!/^(sk|rk)_test_[A-Za-z0-9]+$/.test(KEY)) abort("STRIPE_SECRET_KEY must be a Stripe TEST-mode key");

const auth = { Authorization: `Bearer ${KEY}` };
async function stripe(method, path, form) {
  const res = await fetch(`https://api.stripe.com${path}`, {
    method,
    headers: { ...auth, ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
    body: form ? new URLSearchParams(form) : undefined,
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`Stripe ${method} ${path}: ${body?.error?.message ?? res.status}`);
  return body;
}

const account = await stripe("GET", "/v1/account");
if (account.id !== SANDBOX_ACCOUNT) abort(`key belongs to ${account.id}, not the sandbox ${SANDBOX_ACCOUNT}`);
const probe = await stripe("GET", "/v1/prices?limit=1");
if (probe.data[0] && probe.data[0].livemode !== false) abort("probe object is live-mode");
console.log(`Stripe: ${account.id} (sandbox, test mode) verified`);

const ids = [];
for (const lookup of LOOKUPS) {
  const list = await stripe("GET", `/v1/prices?lookup_keys[]=${lookup}&active=true`);
  if (!list.data[0]) abort(`no active price with lookup key ${lookup}; run the catalogue setup first`);
  ids.push(`${lookup}=${list.data[0].id}`);
}
console.log(`Prices resolved (set these as plain STRIPE_PRICE_* env vars, they are not secrets):\n  ${ids.join("\n  ")}`);

const endpointUrl = `${serviceUrl}/api/stripe/webhook`;
const endpoints = await stripe("GET", "/v1/webhook_endpoints?limit=100");
const existing = endpoints.data.find((e) => e.metadata?.mindmosaic_platform === "cloudrun");
if (existing) {
  await stripe("POST", `/v1/webhook_endpoints/${existing.id}`, { url: endpointUrl });
  console.log(`Webhook: reusing ${existing.id}; the signing secret is only shown at creation (roll it in the Stripe dashboard if lost)`);
} else {
  const form = new URLSearchParams();
  form.append("url", endpointUrl);
  form.append("description", "MindMosaic DEV Cloud Run");
  form.append("metadata[mindmosaic_platform]", "cloudrun");
  for (const ev of WEBHOOK_EVENTS) form.append("enabled_events[]", ev);
  const res = await fetch("https://api.stripe.com/v1/webhook_endpoints", {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/x-www-form-urlencoded" },
    body: form,
  });
  const created = await res.json();
  if (!res.ok) abort(`webhook create failed: ${created?.error?.message}`);
  const out = keyFile.replace(/[^\/]+$/, "webhook-secret-cloudrun.env");
  fs.writeFileSync(out, `STRIPE_WEBHOOK_SECRET=${created.secret}\n`, { mode: 0o600 });
  console.log(`Webhook: created ${created.id}; signing secret saved to ${out} (not printed)`);
  console.log(
    `Load it into Secret Manager yourself (value stays out of this log):\n` +
      `  grep ^STRIPE_WEBHOOK_SECRET= "${out}" | cut -d= -f2- | tr -d '\r\n' | gcloud secrets versions add mm-dev-stripe-webhook-secret --data-file=-`,
  );
}

const portals = await stripe("GET", "/v1/billing_portal/configurations?is_default=true&limit=1");
if (portals.data[0]) {
  console.log(`Portal: default configuration ${portals.data[0].id} present`);
} else {
  const created = await stripe("POST", "/v1/billing_portal/configurations", {
    "business_profile[headline]": "Manage your MindMosaic plan",
    "features[customer_update][enabled]": "true",
    "features[customer_update][allowed_updates][]": "email",
    "features[invoice_history][enabled]": "true",
    "features[payment_method_update][enabled]": "true",
    "features[subscription_cancel][enabled]": "true",
    "features[subscription_cancel][mode]": "at_period_end",
  });
  console.log(`Portal: created ${created.id}`);
}
console.log("Done. Double delivery: while the Vercel DEV webhook endpoint is also live, every test event is delivered to both. Run W1-W4 against one platform at a time.");
