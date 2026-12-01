"use client";

import { useEffect, useState, type ComponentType } from "react";

import { useAuth } from "@/features/auth";

import { discardEarlyUatErrors, installEarlyUatErrorBuffer } from "../utils/early-errors";
import type { UatSessionConfig } from "./UatAssistantShell";

function hasLikelyTesterContext(): boolean {
  if (typeof window === "undefined") return false;
  const hasHint = typeof document !== "undefined" && /(?:^|;\s*)mm_uat_hint=1(?:;|$)/.test(document.cookie);
  const isDevUat = window.location.pathname.startsWith("/dev/uat");
  const isDev = process.env.NODE_ENV === "development";
  return hasHint || isDevUat || isDev;
}

// Install passive pre-shell error listener as early as module evaluation ONLY when a tester hint cookie or dev route is active.
if (typeof window !== "undefined" && hasLikelyTesterContext()) {
  installEarlyUatErrorBuffer();
}

/**
 * Tiny client bootstrapper (~1.5 KB) mounted in RootLayout on non-production builds.
 *
 * Keeps statically prerendered routes (`/`, `/exam`, `/results`, `/showcase`)
 * completely untouched on cold load: nothing from the UAT Assistant UI, IndexedDB
 * store, or canvas annotator is downloaded unless `/api/uat/session` confirms
 * both a DEV environment and a verified admin/tester session.
 */
export function UatAssistantBootstrap() {
  const { user, status } = useAuth();
  const [sessionConfig, setSessionConfig] = useState<UatSessionConfig | null>(null);
  const [ShellComponent, setShellComponent] = useState<
    ComponentType<{ config: UatSessionConfig; onSessionEnded?: () => void }> | null
  >(null);

  const userId = user?.id ?? null;

  useEffect(() => {
    // Wait until initial auth state resolves when Supabase is configured so we don't fire twice on boot.
    if (status === "loading") return;

    const likelyTester = hasLikelyTesterContext();

    // Zero network requests, zero dynamic imports, and zero state churn for ordinary anonymous visitors.
    if (!userId && !likelyTester) {
      discardEarlyUatErrors();
      return;
    }

    installEarlyUatErrorBuffer();

    let cancelled = false;
    fetch("/api/uat/session", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as ({ enabled: true } & UatSessionConfig) | { enabled: false };
      })
      .then(async (data) => {
        if (cancelled) return;
        if (!data || !data.enabled) {
          discardEarlyUatErrors();
          setSessionConfig(null);
          return;
        }
        const mod = await import("./UatAssistantShell");
        if (cancelled) return;
        setShellComponent(() => mod.UatAssistantShell);
        setSessionConfig({
          primaryRole: data.primaryRole,
          entitledRoles: data.entitledRoles,
          aiConfigured: data.aiConfigured,
          githubConfigured: data.githubConfigured,
          githubRepo: data.githubRepo,
          commitSha: data.commitSha,
          deploymentEnv: data.deploymentEnv,
        });
      })
      .catch(() => {
        if (!cancelled) {
          discardEarlyUatErrors();
          setSessionConfig(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [userId, status]);

  if (!sessionConfig || !ShellComponent) return null;
  return (
    <ShellComponent
      config={sessionConfig}
      onSessionEnded={() => {
        discardEarlyUatErrors();
        setSessionConfig(null);
      }}
    />
  );
}
