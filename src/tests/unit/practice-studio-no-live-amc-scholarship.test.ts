import { describe, expect, it } from "vitest";

import { PROGRAMS } from "@/features/catalogue/catalogue";
import { resolveProgramStatuses } from "@/features/taxonomy/coverage";

/**
 * Tripwire, not a policy. Promotion in `resolveProgramStatuses` counts what
 * the bank SERVES, not what is APPROVED, and every programme gate is in
 * `report` mode. AMC-style went live on 2026-12-11 by owner decision
 * (ADR-018), once every question in both banks was approved. A style going live
 * is a governance decision (AGENTS.md rule 8), not a content-count side effect.
 */
describe("AMC-style is live for Years 3 and 5 only, by owner decision", () => {
  const resolved = resolveProgramStatuses(PROGRAMS);

  it("has scoped AMC-style cells to guard", () => {
    expect(resolved.some((p) => p.scope?.examStyle === "amc_style")).toBe(true);
  });

  it("opens exactly the Year 3 and Year 5 amc_style cells", () => {
    const live = resolved.filter((p) => p.scope?.examStyle === "amc_style" && p.status === "live");
    expect(live.map((p) => p.scope?.yearLevel).sort()).toEqual([3, 5]);
  });

  it("keeps every scholarship_style cell coming_soon", () => {
    const live = resolved.filter((p) => p.scope?.examStyle === "scholarship_style" && p.status === "live");
    expect(live.map((p) => p.id)).toEqual([]);
  });

  it("keeps the unscoped australian-maths-competition card coming_soon", () => {
    const card = resolved.find((p) => p.slug === "australian-maths-competition");
    expect(card?.status).toBe("coming_soon");
  });
});
