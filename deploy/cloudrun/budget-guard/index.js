// OPTIONAL kill switch for MindMosaic DEV (not deployed by default; see docs/cloudrun/COST-CONTROL.md).
// Trigger: the Pub/Sub topic a Google Cloud budget publishes to. When spend reaches the threshold it removes public
// invocation (allUsers -> roles/run.invoker) from the one DEV service. Reversible: re-add the binding.
// Dependency-free: metadata-server token plus the Cloud Run Admin REST API.
// Its service account needs only run.services.getIamPolicy and run.services.setIamPolicy on this one service.
const { PROJECT_ID, REGION = "europe-west9", SERVICE = "mindmosaic-dev", THRESHOLD_FRACTION = "1.0" } = process.env;

async function token() {
  const r = await fetch("http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token", {
    headers: { "Metadata-Flavor": "Google" },
  });
  return (await r.json()).access_token;
}

/** Pure decision, exported for tests. Fails safe: malformed input never cuts and never throws. */
export function shouldCut(message, thresholdFraction = Number(THRESHOLD_FRACTION)) {
  const cost = Number(message?.costAmount);
  const budget = Number(message?.budgetAmount);
  return Number.isFinite(cost) && Number.isFinite(budget) && budget > 0 && cost / budget >= thresholdFraction;
}

export function withoutPublicInvoker(policy) {
  const bindings = (policy.bindings ?? [])
    .map((b) => ({ ...b, members: (b.members ?? []).filter((m) => m !== "allUsers") }))
    .filter((b) => b.members.length > 0);
  return { ...policy, bindings };
}

export async function budgetGuard(event) {
  const message = JSON.parse(Buffer.from(event.data.message.data, "base64").toString());
  if (!shouldCut(message)) return;
  const base = `https://run.googleapis.com/v2/projects/${PROJECT_ID}/locations/${REGION}/services/${SERVICE}`;
  const headers = { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json" };
  const policy = await (await fetch(`${base}:getIamPolicy`, { headers })).json();
  const res = await fetch(`${base}:setIamPolicy`, { method: "POST", headers, body: JSON.stringify({ policy: withoutPublicInvoker(policy) }) });
  console.log(JSON.stringify({ severity: "WARNING", message: "budget guard removed public invoker", status: res.status }));
}
