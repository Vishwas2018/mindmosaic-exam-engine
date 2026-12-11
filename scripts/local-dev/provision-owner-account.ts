/**
 * Provisions or refreshes the owner's dedicated LOCAL Parent + Admin dual-role account
 * against the local Supabase Docker stack (127.0.0.1:56321).
 *
 * Security guarantees:
 *   - Hard-refuses any Supabase URL whose hostname is not 127.0.0.1 or localhost
 *     (never contacts DEV mfglzabnayacssgertat or PROD uermhsptduikehuyceiz).
 *   - Generates cryptographically random credentials (24-char password + child PINs)
 *     and writes them ONLY to ~/.mindmosaic-dev/local-owner-admin.env with owner-only
 *     permissions (POSIX 0600 + Windows icacls inheritance stripped).
 *   - Never logs passwords, PINs, or tokens to stdout/stderr.
 *   - Grants Admin via the audited `grant_admin_role` RPC while preserving
 *     `profiles.role = 'parent'` so WorkspaceSwitcher operates identically to production RBAC.
 */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { createClient } from "@supabase/supabase-js";

import {
  buildAliasEmail,
  formatLoginCode,
  generateLoginCode,
  generatePin,
  normalizeLoginCode,
} from "../../src/features/auth/student-alias";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

const host = (() => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
})();

if (host !== "127.0.0.1" && host !== "localhost") {
  throw new Error(
    `Refusing to run: NEXT_PUBLIC_SUPABASE_URL must target 127.0.0.1 or localhost (got "${host || "unset"}").`,
  );
}
if (!serviceKey) {
  throw new Error("SUPABASE_SERVICE_ROLE_KEY is required (local Supabase demo service key).");
}

const VAULT_DIR = path.join(os.homedir(), ".mindmosaic-dev");
const VAULT_FILE =
  process.env.MM_LOCAL_OWNER_ENV_FILE?.trim() || path.join(VAULT_DIR, "local-owner-admin.env");
const ROTATE_PASSWORD = process.argv.includes("--rotate-password");

function generateStrongPassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%^&*-_=+";
  const all = upper + lower + digits + symbols;
  const bytes = randomBytes(24);
  const chars = [
    upper[bytes[0]! % upper.length]!,
    lower[bytes[1]! % lower.length]!,
    digits[bytes[2]! % digits.length]!,
    symbols[bytes[3]! % symbols.length]!,
  ];
  for (let i = 4; i < 24; i += 1) {
    chars.push(all[bytes[i]! % all.length]!);
  }
  // Fisher-Yates shuffle using fresh random bytes
  const shuffleBytes = randomBytes(chars.length);
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = shuffleBytes[i]! % (i + 1);
    const tmp = chars[i]!;
    chars[i] = chars[j]!;
    chars[j] = tmp;
  }
  return chars.join("");
}

function parseEnvFile(filePath: string): Record<string, string> {
  if (!fs.existsSync(filePath)) return {};
  const out: Record<string, string> = {};
  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const idx = line.indexOf("=");
    if (idx <= 0) continue;
    out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return out;
}

function lockWindowsAcl(targetPath: string): void {
  if (process.platform !== "win32") return;
  const username = process.env.USERNAME || os.userInfo().username;
  if (!username) return;
  try {
    execFileSync("icacls", [targetPath, "/inheritance:r", "/grant:r", `${username}:(R,W)`], {
      stdio: "ignore",
    });
  } catch {
    // Best-effort ACL tightening on Windows filesystems.
  }
}

const admin = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function findUserByEmail(email: string) {
  const target = email.toLowerCase();
  const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) throw error;
  return data.users.find((u) => u.email?.toLowerCase() === target) ?? null;
}

async function ensureChildAccount(opts: {
  parentId: string;
  displayName: string;
  yearLevel: 3 | 5;
  existingCode?: string;
  existingPin?: string;
}): Promise<{ formattedCode: string; pin: string; childId: string }> {
  const rawCode =
    opts.existingCode && normalizeLoginCode(opts.existingCode).length === 8
      ? normalizeLoginCode(opts.existingCode)
      : generateLoginCode();
  const pin = opts.existingPin && /^\d{6}$/.test(opts.existingPin) ? opts.existingPin : generatePin();
  const aliasEmail = buildAliasEmail(rawCode);

  const existing = await findUserByEmail(aliasEmail);
  let childId: string;
  if (existing) {
    childId = existing.id;
    const { error } = await admin.auth.admin.updateUserById(childId, {
      password: pin,
      email_confirm: true,
      user_metadata: { display_name: opts.displayName, role: "student" },
    });
    if (error) throw new Error(`Failed updating child ${opts.displayName}: ${error.message}`);
  } else {
    const { data, error } = await admin.auth.admin.createUser({
      email: aliasEmail,
      password: pin,
      email_confirm: true,
      user_metadata: { display_name: opts.displayName, role: "student" },
    });
    if (error || !data.user) {
      throw new Error(`Failed creating child ${opts.displayName}: ${error?.message}`);
    }
    childId = data.user.id;
  }

  const { error: profileError } = await admin
    .from("profiles")
    .update({
      display_name: opts.displayName,
      year_level: opts.yearLevel,
      onboarding_completed_at: new Date().toISOString(),
      diagnostic_completed_at: new Date().toISOString(),
      interests: ["Mathematics", "Reading"],
      weekly_goal_minutes: 60,
    })
    .eq("id", childId);
  if (profileError) throw new Error(`Child profile update failed: ${profileError.message}`);

  const { error: linkError } = await admin
    .from("parent_children")
    .upsert({ parent_id: opts.parentId, child_id: childId }, { onConflict: "parent_id,child_id" });
  if (linkError) throw new Error(`Parent-child link failed: ${linkError.message}`);

  return { formattedCode: formatLoginCode(rawCode), pin, childId };
}

async function main(): Promise<void> {
  fs.mkdirSync(VAULT_DIR, { recursive: true, mode: 0o700 });
  const existingEnv = parseEnvFile(VAULT_FILE);

  const ownerEmail = existingEnv.LOCAL_OWNER_EMAIL || "vish@mindmosaic.local";
  const ownerName = existingEnv.LOCAL_OWNER_DISPLAY_NAME || "Vish";
  const ownerPassword =
    !ROTATE_PASSWORD && existingEnv.LOCAL_OWNER_PASSWORD && existingEnv.LOCAL_OWNER_PASSWORD.length >= 16
      ? existingEnv.LOCAL_OWNER_PASSWORD
      : generateStrongPassword();

  const existingOwner = await findUserByEmail(ownerEmail);
  let ownerId: string;
  if (existingOwner) {
    ownerId = existingOwner.id;
    const { error } = await admin.auth.admin.updateUserById(ownerId, {
      password: ownerPassword,
      email_confirm: true,
      user_metadata: { display_name: ownerName, role: "parent" },
    });
    if (error) throw new Error(`Failed updating owner auth user: ${error.message}`);
  } else {
    const { data, error } = await admin.auth.admin.createUser({
      email: ownerEmail,
      password: ownerPassword,
      email_confirm: true,
      user_metadata: { display_name: ownerName, role: "parent" },
    });
    if (error || !data.user) throw new Error(`Failed creating owner auth user: ${error?.message}`);
    ownerId = data.user.id;
  }

  // Ensure primary role remains 'parent' and account is active (not revoked).
  const { error: ownerProfileError } = await admin
    .from("profiles")
    .update({ display_name: ownerName, role: "parent", access_revoked_at: null })
    .eq("id", ownerId);
  if (ownerProfileError) throw new Error(`Owner profile update failed: ${ownerProfileError.message}`);

  // Grant active Admin entitlement via the audited service-role RPC (dual-role Parent + Admin).
  const grant = await admin.rpc("grant_admin_role", {
    p_user: ownerId,
    p_actor: "local-dev:provision-owner",
    p_reason: "Dedicated local Parent + Admin account for owner manual UAT",
  });
  if (grant.error) throw new Error(`grant_admin_role failed: ${grant.error.message}`);

  // Activate a Family subscription so Parent + linked Student portals work under BILLING_ENFORCEMENT_ENABLED=true.
  const { error: subError } = await admin
    .from("subscriptions")
    .update({
      status: "active",
      plan: "family_monthly",
      current_period_end: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
    })
    .eq("parent_id", ownerId);
  if (subError) throw new Error(`Owner subscription update failed: ${subError.message}`);

  const childY3 = await ensureChildAccount({
    parentId: ownerId,
    displayName: "Maya",
    yearLevel: 3,
    existingCode: existingEnv.LOCAL_OWNER_CHILD_Y3_CODE,
    existingPin: existingEnv.LOCAL_OWNER_CHILD_Y3_PIN,
  });

  const childY5 = await ensureChildAccount({
    parentId: ownerId,
    displayName: "Leo",
    yearLevel: 5,
    existingCode: existingEnv.LOCAL_OWNER_CHILD_Y5_CODE,
    existingPin: existingEnv.LOCAL_OWNER_CHILD_Y5_PIN,
  });

  const fileContents = [
    "# Dedicated LOCAL-ONLY owner Parent + Admin credentials (127.0.0.1:56321 only).",
    "# Never commit or share this file. Restricted to the local Windows user.",
    `LOCAL_OWNER_EMAIL=${ownerEmail}`,
    `LOCAL_OWNER_DISPLAY_NAME=${ownerName}`,
    `LOCAL_OWNER_PASSWORD=${ownerPassword}`,
    `LOCAL_OWNER_USER_ID=${ownerId}`,
    `LOCAL_OWNER_CHILD_Y3_NAME=Maya`,
    `LOCAL_OWNER_CHILD_Y3_CODE=${childY3.formattedCode}`,
    `LOCAL_OWNER_CHILD_Y3_PIN=${childY3.pin}`,
    `LOCAL_OWNER_CHILD_Y5_NAME=Leo`,
    `LOCAL_OWNER_CHILD_Y5_CODE=${childY5.formattedCode}`,
    `LOCAL_OWNER_CHILD_Y5_PIN=${childY5.pin}`,
    "",
  ].join("\n");

  fs.writeFileSync(VAULT_FILE, fileContents, { encoding: "utf8", mode: 0o600 });
  lockWindowsAcl(VAULT_FILE);

  console.log(
    JSON.stringify(
      {
        ok: true,
        supabaseTarget: url,
        ownerEmail,
        ownerUserId: ownerId,
        primaryRole: "parent",
        adminGrantResult: grant.data,
        subscription: "active (family_monthly)",
        childrenProvisioned: [
          { name: "Maya", yearLevel: 3, loginCode: childY3.formattedCode },
          { name: "Leo", yearLevel: 5, loginCode: childY5.formattedCode },
        ],
        credentialsStoredAt: VAULT_FILE,
      },
      null,
      2,
    ),
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
