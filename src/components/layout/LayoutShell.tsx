"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * Centralised layout shell for product pages.
 *
 * Replaces ad-hoc `max-w-*` / `site-width` / inline container classes
 * across shells and pages with a single, consistent layout primitive.
 *
 * Variants:
 *  - "standard" (default): max 1440px — general product pages
 *  - "wide": max 1800px — dashboards, tables, results that benefit from width
 *  - "fluid": available workspace width — Admin Portal, data-intensive screens
 *
 * All variants respect the centralised gutter tokens (32/24/16px) and
 * responsive breakpoints. No design-system colours, radii, fonts or motion
 * are changed — only containing width.
 */
export interface LayoutShellProps {
  /** Layout variant. Defaults to "standard". */
  variant?: "standard" | "wide" | "fluid";
  /** Additional class names. */
  className?: string;
  children: ReactNode;
  /** Id for the main landmark (defaults to "main-content"). */
  mainId?: string;
  /** Accessible label for the main landmark. */
  "aria-label"?: string;
}

export function LayoutShell({
  variant = "standard",
  className,
  children,
  mainId = "main-content",
  "aria-label": ariaLabel,
}: LayoutShellProps) {
  const containerClass = cn(
    variant === "wide" ? "mm-container-wide" : variant === "fluid" ? "mm-container-fluid" : "mm-container-standard",
    className,
  );

  return (
    <main id={mainId} aria-label={ariaLabel} className={containerClass}>
      {children}
    </main>
  );
}
