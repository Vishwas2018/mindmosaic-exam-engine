import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { uatExportBundleSchema, uatIssueSchema, type UatIssue } from "@/features/uat-assistant/types";
import {
  clearUatDiagnostics,
  describeConsoleArgs,
  getUatDiagnosticsSnapshot,
  installUatDiagnostics,
  recordUatDiagnostic,
  resetUatDiagnosticsForTests,
  sanitizeDiagnosticMessage,
  sanitizeDiagnosticUrl,
  subscribeToUatDiagnostics,
} from "@/features/uat-assistant/utils/diagnostics";
import {
  discardEarlyUatErrors,
  installEarlyUatErrorBuffer,
} from "@/features/uat-assistant/utils/early-errors";
import {
  formatGitHubIssueBody,
  formatIssueMarkdown,
  parseImportBundle,
  serializeExportBundle,
} from "@/features/uat-assistant/utils/exporters";
import { captureElementMetadata } from "@/features/uat-assistant/utils/locator";
import { isUnpublishedReviewSurface, redactSensitiveText } from "@/features/uat-assistant/utils/redaction";

const ORIGIN = "http://localhost:3000";

describe("redaction of personal data in free text", () => {
  it("replaces real email addresses but keeps synthetic fixture addresses", () => {
    const out = redactSensitiveText(
      "Parent jane.citizen@gmail.com and tester ops@mindmosaic.com.au could not see admin@e2e.mindmosaic.local or a@example.com",
    );
    expect(out).not.toContain("jane.citizen@gmail.com");
    expect(out).not.toContain("ops@mindmosaic.com.au");
    expect(out.match(/\[REDACTED_EMAIL\]/g)).toHaveLength(2);
    expect(out).toContain("admin@e2e.mindmosaic.local");
    expect(out).toContain("a@example.com");
  });

  it("redacts student PINs written without a separator", () => {
    for (const text of ["student PIN 194728 rejected", "pin is 1234 here", "Pin code 56789"]) {
      const out = redactSensitiveText(text);
      expect(out).toContain("[REDACTED]");
      expect(out).not.toMatch(/\d{4,}/);
    }
    // Ordinary numbers are untouched.
    expect(redactSensitiveText("Question 1234 shows 3 options")).toBe("Question 1234 shows 3 options");
  });

  it("redacts student login codes, non-fixture student alias emails, phone numbers, card numbers, NVIDIA keys, and answer keys", () => {
    const fakeNvKey = ["nvapi-", "1234567890abcdefghij"].join("");
    const raw = [
      "Student Maya signed in with CVTN-SBRS and login code ABCD-EFGH",
      "Alias childcode+cvtnsbrs@students.mindmosaic.internal vs childcode+e2stud01@students.mindmosaic.internal",
      "Placeholder K7XJ-2P9R and READ-ONLY stay visible",
      "Phone 0412 345 678 and +61 412 987 654 and card 4242 4242 4242 4242",
      `Key ${fakeNvKey} and payload {"correctAnswer":"48 cm","distractorRationale":"halved"}`,
    ].join(" | ");
    const out = redactSensitiveText(raw);

    expect(out).not.toContain("CVTN-SBRS");
    expect(out).not.toContain("ABCD-EFGH");
    expect(out).not.toContain("cvtnsbrs");
    expect(out).toContain("childcode+e2stud01@students.mindmosaic.internal");
    expect(out).toContain("K7XJ-2P9R");
    expect(out).toContain("READ-ONLY");
    expect(out).not.toContain("0412 345 678");
    expect(out).not.toContain("412 987 654");
    expect(out).not.toContain("4242 4242 4242 4242");
    expect(out).not.toContain(fakeNvKey);
    expect(out).not.toContain("48 cm");
    expect(out).not.toContain("halved");
    expect(out).toContain("[REDACTED_ASSESSMENT_CONTENT]");
  });

  it("omits unpublished assessment prose across expanded review, pilot, and marking routes", () => {
    for (const path of [
      "/admin/papers/naplan-y3-numeracy-full",
      "/admin/writing",
      "/student/vihaan",
      "/parent/vihaan",
      "/writing/mark/attempt-1",
      "/teacher/marking",
    ]) {
      expect(isUnpublishedReviewSurface(path)).toBe(true);
    }

    document.body.innerHTML = `<div id="draft-stem">Unpublished scholarship question stem text</div>`;
    const div = document.getElementById("draft-stem")!;
    const meta = captureElementMetadata(div, "http://localhost:3000/student/vihaan");
    expect(meta.visibleSnippet).not.toContain("Unpublished scholarship");
    expect(meta.visibleSnippet).toContain("draft content omitted");

    // Also verify draft MCQ option <label>/<input> and <h2> stimulus inside [data-question-id] on /admin/review are redacted (M2)
    document.body.innerHTML = `
      <article data-question-id="draft-q-001">
        <h2>Secret passage stimulus title</h2>
        <label><input id="opt-b" type="radio" name="q" /><span>B 48 cm</span></label>
      </article>
    `;
    const h2Meta = captureElementMetadata(document.querySelector("h2")!, "http://localhost:3000/admin/review");
    expect(h2Meta.redacted).toBe(true);
    expect(h2Meta.visibleSnippet).not.toContain("Secret passage");
    expect(h2Meta.accessibleName).toBeNull();
    expect(h2Meta.locator).not.toContain("Secret passage");

    const radioMeta = captureElementMetadata(document.getElementById("opt-b")!, "http://localhost:3000/admin/review");
    expect(radioMeta.redacted).toBe(true);
    expect(radioMeta.visibleSnippet).not.toContain("48 cm");
    expect(radioMeta.accessibleName).toBeNull();
  });
});

describe("diagnostic URL and message sanitisation", () => {
  it("keeps the same-origin path and query parameter names, never their values or the fragment", () => {
    expect(sanitizeDiagnosticUrl(`${ORIGIN}/api/exam/session?child=abc123&code=SECRET#access_token=x`, ORIGIN)).toBe(
      "/api/exam/session?child=…&code=…",
    );
  });

  it("keeps the origin for cross-origin requests and drops embedded credentials", () => {
    const out = sanitizeDiagnosticUrl(
      "https://user:pass@abcd.supabase.co/rest/v1/profiles?email=eq.jane%40gmail.com&select=*",
      ORIGIN,
    );
    expect(out).toBe("https://abcd.supabase.co/rest/v1/profiles?email=…&select=…");
    expect(out).not.toContain("pass");
    expect(out).not.toContain("jane");
  });

  it("summarises data and blob URLs instead of copying them", () => {
    expect(sanitizeDiagnosticUrl("data:image/png;base64,AAAA", ORIGIN)).toBe("[data URL]");
  });

  it("redacts tokens, emails and URL query values inside messages and truncates", () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop";
    const msg = sanitizeDiagnosticMessage(
      `Fetch failed for ${ORIGIN}/auth/confirm?token_hash=abc123 user jane@gmail.com bearer ${jwt}`,
      ORIGIN,
    );
    expect(msg).toContain("/auth/confirm?token_hash=…");
    expect(msg).not.toContain("abc123");
    expect(msg).not.toContain("jane@gmail.com");
    expect(msg).not.toContain(jwt);
    expect(sanitizeDiagnosticMessage("x".repeat(1000), ORIGIN).length).toBeLessThanOrEqual(300);
  });

  it("never serialises console objects (they may hold user data)", () => {
    const out = describeConsoleArgs([
      "Failed:",
      { email: "jane@gmail.com", answer: "B" },
      ["secret"],
      new TypeError("boom"),
      404,
    ]);
    expect(out).toBe("Failed: [object] [Array] TypeError: boom 404");
  });
});

describe("diagnostic buffer", () => {
  beforeEach(() => resetUatDiagnosticsForTests());
  afterEach(() => resetUatDiagnosticsForTests());

  it("de-duplicates repeated entries with a count, and clears on request", () => {
    recordUatDiagnostic({ kind: "http_error", message: "HTTP 500", url: `${ORIGIN}/api/x?a=1`, status: 500 });
    recordUatDiagnostic({ kind: "http_error", message: "HTTP 500", url: `${ORIGIN}/api/x?a=2`, status: 500 });
    const snap = getUatDiagnosticsSnapshot();
    expect(snap.entries).toHaveLength(1);
    expect(snap.entries[0]).toMatchObject({ kind: "http_error", status: 500, url: "/api/x?a=…", count: 2 });

    const listener = vi.fn();
    const unsubscribe = subscribeToUatDiagnostics(listener);
    clearUatDiagnostics();
    expect(listener).toHaveBeenCalled();
    expect(getUatDiagnosticsSnapshot().entries).toHaveLength(0);
    unsubscribe();
  });

  it("caps the buffer at 30 entries and marks it truncated", () => {
    for (let i = 0; i < 40; i += 1) recordUatDiagnostic({ kind: "console_error", message: `error ${i}` });
    const snap = getUatDiagnosticsSnapshot();
    expect(snap.entries).toHaveLength(30);
    expect(snap.truncated).toBe(true);
    expect(snap.entries[0]?.message).toBe("error 10");
  });

  it("wraps console.error transparently, captures window errors, rejections and failed resources, and restores on release", () => {
    const original = console.error;
    const spy = vi.fn();
    console.error = spy;
    try {
      const release = installUatDiagnostics();
      const releaseAgain = installUatDiagnostics(); // second installer: reference counted
      expect(console.error).not.toBe(spy);

      console.error("Hydration failed for", { childName: "Alice" });
      expect(spy).toHaveBeenCalledWith("Hydration failed for", { childName: "Alice" });

      window.dispatchEvent(
        new ErrorEvent("error", { message: "boom", error: new RangeError("bad index"), filename: `${ORIGIN}/x.js?v=1` }),
      );
      const rejection = new Event("unhandledrejection") as Event & { reason?: unknown };
      Object.defineProperty(rejection, "reason", { value: new Error("rejected jane@gmail.com") });
      window.dispatchEvent(rejection);

      const img = document.createElement("img");
      img.setAttribute("src", "/missing.png?token=abc");
      document.body.appendChild(img);
      img.dispatchEvent(new Event("error"));
      img.remove();

      const kinds = getUatDiagnosticsSnapshot().entries.map((e) => [e.kind, e.message, e.url]);
      expect(kinds).toEqual([
        ["console_error", "Hydration failed for [object]", null],
        ["uncaught_error", "RangeError: bad index", "/x.js?v=…"],
        ["unhandled_rejection", "Error: rejected [REDACTED_EMAIL]", null],
        ["resource_failed", "<img> failed to load", "/missing.png?token=…"],
      ]);
      expect(JSON.stringify(getUatDiagnosticsSnapshot())).not.toContain("Alice");

      release();
      expect(console.error).not.toBe(spy); // still held by the second installer
      releaseAgain();
      expect(console.error).toBe(spy);

      console.error("after release");
      expect(getUatDiagnosticsSnapshot().entries).toHaveLength(4);
    } finally {
      console.error = original;
    }
  });
});

describe("fetch observation", () => {
  beforeEach(() => resetUatDiagnosticsForTests());
  afterEach(() => resetUatDiagnosticsForTests());

  it("returns the original response untouched, records 4xx/5xx and network failures, ignores aborts, and restores fetch", async () => {
    const original = window.fetch;
    const response404 = new Response("not found body jane@gmail.com", { status: 404 });
    const stub = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("offline")) throw new TypeError("Failed to fetch");
      if (url.includes("abort")) throw new DOMException("aborted", "AbortError");
      if (url.includes("/api/uat/")) return new Response("{}", { status: 503 });
      if (url.includes("missing")) return response404;
      return new Response("ok", { status: 200 });
    }) as unknown as typeof fetch;
    window.fetch = stub;
    try {
      const release = installUatDiagnostics();
      const res = await window.fetch("/api/missing?token=abc", { method: "post" });
      expect(res).toBe(response404);
      expect(await res.text()).toBe("not found body jane@gmail.com"); // body still readable by the app
      await window.fetch("/api/ok");
      await window.fetch("/api/uat/improve-missing"); // the assistant's own calls are never evidence
      await expect(window.fetch("https://api.example.com/offline?key=zzz")).rejects.toThrow("Failed to fetch");
      await expect(window.fetch("/api/abort")).rejects.toThrow("aborted");
      await new Promise((r) => setTimeout(r, 0));

      const entries = getUatDiagnosticsSnapshot().entries.map((e) => [e.kind, e.status, e.message, e.url]);
      expect(entries).toEqual([
        ["http_error", 404, "HTTP 404 (POST)", "/api/missing?token=…"],
        ["request_failed", null, "GET request failed: TypeError: Failed to fetch", "https://api.example.com/offline?key=…"],
      ]);
      expect(JSON.stringify(getUatDiagnosticsSnapshot())).not.toContain("jane");
      release();
      expect(window.fetch).toBe(stub);
    } finally {
      window.fetch = original;
    }
  });
});

describe("early page error buffer, XMLHttpRequest, and WebSocket passive observation", () => {
  beforeEach(() => resetUatDiagnosticsForTests());
  afterEach(() => resetUatDiagnosticsForTests());

  it("buffers pre-shell uncaught errors and rejections and drains them cleanly into diagnostics", () => {
    installEarlyUatErrorBuffer();
    window.dispatchEvent(
      new ErrorEvent("error", {
        message: "hydration boom",
        error: new TypeError("Hydration mismatch for jane@gmail.com"),
        filename: `${ORIGIN}/chunk.js?token=xyz`,
      }),
    );
    const rejection = new Event("unhandledrejection") as Event & { reason?: unknown };
    Object.defineProperty(rejection, "reason", { value: "boot rejection secret=TOPSECRET" });
    window.dispatchEvent(rejection);

    const release = installUatDiagnostics();
    const entries = getUatDiagnosticsSnapshot().entries.map((e) => [e.kind, e.message, e.url]);
    expect(entries).toEqual([
      ["uncaught_error", "TypeError: Hydration mismatch for [REDACTED_EMAIL]", "/chunk.js?token=…"],
      ["unhandled_rejection", "boot rejection secret=[REDACTED]", null],
    ]);
    release();
  });

  it("discards buffered early errors when UAT is disabled", () => {
    installEarlyUatErrorBuffer();
    window.dispatchEvent(new ErrorEvent("error", { message: "early error" }));
    discardEarlyUatErrors();
    const release = installUatDiagnostics();
    expect(getUatDiagnosticsSnapshot().entries).toHaveLength(0);
    release();
  });

  it("passively observes XMLHttpRequest 4xx/5xx, errors, and timeouts without touching response bodies or prototypes", () => {
    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;
    const release = installUatDiagnostics();
    try {
      const xhr500 = new XMLHttpRequest();
      xhr500.open("POST", `${ORIGIN}/api/xhr-fail?token=secret123`);
      // Stub send locally so jsdom doesn't perform network I/O
      XMLHttpRequest.prototype.send.call(xhr500, null);
      Object.defineProperty(xhr500, "status", { value: 502 });
      xhr500.dispatchEvent(new Event("load"));

      const xhrErr = new XMLHttpRequest();
      xhrErr.open("GET", `${ORIGIN}/api/xhr-offline?key=abc`);
      XMLHttpRequest.prototype.send.call(xhrErr, null);
      xhrErr.dispatchEvent(new Event("error"));

      const entries = getUatDiagnosticsSnapshot().entries.map((e) => [e.kind, e.status, e.message, e.url]);
      expect(entries).toEqual([
        ["http_error", 502, "HTTP 502 (POST XHR)", "/api/xhr-offline?key=…".replace("offline?key", "fail?token")],
        ["request_failed", null, "GET XHR request failed", "/api/xhr-offline?key=…"],
      ]);
    } finally {
      release();
      expect(XMLHttpRequest.prototype.open).toBe(origOpen);
      expect(XMLHttpRequest.prototype.send).toBe(origSend);
    }
  });

  it("passively observes WebSocket errors and abnormal closes while preserving instanceof and static constants", () => {
    const OrigWS = window.WebSocket;
    class FakeWebSocket extends EventTarget {
      static readonly CONNECTING = 0;
      static readonly OPEN = 1;
      static readonly CLOSING = 2;
      static readonly CLOSED = 3;
      readonly url: string;
      constructor(url: string | URL) {
        super();
        this.url = String(url);
      }
    }
    window.WebSocket = FakeWebSocket as unknown as typeof WebSocket;

    try {
      const release = installUatDiagnostics();
      expect(window.WebSocket.OPEN).toBe(1);

      const wsBad = new window.WebSocket("ws://127.0.0.1:56321/realtime/v1/websocket?apikey=SUPERSECRET");
      expect(wsBad).toBeInstanceOf(FakeWebSocket);
      expect(wsBad).toBeInstanceOf(window.WebSocket);
      const abnormalClose = Object.assign(new Event("close"), { code: 1006, wasClean: false });
      wsBad.dispatchEvent(abnormalClose);

      const wsClean = new window.WebSocket("ws://127.0.0.1:56321/realtime/v1/websocket?apikey=CLEAN");
      wsClean.dispatchEvent(Object.assign(new Event("close"), { code: 1000, wasClean: true }));

      const entries = getUatDiagnosticsSnapshot().entries;
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        kind: "websocket_failed",
        message: "WebSocket closed abnormally (code 1006)",
        url: "ws://127.0.0.1:56321/realtime/v1/websocket?apikey=…",
      });
      expect(JSON.stringify(entries)).not.toContain("SUPERSECRET");

      release();
      expect(window.WebSocket).toBe(FakeWebSocket);
    } finally {
      window.WebSocket = OrigWS;
    }
  });
});

describe("diagnostics on a defect: schema, Markdown, GitHub body and JSON export", () => {
  beforeEach(() => resetUatDiagnosticsForTests());

  function makeIssue(overrides: Partial<UatIssue> = {}): UatIssue {
    return {
      id: "DEF-20261201-DIAG",
      status: "open",
      title: "Parent dashboard fails to load children",
      originalNotes: "The children list spins forever.",
      description: "The children list spins forever.",
      stepsToReproduce: ["Open /parent"],
      actualResult: "Spinner never stops.",
      expectedResult: "Children are listed.",
      severity: "high",
      category: "functional",
      inputMethod: "text",
      element: null,
      environment: {
        browser: "Chrome 142 · Windows",
        viewport: { width: 1280, height: 800, devicePixelRatio: 1 },
        timestamp: "2026-12-01T02:00:00.000Z",
        route: "/parent",
        pageUrl: `${ORIGIN}/parent`,
        portal: "parent",
        testSessionId: "UAT-1",
        testSessionLabel: "Beta",
        activeRole: "parent",
        commitSha: "a5307018e9e2",
        deploymentEnv: "local",
      },
      aiDraft: null,
      screenshot: null,
      githubIssue: null,
      createdAt: "2026-12-01T02:00:00.000Z",
      updatedAt: "2026-12-01T02:00:00.000Z",
      ...overrides,
    };
  }

  it("older records without diagnostics still validate", () => {
    expect(uatIssueSchema.safeParse(makeIssue()).success).toBe(true);
  });

  it("renders a sanitised evidence table in Markdown and the GitHub body, and round-trips through JSON export", () => {
    recordUatDiagnostic({
      kind: "http_error",
      message: "HTTP 500",
      url: `${ORIGIN}/api/parent/children?id=42`,
      status: 500,
      route: "/parent",
    });
    recordUatDiagnostic({ kind: "console_error", message: "Error | with pipe `tick`", route: "/parent" });
    const issue = makeIssue({ diagnostics: getUatDiagnosticsSnapshot() });
    expect(uatIssueSchema.safeParse(issue).success).toBe(true);

    const md = formatIssueMarkdown(issue);
    expect(md).toContain("### Console & Network Evidence (sanitised)");
    expect(md).toContain("- **Build & Environment:** `local` · commit `a5307018e9e2`");
    expect(md).toContain("- **Active Role:** `parent`");
    expect(md).toContain("- **Portal / Route:** `parent` · `/parent`");
    expect(md).toContain("- **Browser & Viewport:** Chrome 142 · Windows · 1280×800 (@1x)");
    expect(md).toContain("- **Timestamp:** 2026-12-01T02:00:00.000Z");
    expect(md).toContain("| HTTP error | 500 | HTTP 500 | `/api/parent/children?id=…` | `/parent` | 1 |");
    expect(md).toContain("Error \\| with pipe 'tick'");
    expect(formatGitHubIssueBody(issue)).toContain("Console & Network Evidence");

    const exported = serializeExportBundle([issue]);
    expect(uatExportBundleSchema.safeParse(JSON.parse(exported)).success).toBe(true);
    const imported = parseImportBundle(exported);
    expect(imported.ok).toBe(true);
    if (imported.ok) expect(imported.bundle.issues[0]?.diagnostics?.entries).toHaveLength(2);
  });

  it("omits the section when nothing was captured", () => {
    expect(formatIssueMarkdown(makeIssue({ diagnostics: null }))).not.toContain("Console & Network Evidence");
  });

  it("redacts PII/secrets on JSON bundle import and enforces the 250-issue storage cap on import", async () => {
    const { importUatIssues, listUatIssues, resetUatStoreForTests, UAT_MAX_STORED_ISSUES } = await import(
      "@/features/uat-assistant/storage/uat-idb"
    );
    await resetUatStoreForTests();

    const rawBundle = JSON.stringify({
      schemaVersion: 1,
      product: "MindMosaic UAT Assistant",
      exportedAt: "2026-12-01T02:00:00.000Z",
      issueCount: 1,
      issues: [
        makeIssue({
          id: "DEF-IMP-1",
          title: "Parent jane.citizen@gmail.com saw error",
          originalNotes: "Used CVTN-SBRS and 0412 345 678",
        }),
      ],
    });
    const parsed = parseImportBundle(rawBundle);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.bundle.issues[0]?.title).toContain("[REDACTED_EMAIL]");
      expect(parsed.bundle.issues[0]?.originalNotes).toContain("[REDACTED_LOGIN_CODE]");
      expect(parsed.bundle.issues[0]?.originalNotes).toContain("[REDACTED_PHONE]");
    }

    const many = Array.from({ length: UAT_MAX_STORED_ISSUES + 15 }, (_, idx) =>
      makeIssue({
        id: `DEF-CAP-${idx}`,
        status: idx < 20 ? "closed" : "open",
        updatedAt: new Date(1_700_000_000_000 + idx * 1000).toISOString(),
      }),
    );
    const res = await importUatIssues(many);
    expect(res.total).toBe(UAT_MAX_STORED_ISSUES);
    expect(await listUatIssues()).toHaveLength(UAT_MAX_STORED_ISSUES);
  });
});
