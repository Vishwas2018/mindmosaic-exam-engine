#!/usr/bin/env node
/**
 * Admin MFA operations for the LOCAL stack or the DEV Supabase project (service role; production is refused).
 *
 *   node scripts/admin/admin-mfa.mjs --env <.env file> status
 *   node scripts/admin/admin-mfa.mjs --env <.env file> require-on  [--apply]
 *   node scripts/admin/admin-mfa.mjs --env <.env file> require-off --reason "<why>" [--apply]
 *   node scripts/admin/admin-mfa.mjs --env <.env file> reset-factors --email <address> --reason "<why>" [--apply]
 *
 * status         Shows the platform switch (security_settings.require_admin_mfa) and, for every active Admin grant,
 *                how many verified authenticator (TOTP) factors it has. Accounts are shown by a short id and email
 *                domain only.
 * require-on     Turns mandatory Admin MFA on. LOCKOUT GUARD: refuses unless EVERY active Admin has at least one
 *                verified factor. Revoke unused or fixture Admin grants first (manage-admin-role.mjs --revoke), or
 *                have each person enrol at /staff/mfa.
 * require-off    Turns it off again (the documented rollback).
 * reset-factors  Break-glass recovery for an Admin who has lost every authenticator: deletes that account's MFA
 *                factors so they can sign in and enrol a new one at /staff/mfa. Supabase TOTP has no recovery codes,
 *                so this, or a second enrolled authenticator, is the recovery path. The deletion is recorded in
 *                Supabase's own auth audit log.
 *
 * Every write is a dry run unless --apply is given. Never prints keys, secrets, TOTP seeds or full email addresses.
 */
import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";

const PROD_REF = "uermhsptduikehuyceiz";
const DEV_URL = "https://mfglzabnayacssgertat.supabase.co";
const LOCAL_URL = /^http:\/\/(127\.0\.0\.1|localhost):\d+$/;

const args = process.argv.slice(2);
const flag = (name) => args.indexOf(name);
const value = (name) => (flag(name) === -1 ? null : args[flag(name) + 1]);
const envPath = value("--env");
const command = args.find((a) => ["status", "require-on", "require-off", "reset-factors"].includes(a));
const apply = flag("--apply") !== -1;
const reason = value("--reason")?.trim() ?? "";
const email = value("--email")?.trim().toLowerCase() ?? "";

function usage(message) {
  if (message) console.error(`ABORT: ${message}`);
  console.error("usage: admin-mfa.mjs --env <.env file> status|require-on|require-off|reset-factors [--email <address>] [--reason \"<why>\"] [--apply]");
  process.exit(2);
}
if (!envPath || !command) usage();
if ((command === "require-off" || command === "reset-factors") && reason.length < 5) usage("--reason of at least 5 characters is required.");
if (command === "reset-factors" && !email) usage("--email is required for reset-factors.");

const env = {};
for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const url = (env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "");
if (url.includes(PROD_REF)) usage("this is the PRODUCTION project. Production MFA changes need their own owner-approved run.");
if (url !== DEV_URL && !LOCAL_URL.test(url)) usage("the env file is bound to neither the local stack nor the DEV project.");
if (!env.SUPABASE_SERVICE_ROLE_KEY) usage("the env file has no service role key.");
const target = url === DEV_URL ? "DEV (mfglzabnayacssgertat)" : `LOCAL (${url})`;

const db = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const mask = (u) => `${u.id.slice(0, 8)}… @${(u.email ?? "").split("@")[1] ?? "?"}`;

async function allUsers() {
  const users = [];
  for (let page = 1; ; page += 1) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    users.push(...data.users);
    if (data.users.length < 200) break;
  }
  return users;
}

async function verifiedFactorCount(userId) {
  const { data, error } = await db.auth.admin.mfa.listFactors({ userId });
  if (error) throw error;
  return (data.factors ?? []).filter((f) => f.status === "verified").length;
}

async function readSwitch() {
  const { data, error } = await db.from("security_settings").select("bool_value").eq("key", "require_admin_mfa").maybeSingle();
  if (error) throw new Error(`cannot read security_settings: ${error.message}`);
  return data?.bool_value === true;
}

async function activeAdmins(users) {
  const { data, error } = await db.from("user_roles").select("user_id").eq("role", "admin").is("revoked_at", null);
  if (error) throw new Error(`cannot read user_roles: ${error.message}`);
  const byId = new Map(users.map((u) => [u.id, u]));
  const rows = [];
  for (const { user_id } of data) {
    const user = byId.get(user_id);
    rows.push({ user, label: user ? mask(user) : `${user_id.slice(0, 8)}… (no auth user)`, factors: user ? await verifiedFactorCount(user.id) : 0 });
  }
  return rows;
}

async function writeSwitch(on) {
  const { error } = await db.from("security_settings").upsert({ key: "require_admin_mfa", bool_value: on, updated_at: new Date().toISOString() });
  if (error) throw new Error(`cannot write security_settings: ${error.message}`);
}

const users = await allUsers();
console.log(`Target: ${target}`);

if (command === "status") {
  console.log(`require_admin_mfa: ${(await readSwitch()) ? "ON" : "off"}`);
  for (const row of await activeAdmins(users)) console.log(`  admin ${row.label}: ${row.factors} verified authenticator(s)`);
  process.exit(0);
}

if (command === "require-on") {
  const admins = await activeAdmins(users);
  const missing = admins.filter((a) => a.factors < 1);
  if (missing.length > 0) {
    console.error(`REFUSED (lockout guard): ${missing.length} of ${admins.length} active Admin account(s) have no verified authenticator:`);
    for (const a of missing) console.error(`  ${a.label}`);
    console.error("Have each person enrol at /staff/mfa, or revoke grants that are no longer used, then try again.");
    process.exit(1);
  }
  console.log(`All ${admins.length} active Admin account(s) have a verified authenticator.`);
  if (!apply) { console.log("Dry run only. Re-run with --apply to turn mandatory Admin MFA on."); process.exit(0); }
  await writeSwitch(true);
  console.log(`require_admin_mfa: ${(await readSwitch()) ? "ON" : "off"} (re-read)`);
  process.exit(0);
}

if (command === "require-off") {
  console.log(`Turning mandatory Admin MFA off. Reason: ${reason}`);
  if (!apply) { console.log("Dry run only. Re-run with --apply to write."); process.exit(0); }
  await writeSwitch(false);
  console.log(`require_admin_mfa: ${(await readSwitch()) ? "ON" : "off"} (re-read)`);
  process.exit(0);
}

if (command === "reset-factors") {
  const matches = users.filter((u) => (u.email ?? "").toLowerCase() === email);
  if (matches.length !== 1) { console.error(`ABORT: expected exactly one account for that email, found ${matches.length}.`); process.exit(1); }
  const user = matches[0];
  const { data, error } = await db.auth.admin.mfa.listFactors({ userId: user.id });
  if (error) throw error;
  const factors = data.factors ?? [];
  console.log(`Account ${mask(user)} has ${factors.length} MFA factor(s). Reason: ${reason}`);
  if (factors.length === 0) { console.log("Nothing to reset."); process.exit(0); }
  if (!apply) { console.log("Dry run only. Re-run with --apply to delete them; the person then enrols again at /staff/mfa."); process.exit(0); }
  for (const factor of factors) {
    const { error: deleteError } = await db.auth.admin.mfa.deleteFactor({ userId: user.id, id: factor.id });
    if (deleteError) { console.error(`FAILED on one factor: ${deleteError.message}`); process.exit(1); }
  }
  console.log(`Deleted ${factors.length} factor(s). Remaining: ${(await db.auth.admin.mfa.listFactors({ userId: user.id })).data?.factors?.length ?? "unknown"}`);
  process.exit(0);
}
