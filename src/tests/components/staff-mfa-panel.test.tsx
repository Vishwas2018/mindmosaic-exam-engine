import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Found while restoring the local environment (2026-12-07): every visit to /staff/mfa by an Admin without a verified
 * authenticator enrolled a NEW unverified factor. An abandoned setup therefore broke the next attempt (same-day
 * friendly name) and piled factors up towards the per-user limit. The panel now removes abandoned (unverified) TOTP
 * factors before it starts a fresh setup, and never touches a verified one.
 */

const mfa = vi.hoisted(() => ({
  listFactors: vi.fn(),
  enroll: vi.fn(),
  unenroll: vi.fn(),
  challengeAndVerify: vi.fn(),
}));

vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { mfa } }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }) }));

import { StaffMfaPanel } from "@/features/auth/components/StaffMfaPanel";

const ENROLLED = { data: { id: "new-factor", totp: { qr_code: "data:image/svg+xml;utf8,<svg/>", secret: "SECRET" } }, error: null };

describe("StaffMfaPanel enrolment", () => {
  beforeEach(() => {
    for (const fn of Object.values(mfa)) fn.mockReset();
    mfa.enroll.mockResolvedValue(ENROLLED);
    mfa.unenroll.mockResolvedValue({ data: {}, error: null });
  });

  it("clears an abandoned unverified factor before starting a new setup", async () => {
    mfa.listFactors.mockResolvedValue({
      data: { totp: [], all: [{ id: "stale", factor_type: "totp", status: "unverified" }] },
      error: null,
    });
    render(<StaffMfaPanel next="/admin" />);
    await waitFor(() => expect(mfa.enroll).toHaveBeenCalledTimes(1));
    expect(mfa.unenroll).toHaveBeenCalledWith({ factorId: "stale" });
    expect(mfa.unenroll.mock.invocationCallOrder[0]).toBeLessThan(mfa.enroll.mock.invocationCallOrder[0]!);
    expect(await screen.findByText("Set up your authenticator")).toBeInTheDocument();
  });

  it("asks for a code, and removes nothing, when a verified authenticator exists", async () => {
    mfa.listFactors.mockResolvedValue({
      data: {
        totp: [{ id: "good", factor_type: "totp", status: "verified" }],
        all: [{ id: "good", factor_type: "totp", status: "verified" }],
      },
      error: null,
    });
    render(<StaffMfaPanel next="/admin" />);
    expect(await screen.findByText("Enter your code")).toBeInTheDocument();
    expect(mfa.unenroll).not.toHaveBeenCalled();
    expect(mfa.enroll).not.toHaveBeenCalled();
  });

  it("enrols directly when there is nothing to clean up", async () => {
    mfa.listFactors.mockResolvedValue({ data: { totp: [], all: [] }, error: null });
    render(<StaffMfaPanel next="/admin" />);
    await waitFor(() => expect(mfa.enroll).toHaveBeenCalledTimes(1));
    expect(mfa.unenroll).not.toHaveBeenCalled();
  });
});
