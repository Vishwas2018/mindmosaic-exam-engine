# Capturing and managing issues during manual beta testing (UAT Assistant)

The UAT Assistant is a **mandatory** part of manual beta testing. Every defect found during a manual pass is filed
through it, so each report carries the same evidence: page, role, element, notes, screenshot, and console and network
errors. Testing does not start until the readiness gate below passes.

Scope: local DEV stack (`scripts/local-dev`) and DEV Preview deployments only. The assistant is hard-disabled on
production and on any deployment bound to the production Supabase project. Nothing here uses a paid service.

Full feature reference: [`docs/uat-assistant-user-guide.md`](../uat-assistant-user-guide.md).

---

## 1. Readiness gate (run once per testing session)

| # | Check | Pass when |
|---|---|---|
| G1 | `bash scripts/local-dev/manual.sh status` | Prints `UAT Assistant:  enabled …`. If it says **DISABLED**, run `manual.sh start --build` (the flag is read when the app is built). |
| G2 | Sign in as `admin@e2e.mindmosaic.local` at `/staff/sign-in` | The floating **Report Issue** bar appears bottom-right on every page. |
| G3 | Open `/dev/uat` | The full-page defect dashboard loads. Note the **test session** id at the top. |
| G4 | Switch to a parent or student test account in the **same browser** | The bar is still there (4-hour tester session). The report dialog shows the new **Role**. |
| G5 | Open **Report Issue** | The context strip shows Portal, Role, Route, Viewport, Browser, Env, Commit and Session; the **Console & network evidence** box is present. |

If G2 fails: the account is not an active admin (or Admin MFA is required and not completed), or the session was
ended. Visit `/dev/uat` and press **Start new UAT session**.

Use one browser profile per tester. A second profile or a private window does **not** see the first profile's
defects (they are stored in that browser only).

## 2. Filing a defect

1. Stay on the page where the problem is. Do not reload first: the console and network evidence for this tab is kept
   only until the tab is closed.
2. Press **Report Issue**.
3. **Select element** (optional but recommended): hover, then click the element. Clicking never presses the
   underlying button, answer or submit control. `Esc` cancels.
4. **Notes**: type, or press **Dictate by voice** (Chrome/Edge; Firefox falls back to typing). Write what you did and
   what you saw. Your notes are kept verbatim.
5. **Improve with AI** (optional): turns the notes into title, steps, actual and expected result. Every field stays
   editable. If no AI key is configured, or the provider fails, the report is structured locally from your notes and
   the dialog says so. Neither path invents steps, errors or causes.
6. **Screenshot** (recommended for anything visual): **Capture tab**, **Layout snapshot**, upload or paste. Draw
   highlights or arrows. Use **Redact mask** over any name, email, code or unpublished question text. Redaction is
   permanent: the covered pixels are destroyed and cannot be recovered from the saved defect or any export.
7. **Console & network evidence**: review the list. It shows console errors, uncaught errors, unhandled promise
   rejections, failed image/script/style loads and HTTP 4xx/5xx responses captured on this tab. Untick
   **Attach this evidence** if the entries are unrelated to this defect.
8. Set **Severity** and **Category**, then **Save defect**. The dashboard opens with the new defect.

Severity guide: **Critical** data exposure, wrong child or family, wrong payment state · **High** a core journey is
blocked · **Medium** a workaround exists · **Low** cosmetic.

## 3. Managing defects

- Open the dashboard from the clipboard count on the bar, or go to `/dev/uat`.
- Filter by status, severity, category or text. Move defects through **Open → Fixed → Retest → Closed**.
- Defects, drafts and screenshots persist in this browser (IndexedDB) across reloads and browser restarts. An
  unfinished report is kept as a draft, including the selected element.
- **End** on the bar switches the assistant off in this browser (hand-over, end of shift). Saved defects stay.
  Restart from `/dev/uat`.

## 4. Sharing results

| Need | Action |
|---|---|
| Daily summary for the team | Dashboard → **Export Markdown** (`.md`) and attach it to the testing log or PR |
| Back-up, or move defects to another browser | **Export JSON**, then **Import JSON** on the other browser (merges; newer edit wins) |
| A tracked GitHub issue | Select the defect → **Create GitHub issue…** → review the preview → tick the confirmation → **Confirm & create**. Only works when the server has `MM_UAT_GITHUB_TOKEN`; otherwise use **Copy Markdown** and paste it into GitHub yourself. |

**The default repository is public.** Before confirming a GitHub issue, read the preview for children's names, family
details and unpublished question or answer text, and edit the defect first if any appear. Screenshots are never sent
to GitHub; they stay in the JSON export.

Export a JSON back-up at the end of every session. Clearing site data in the browser deletes the local defects.

## 5. What is captured and what is protected

| Captured automatically | Never captured or sent |
|---|---|
| Route, sanitised page URL, portal, active role, entitled workspaces, commit SHA and deployment environment | Passwords, PINs, student login codes, typed input values (`.value` is never read) |
| Browser and OS family, viewport, timestamp, test session id | Cookies, `localStorage`, request/response bodies, WebSocket frames and headers |
| Selected element locator, tag, role and a short redacted text snippet | Answer keys, rubrics and unpublished draft questions (`/admin/review`, `/admin/questions`, `/admin/papers`, `/admin/writing`, `/student/vihaan`, `/writing/mark`) |
| Console and network evidence (below) | URL query **values**, URL fragments, tokens, JWTs, NVIDIA/Stripe/Supabase/GitHub API keys |
| | Personal email addresses, phone numbers and card numbers (fixture addresses `@e2e.mindmosaic.local` / `example.com` are kept) |

Console and network evidence is passive: `console.error` is observed (the original still runs), window `error` and
`unhandledrejection` events are listened to (including early pre-hydration errors when `mm_uat_hint=1` or `/dev/uat` is
present), `fetch`, `XMLHttpRequest` and `WebSocket` are observed passively without altering arguments, prototypes or
responses, and the browser's Resource/Navigation Timing entries are read for HTTP status codes. Each entry keeps only
the type, status, a redacted message of at most 300 characters, the URL path with query parameter **names**, the route,
timestamps and a repeat count. At most 30 distinct entries are kept per tab; the list starts afresh after each defect
that attaches it, and local IndexedDB storage is bounded to 250 defects.

The AI rewrite receives only the redacted notes, route, sanitised page URL, portal, browser, viewport and selected
element metadata. It never receives screenshots or console and network evidence.

### Known gaps

- On a cold first visit before `mm_uat_hint=1` has been set in the browser, `console.error` calls that fire before the
  assistant shell finishes loading are not captured (HTTP error statuses from that period **are** included via buffered
  Resource Timing, and once `mm_uat_hint=1` is present early uncaught errors and unhandled rejections are buffered from
  module load).
- Deliberately aborted `fetch`/`XMLHttpRequest` requests (navigation prefetches) and clean `WebSocket` closures (`1000`
  / `1001`) are ignored by design.
- HTTP status codes for documents, images, scripts and styles need Resource Timing `responseStatus` (Chrome/Edge 109+;
  support in other browsers varies). Where it is missing, the dialog says so. Use Chrome or Edge for beta passes.
- The evidence belongs to the tab: errors from another tab, a full reload or a service worker are not included.
- Unlabelled first names inside an ordinary non-review heading or paragraph cannot be distinguished from English words
  automatically; always review the attached evidence summary before public GitHub submission. Beta fixtures use
  synthetic names.

## 6. Local AI rewriting (optional, free)

`Improve with AI` uses NVIDIA's free NIM API when a key is present; otherwise it structures the report locally.
To enable it on the local stack, the owner places a file at `C:/tmp/uat-ai/nvidia.env` (or sets `MM_UAT_AI_ENV`):

```
NVIDIA_API_KEY=nvapi-…
QF_AI_NVIDIA_MODEL=nvidia/nemotron-3.5-lightning-30b-a3b
```

then runs `bash scripts/local-dev/setup.sh --env-only` and `manual.sh start --build`. The key is copied into
`.env.local` (git-ignored) and never printed. Confirm the model id is still listed in the public NIM catalogue before
use; a retired id returns HTTP 410 and the assistant falls back to local structuring.
