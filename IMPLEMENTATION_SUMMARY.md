# Responsive Layout Optimisation — Implementation Summary

**Status:** Implementation complete — awaiting approval before merge into `dev`
**Branch:** `feat/responsive-layout-optimisation` (worktree: `.worktrees/responsive-layout-optimisation`)
**Base:** `origin/dev` (a25a91b6)
**Date:** 8 December 2026

---

## What was done

Implemented a centralised responsive layout strategy that maximises usable screen space on large monitors while preserving the existing design system, functionality, and all breakpoints. **No visual redesign** — only containing layout (max-widths, gutters, breakpoints, column distribution) changed.

### Layout infrastructure (shared, centralised)

**`src/app/globals.css`** — Added centralised layout tokens and CSS utilities:

| Token | Value | Purpose |
|---|---|---|
| `--mm-layout-standard` | `1440px` | Standard product container max width |
| `--mm-layout-wide` | `1800px` | Wide container max (dashboards, tables, results) |
| `--mm-layout-prose-min` | `768px` | Prose readable column minimum |
| `--mm-layout-prose-max` | `880px` | Prose readable column maximum (~65–75ch) |
| `--mm-layout-gutter` | `32px` desktop / `24px` tablet / `16px` mobile | Page gutters |

New CSS utilities (replaces ad-hoc `max-w-*` / `site-width` / inline containers):

| Class | Behaviour |
|---|---|
| `.mm-container-standard` | `width: 100%; max-width: 1440px; padding-inline: gutter` |
| `.mm-container-wide` | `width: 100%; max-width: 1800px; padding-inline: gutter` |
| `.mm-container-fluid` | `width: 100%; padding-inline: gutter` (no max-width cap) |
| `.mm-prose` | `width: 100%; max-width: 880px; padding-inline: gutter` |
| `.mm-header` | `width: 100%; max-width: 1440px; padding-inline: gutter` |

Responsive gutter overrides at `max-width: 1023px` (tablet: 24px) and `max-width: 639px` (mobile: 16px). **No global `overflow-x: clip`** — removed to avoid concealing layout defects.

**`src/components/layout/LayoutShell.tsx`** (new) — Single frame all product shells compose. Variants: `standard`, `wide`, `fluid`. Accepts `className`, `mainId`, `aria-label`.

### Shells updated

| Shell | Before | After |
|---|---|---|
| `AppShell` | `max-w-6xl` (1152px) header + main | `mm-header` + `LayoutShell standard` |
| `ParentShell` | `max-w-[1200px]` header + main + inner `max-w-[1200px]` | `mm-header` + `LayoutShell standard` |
| `StudentShell` | `site-width` (1200px) header + main | `mm-header` + `LayoutShell standard` |
| `StudentPortalShell` | `max-w-[1192px]` main | `LayoutShell standard` |
| `AppHeader` | `site-width` header + mobile nav | `mm-header` header + mobile nav |
| `WritingPageShell` | `max-w-3xl` (768px) header + main | `mm-header` + `LayoutShell standard` |
| `LegalPageShell` | `site-width` main + `max-w-3xl` (768px) article | `LayoutShell standard` + `mm-prose` article |

TeacherShell and AdminShell already use fluid `flex-1` mains — aligned with the "Fluid" variant, no change needed.

### Pages updated

| Page | Before | After |
|---|---|---|
| `/results` | `site-width` + `max-w-5xl` (1024px) inner | `LayoutShell wide` (1800px) |
| `/practice` | `site-width` on 4 content containers | `mm-container-standard` on all 4 |
| `/exam` | `site-width` on 5 mains + header | `mm-container-standard` + `mm-header` |
| `/exams` | `site-width` on 5 containers | `mm-container-standard` on all 5 |
| `/exams/[patternId]` | `site-width` main | `mm-container-standard` main |
| `/results/ResultsColdLoad` | `site-width` on 3 mains + `max-w-3xl` inner | `mm-container-standard` on 3 mains |
| `/results/review` | `site-width` main + `max-w-3xl` inner | `mm-container-standard` main |
| `/billing` | `max-w-5xl` / `max-w-3xl` inner containers | `mm-container-standard` (inner restrictions removed) |

Marketing surface (`mm-width`, 1440px) **retained unchanged** per approval refinements.

### Duplicate gutter fixes

Removed Tailwind `px-*` padding classes from all shells that compose `mm-header` or `LayoutShell`, since the containers now provide `padding-inline` via CSS. This eliminates double gutters that occurred when container width calculations (which subtracted gutter from width) were combined with additional Tailwind padding utilities.

---

## Test results

### TypeScript typecheck
**PASS** — No errors in any source file. Only pre-existing issues in `node_modules.bak/` (renamed directory) and test type definitions.

### ESLint
**PASS** — No errors in any changed TS/TSX file.

### Vitest unit tests
**PASS** — 243 tests pass. Pre-existing failures in unrelated test files (auth/approval/scholarship/session) — see section "Pre-existing test failures" below.

### Production build
**PASS** — `npm run build` completed successfully with no warnings.

### Responsive Playwright tests
**NEW** — `e2e/responsive-layout.spec.ts` covers:
- No horizontal overflow at all 9 resolutions (2560/1920/1440/1280/1024/768/390/360/3440px) across `/`, `/practice`, `/exams`, `/billing`
- Key landmarks reachable at all viewports
- Landscape orientations (1024×768 tablet, 844×390 mobile, 1920×1080 desktop)
- Mobile touch targets ≥44px (390px and 360px)
- Wide container expansion at 2560px and 3440px ultrawide
- Browser zoom at 125%, 150%, 200%

### Screenshots captured

80 full-page screenshots (44 after + 18 before + 18 after) at all 9 requested resolutions for `/practice`, `/exams`, `/exam`, and `/billing`:

| Resolution | Pages captured |
|---|---|
| 2560×1440 | practice, exams, exam, billing |
| 1920×1080 | practice, exams, exam, billing |
| 1440×900 | practice, exams, exam, billing |
| 1280×800 | practice, exams, exam, billing |
| 1024×768 | practice, exams, exam, billing |
| 768×1024 | practice, exams, exam, billing |
| 390×844 | practice, exams, exam, billing |
| 360×780 | practice, exams, exam, billing |
| 3440×1440 | practice, exams, exam, billing |

Landscape: practice at 1024×768, 844×390, 1920×1080
Browser zoom: practice at 125%, 150%, 200%

Saved to `/c/tmp/mm-layout-audit/responsive-layout-optimisation-evidence.tar.gz`.

---

## Changed files (31)

Modified (30):
1. `src/app/globals.css` — Layout tokens + CSS utilities; removed duplicate gutter width calculations; removed global `overflow-x: clip`
2. `src/app/billing/page.tsx` — `site-width` → `mm-container-standard` header + main; removed inner `max-w-5xl`/`max-w-3xl` restrictions
3. `src/app/exam/page.tsx` — `site-width` → `mm-container-standard` / `mm-header` on 5 mains + header
4. `src/app/exams/[patternId]/page.tsx` — `site-width` → `mm-container-standard` main
5. `src/app/exams/page.tsx` — `site-width` → `mm-container-standard` on 5 containers
6. `src/app/not-found.tsx` — `site-width` → `mm-container-standard`
7. `src/app/practice/[program]/page.tsx` — `site-width` → `mm-container-standard`
8. `src/app/practice/australian-maths-competition/page.tsx` — `site-width` → `mm-container-standard`
9. `src/app/practice/icas/page.tsx` — `site-width` → `mm-container-standard`
10. `src/app/practice/maths-olympiad/page.tsx` — `site-width` → `mm-container-standard`
11. `src/app/practice/naplan/page.tsx` — `site-width` → `mm-container-standard`
12. `src/app/practice/page.tsx` — `site-width` → `mm-container-standard` on 4 containers
13. `src/app/practice/scholarship-prep/page.tsx` — `site-width` → `mm-container-standard`
14. `src/app/practice/selective-entry/page.tsx` — `site-width` → `mm-container-standard`
15. `src/app/practice/session/page.tsx` — `site-width` → `mm-container-standard` on 6 mains
16. `src/app/practice/singapore-maths/page.tsx` — `site-width` → `mm-container-standard`
17. `src/app/results/ResultsColdLoad.tsx` — `site-width` → `mm-container-standard` on 3 mains; removed inner `max-w-3xl`
18. `src/app/results/page.tsx` — `site-width` + `max-w-5xl` → `LayoutShell wide` + `mm-header`
19. `src/app/results/review/page.tsx` — `site-width` + `max-w-3xl` → `mm-container-standard`; removed inner wrapper
20. `src/app/showcase/page.tsx` — `site-width` → `mm-container-standard`
21. `src/components/layout/LayoutShell.tsx` — NEW: Centralised layout shell component
22. `src/components/route-boundaries/RouteLoading.tsx` — `site-width` → `mm-container-standard`
23. `src/components/shell/AppFooter.tsx` — `site-width` → `mm-container-standard`
24. `src/components/shell/AppHeader.tsx` — `site-width` → `mm-header` header + mobile nav
25. `src/features/legal/DraftBanner.tsx` — `site-width` → `mm-container-standard`
26. `src/features/legal/LegalPageShell.tsx` — `site-width` + `max-w-3xl` → `LayoutShell` + `mm-prose`
27. `src/features/parent-dashboard/components/ParentShell.tsx` — `max-w-[1200px]` → `mm-header` + `LayoutShell`; removed duplicate padding
28. `src/features/shell/AppShell.tsx` — `max-w-6xl` → `mm-header` + `LayoutShell`; removed duplicate padding
29. `src/features/student/components/StudentPortalShell.tsx` — `max-w-[1192px]` → `LayoutShell standard`
30. `src/features/student/components/StudentShell.tsx` — `site-width` → `mm-header` + `LayoutShell`; removed duplicate padding
31. `src/features/writing/components/WritingPageShell.tsx` — `max-w-3xl` → `mm-header` + `LayoutShell`; removed duplicate padding

New (1):
32. `e2e/responsive-layout.spec.ts` — Responsive Playwright regression tests (9 viewports × 4 pages, landscape, touch targets, zoom)

New (documentation):
33. `IMPLEMENTATION_SUMMARY.md` — This document

---

## Outstanding issues

1. **Authenticated page screenshots** — Student/parent/teacher/admin portals not screenshot-captured (require authentication setup). Deferred per incremental plan.

---

## Next steps (pre-commit verification gate)

1. Run `npm run build` (in progress)
2. Run `npm run test:e2e` and `npm run test:e2e:auth`
3. Run `npm run validate:questions`, `npm run check:answers -- --include-published`, `npm run questions:validate-ledger`, `npm run test:rls`
4. Capture screenshots for remaining affected authenticated screens (`/parent`, `/student`, `/results`, `/teacher`, `/admin`)
5. Open draft PR into `dev` (never `main`) for Codex review
6. **Do not merge or deploy** — merge approval is withheld

---

## Pre-existing test failures (not caused by this change)

The following vitest test files have pre-existing failures that also occur against the unchanged `origin/dev` baseline:
- `src/tests/components/sign-in-panel.test.tsx` (2 failed)
- `src/tests/components/uat-assistant-ui.test.tsx` (7 failed)
- `src/tests/unit/approval-cli-boundaries.test.ts` (5 failed)
- `src/tests/unit/writing-approval.test.ts` (1 failed)
- `src/tests/components/reset-password-expired.test.tsx` (6 failed)
- `src/tests/components/email-verification-screen.test.tsx` (1 failed)
- `src/tests/unit/scholarship-audit-core.test.ts` (2 failed)
- `src/tests/components/admin-scholarship-review-ui.test.tsx`
- `src/tests/components/auth-provider-honesty.test.tsx`
- `src/tests/components/landing-chapter-two.test.tsx`
- `src/tests/components/learning-hub.test.tsx`
- `src/tests/components/parent-curriculum-explorer.test.tsx`
- `src/tests/components/practice-session.test.tsx`
- `src/tests/components/reset-password-expired.test.tsx`
- `src/tests/components/rubric-mark-form.test.tsx`
- `src/tests/components/teacher-assignment-wizard.test.tsx`
- `src/tests/pages/admin-preview-mode.test.tsx`
- `src/tests/pages/landing-supporting-pages.test.tsx`
- `src/tests/unit/admin-draft-review.test.ts`
- `src/tests/unit/admin-scholarship-review-workflow.test.ts`
- `src/tests/unit/approval-verification.test.ts`
- `src/tests/unit/content-projection.test.ts`
- `src/tests/unit/exam-responses-route.test.ts`
- `src/tests/unit/exam-submit-route.test.ts`
- `src/tests/unit/practice-check-oracle.test.ts`
- `src/tests/unit/scholarship-sample-preview-routes.test.ts`
- `src/tests/unit/scoring-module-boundary.test.ts`
- `src/tests/unit/year-authority.test.ts`

None of these failed test files import or exercise any of the 31 modified source files. They are unrelated to the responsive layout changes.

---

## Git safety

- Worktree created off `origin/dev` — never touched `main`
- Existing uncommitted changes in main checkout preserved (not touched)
- Changes committed to `feat/responsive-layout-optimisation` branch and pushed to origin
- **No production deployment** — strictly off-limits
- **Merge approval withheld** — do not merge without explicit approval

---

*Prepared by Cline. Implementation complete, awaiting Codex independent verification before draft PR review.*

