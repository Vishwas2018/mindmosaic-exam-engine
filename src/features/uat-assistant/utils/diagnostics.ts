import {
  UAT_DIAGNOSTICS_MAX_ENTRIES,
  type UatDiagnosticEntry,
  type UatDiagnosticKind,
  type UatDiagnostics,
} from "../types";
import { consumeEarlyUatErrors, resetEarlyUatErrorsForTests } from "./early-errors";
import { redactSensitiveText } from "./redaction";

/**
 * Passive, sanitised capture of console errors, early page errors, and failed network/socket requests for UAT defects.
 *
 * Design & performance guarantees:
 * - Never reads or alters a request/response body, WebSocket message frame, header, or cookie.
 * - `fetch` is observed transparently (same arguments, same returned Promise).
 * - `XMLHttpRequest` is observed via prototype hooks backed by a `WeakMap` (zero custom properties on instances,
 *   zero GC retention, passive `{ once: true }` listeners on `load`/`error`/`timeout`, ignoring deliberate aborts).
 * - `WebSocket` is observed via a transparent `Proxy` (`Reflect.construct`) so `instanceof WebSocket`, static constants,
 *   prototype methods, and synchronous constructor errors behave identically to native `WebSocket`.
 * - Pre-slices raw inputs (`<= 2000` chars) before regex redaction, caps the ring buffer strictly at 30 distinct entries,
 *   short-circuits 2xx/3xx Resource Timing entries before any allocation, and coalesces repeat-count listener notifications.
 * - Drains any pre-shell early errors captured by `early-errors.ts` on mount, and tears down cleanly when UAT ends.
 */

const MESSAGE_MAX = 300;
const URL_MAX = 300;
const RAW_INPUT_LIMIT = 2000;
const URL_IN_TEXT = /\b(?:https?|wss?):\/\/[^\s"'<>()`]+/gi;

function currentOrigin(): string {
  return typeof window === "undefined" ? "https://mindmosaic.local" : window.location.origin;
}

/**
 * Keeps origin (only when cross-origin or ws/wss), path and query parameter NAMES.
 * Values, fragments, and embedded URL credentials are dropped.
 */
export function sanitizeDiagnosticUrl(raw: string, origin: string = currentOrigin()): string {
  try {
    const trimmed = raw.slice(0, RAW_INPUT_LIMIT);
    const parsed = new URL(trimmed, origin);
    if (parsed.protocol === "data:" || parsed.protocol === "blob:") return `[${parsed.protocol.slice(0, -1)} URL]`;
    parsed.username = "";
    parsed.password = "";
    const keys = Array.from(new Set(parsed.searchParams.keys())).slice(0, 20);
    const query = keys.length > 0 ? `?${keys.map((key) => `${key.slice(0, 40)}=…`).join("&")}` : "";
    const isSameHttpOrigin = parsed.origin === origin && (parsed.protocol === "http:" || parsed.protocol === "https:");
    const base = isSameHttpOrigin ? parsed.pathname : `${parsed.origin}${parsed.pathname}`;
    return redactSensitiveText(`${base}${query}`).slice(0, URL_MAX);
  } catch {
    return "[unparseable URL]";
  }
}

/** Redacts secrets/emails/codes, replaces embedded URLs with their sanitised form, collapses whitespace and truncates. */
export function sanitizeDiagnosticMessage(raw: string, origin: string = currentOrigin()): string {
  const bounded = raw.slice(0, RAW_INPUT_LIMIT);
  const withoutUrls = bounded.replace(URL_IN_TEXT, (match) => sanitizeDiagnosticUrl(match, origin));
  const clean = redactSensitiveText(withoutUrls).replace(/\s+/g, " ").trim();
  return (clean || "(empty message)").slice(0, MESSAGE_MAX);
}

/**
 * Turns console arguments into one line WITHOUT serialising objects (they may hold user or assessment data):
 * strings, numbers and booleans are kept, an Error contributes `Name: message`, anything else becomes a type placeholder.
 */
export function describeConsoleArgs(args: readonly unknown[]): string {
  const parts: string[] = [];
  for (const arg of args.slice(0, 6)) {
    if (typeof arg === "string") parts.push(arg.slice(0, MESSAGE_MAX));
    else if (typeof arg === "number" || typeof arg === "boolean") parts.push(String(arg));
    else if (arg instanceof Error) parts.push(`${arg.name}: ${arg.message.slice(0, MESSAGE_MAX)}`.slice(0, MESSAGE_MAX));
    else if (arg === null || arg === undefined) parts.push(String(arg));
    else parts.push(Array.isArray(arg) ? "[Array]" : `[${typeof arg}]`);
  }
  return parts.join(" ");
}

export function describeRejectionReason(reason: unknown): string {
  if (reason instanceof Error) return `${reason.name}: ${reason.message.slice(0, MESSAGE_MAX)}`;
  if (typeof reason === "string") return reason.slice(0, MESSAGE_MAX);
  if (reason === null || reason === undefined) return String(reason);
  return `[${typeof reason}]`;
}

/**
 * The assistant's own API calls and framework dev HMR sockets are not evidence about the page under test.
 */
export function isUatAssistantOwnRequest(raw: string, origin: string = currentOrigin()): boolean {
  try {
    const parsed = new URL(raw, origin);
    if (parsed.pathname.startsWith("/_next/webpack-hmr") || parsed.pathname.startsWith("/_next/hmr")) {
      return true;
    }
    return parsed.origin === origin && (parsed.pathname === "/api/uat" || parsed.pathname.startsWith("/api/uat/"));
  } catch {
    return false;
  }
}

interface CollectorState {
  entries: Map<string, UatDiagnosticEntry>;
  collectingSince: string;
  truncated: boolean;
  httpStatusSupported: boolean;
  listeners: Set<() => void>;
  teardown: (() => void) | null;
  installCount: number;
  /** Cached immutable snapshot (stable identity between changes, as useSyncExternalStore requires). */
  snapshot: UatDiagnostics | null;
  coalescedNotifyScheduled: boolean;
}

let state: CollectorState | null = null;

function getState(): CollectorState {
  if (!state) {
    state = {
      entries: new Map(),
      collectingSince: new Date().toISOString(),
      truncated: false,
      httpStatusSupported:
        typeof PerformanceResourceTiming !== "undefined" &&
        "responseStatus" in PerformanceResourceTiming.prototype,
      listeners: new Set(),
      teardown: null,
      installCount: 0,
      snapshot: null,
      coalescedNotifyScheduled: false,
    };
  }
  return state;
}

function flushListeners(s: CollectorState): void {
  for (const listener of s.listeners) {
    try {
      listener();
    } catch {
      // A listener failure must never break the page or recurse into console.error.
    }
  }
}

function notify(s: CollectorState, immediate: boolean = true): void {
  s.snapshot = null;
  if (s.listeners.size === 0) return;
  if (immediate) {
    flushListeners(s);
    return;
  }
  if (s.coalescedNotifyScheduled) return;
  s.coalescedNotifyScheduled = true;
  queueMicrotask(() => {
    s.coalescedNotifyScheduled = false;
    flushListeners(s);
  });
}

export interface RecordDiagnosticInput {
  readonly kind: UatDiagnosticKind;
  readonly message: string;
  readonly url?: string | null;
  readonly status?: number | null;
  readonly route?: string;
  readonly at?: string;
}

/** Adds (or de-duplicates into) the buffer. Inputs are sanitised here, so callers may pass raw values. */
export function recordUatDiagnostic(input: RecordDiagnosticInput): void {
  const s = getState();
  const origin = currentOrigin();
  const message = sanitizeDiagnosticMessage(input.message, origin);
  const url = input.url ? sanitizeDiagnosticUrl(input.url, origin) : null;
  const status = typeof input.status === "number" && input.status >= 0 && input.status <= 999 ? input.status : null;
  const rawRoute = (input.route ?? (typeof window === "undefined" ? "/" : window.location.pathname)).slice(0, 500);
  const route = redactSensitiveText(rawRoute).slice(0, 500);
  const at = input.at ?? new Date().toISOString();
  const key = `${input.kind}|${status ?? ""}|${url ?? ""}|${message}`;

  const existing = s.entries.get(key);
  if (existing) {
    s.entries.delete(key);
    s.entries.set(key, { ...existing, count: Math.min(existing.count + 1, 100_000), lastSeenAt: at, route });
    // Coalesce rapid repeat bursts so a tight error loop cannot trigger synchronous render storms.
    notify(s, false);
  } else {
    s.entries.set(key, { kind: input.kind, message, route, url, status, firstSeenAt: at, lastSeenAt: at, count: 1 });
    while (s.entries.size > UAT_DIAGNOSTICS_MAX_ENTRIES) {
      const oldest = s.entries.keys().next().value;
      if (oldest === undefined) break;
      s.entries.delete(oldest);
      s.truncated = true;
    }
    notify(s, true);
  }
}

/**
 * Immutable copy of the buffer (oldest first), suitable for storing on a defect. The same object is returned until the
 * buffer changes, so it can back `useSyncExternalStore`.
 */
export function getUatDiagnosticsSnapshot(): UatDiagnostics {
  const s = getState();
  if (!s.snapshot) {
    s.snapshot = Object.freeze({
      entries: Object.freeze(Array.from(s.entries.values())) as UatDiagnostics["entries"],
      collectingSince: s.collectingSince,
      httpStatusSupported: s.httpStatusSupported,
      truncated: s.truncated,
    });
  }
  return s.snapshot;
}

const SERVER_SNAPSHOT: UatDiagnostics = Object.freeze({
  entries: [],
  collectingSince: new Date(0).toISOString(),
  httpStatusSupported: false,
  truncated: false,
});

/** Server render has no browser evidence. */
export function getUatDiagnosticsServerSnapshot(): UatDiagnostics {
  return SERVER_SNAPSHOT;
}

/** Empties the buffer (after a defect is saved, or on the tester's request) and restarts the "since" clock. */
export function clearUatDiagnostics(): void {
  const s = getState();
  s.entries.clear();
  s.truncated = false;
  s.collectingSince = new Date().toISOString();
  notify(s, true);
}

export function subscribeToUatDiagnostics(listener: () => void): () => void {
  const s = getState();
  s.listeners.add(listener);
  return () => {
    s.listeners.delete(listener);
  };
}

function readResponseStatus(entry: PerformanceEntry): number | null {
  const value = (entry as PerformanceEntry & { responseStatus?: unknown }).responseStatus;
  return typeof value === "number" ? value : null;
}

/**
 * Starts capture on this tab. Idempotent and reference-counted: the returned function stops capture (and restores
 * `console.error`, `fetch`, `XMLHttpRequest`, and `WebSocket` if nothing replaced them since) once every installer has released it.
 */
export function installUatDiagnostics(): () => void {
  if (typeof window === "undefined") return () => {};
  const s = getState();
  s.installCount += 1;

  // Drain any pre-shell early boot/hydration errors before attaching full listeners.
  for (const early of consumeEarlyUatErrors()) {
    recordUatDiagnostic({
      kind: early.kind,
      message: early.message,
      url: early.url,
      route: early.route,
      at: early.at,
    });
  }

  if (!s.teardown) {
    const originalConsoleError = console.error;
    let inConsoleHook = false;
    const wrappedConsoleError = function wrappedConsoleError(this: unknown, ...args: unknown[]) {
      if (!inConsoleHook) {
        inConsoleHook = true;
        try {
          recordUatDiagnostic({ kind: "console_error", message: describeConsoleArgs(args) });
        } catch {
          // Capture must never change what the page sees.
        } finally {
          inConsoleHook = false;
        }
      }
      return originalConsoleError.apply(console, args as []);
    };
    console.error = wrappedConsoleError;

    const onError = (event: Event) => {
      const target = event.target;
      if (target && target !== window && target instanceof Element) {
        const src =
          target.getAttribute("src") ?? (target instanceof HTMLLinkElement ? target.href : null) ?? null;
        recordUatDiagnostic({
          kind: "resource_failed",
          message: `<${target.tagName.toLowerCase()}> failed to load`,
          url: src,
        });
        return;
      }
      const errorEvent = event as ErrorEvent;
      const err = errorEvent.error;
      recordUatDiagnostic({
        kind: "uncaught_error",
        message:
          err instanceof Error
            ? `${err.name}: ${err.message.slice(0, MESSAGE_MAX)}`
            : errorEvent.message || "Uncaught error",
        url: errorEvent.filename || null,
      });
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      recordUatDiagnostic({ kind: "unhandled_rejection", message: describeRejectionReason(event.reason) });
    };
    // Capture phase: resource load errors do not bubble.
    window.addEventListener("error", onError, true);
    window.addEventListener("unhandledrejection", onRejection);

    // 1. Observe (never modify) fetch: same arguments to the original, same promise back to the caller.
    const originalFetch = typeof window.fetch === "function" ? window.fetch : null;
    const fetchObservedFrom = typeof performance !== "undefined" ? performance.now() : 0;
    let wrappedFetch: typeof window.fetch | null = null;
    if (originalFetch) {
      wrappedFetch = function observedFetch(...args: Parameters<typeof fetch>) {
        const promise = originalFetch.apply(window, args);
        try {
          const [input, init] = args;
          const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
          if (isUatAssistantOwnRequest(url)) return promise;
          const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase().slice(0, 10);
          promise.then(
            (response) => {
              if (response.status >= 400) {
                recordUatDiagnostic({
                  kind: "http_error",
                  message: `HTTP ${response.status} (${method})`,
                  url,
                  status: response.status,
                });
              }
            },
            (error: unknown) => {
              if (error instanceof DOMException && error.name === "AbortError") return;
              recordUatDiagnostic({
                kind: "request_failed",
                message: `${method} request failed: ${describeRejectionReason(error)}`,
                url,
              });
            },
          );
        } catch {
          // Observation must never change what the caller gets.
        }
        return promise;
      } as typeof window.fetch;
      window.fetch = wrappedFetch;
    }

    // 2. Passively observe XMLHttpRequest via WeakMap metadata (zero expando properties, bodies/headers untouched).
    const xhrProto = typeof XMLHttpRequest !== "undefined" ? XMLHttpRequest.prototype : null;
    const originalXhrOpen = xhrProto?.open ?? null;
    const originalXhrSend = xhrProto?.send ?? null;
    const xhrObservedFrom = typeof performance !== "undefined" ? performance.now() : 0;
    let wrappedXhrOpen: typeof XMLHttpRequest.prototype.open | null = null;
    let wrappedXhrSend: typeof XMLHttpRequest.prototype.send | null = null;
    if (xhrProto && originalXhrOpen && originalXhrSend) {
      const xhrMeta = new WeakMap<XMLHttpRequest, { method: string; url: string }>();
      wrappedXhrOpen = function observedXhrOpen(
        this: XMLHttpRequest,
        method: string,
        url: string | URL,
        ...rest: unknown[]
      ) {
        try {
          xhrMeta.set(this, {
            method: String(method || "GET").toUpperCase().slice(0, 10),
            url: typeof url === "string" ? url : url.href,
          });
        } catch {
          // Never block XHR open.
        }
        return (originalXhrOpen as (...a: unknown[]) => void).apply(this, [method, url, ...rest]);
      } as typeof XMLHttpRequest.prototype.open;

      wrappedXhrSend = function observedXhrSend(
        this: XMLHttpRequest,
        body?: Document | XMLHttpRequestBodyInit | null,
      ) {
        try {
          const meta = xhrMeta.get(this);
          if (meta && !isUatAssistantOwnRequest(meta.url)) {
            const onLoad = () => {
              if (this.status >= 400) {
                recordUatDiagnostic({
                  kind: "http_error",
                  message: `HTTP ${this.status} (${meta.method} XHR)`,
                  url: meta.url,
                  status: this.status,
                });
              }
            };
            const onErr = () => {
              recordUatDiagnostic({
                kind: "request_failed",
                message: `${meta.method} XHR request failed`,
                url: meta.url,
              });
            };
            const onTimeout = () => {
              recordUatDiagnostic({
                kind: "request_failed",
                message: `${meta.method} XHR timed out`,
                url: meta.url,
              });
            };
            const cleanup = () => {
              this.removeEventListener("load", onLoad);
              this.removeEventListener("error", onErr);
              this.removeEventListener("timeout", onTimeout);
            };
            this.addEventListener("load", onLoad, { once: true, passive: true });
            this.addEventListener("error", onErr, { once: true, passive: true });
            this.addEventListener("timeout", onTimeout, { once: true, passive: true });
            this.addEventListener("loadend", cleanup, { once: true, passive: true });
          }
        } catch {
          // Never interfere with XHR send.
        }
        return originalXhrSend.call(this, body);
      };

      xhrProto.open = wrappedXhrOpen;
      xhrProto.send = wrappedXhrSend;
    }

    // 3. Passively observe WebSocket connection errors & abnormal closes via a transparent Proxy (preserves instanceof & static constants).
    const OriginalWebSocket = typeof window.WebSocket === "function" ? window.WebSocket : null;
    let ProxiedWebSocket: typeof WebSocket | null = null;
    if (OriginalWebSocket) {
      ProxiedWebSocket = new Proxy(OriginalWebSocket, {
        construct(target, argArray, newTarget) {
          const ws = Reflect.construct(target, argArray, newTarget) as WebSocket;
          try {
            const rawUrl = argArray[0] instanceof URL ? argArray[0].href : String(argArray[0] ?? "");
            if (rawUrl && !isUatAssistantOwnRequest(rawUrl)) {
              let reported = false;
              ws.addEventListener(
                "error",
                () => {
                  if (reported) return;
                  reported = true;
                  recordUatDiagnostic({
                    kind: "websocket_failed",
                    message: "WebSocket error",
                    url: rawUrl,
                  });
                },
                { once: true, passive: true },
              );
              ws.addEventListener(
                "close",
                (event: CloseEvent) => {
                  // Normal closure (1000) and going-away page navigation (1001) are expected lifecycle events.
                  if (reported || event.wasClean || event.code === 1000 || event.code === 1001) return;
                  reported = true;
                  recordUatDiagnostic({
                    kind: "websocket_failed",
                    message: `WebSocket closed abnormally (code ${event.code})`,
                    url: rawUrl,
                  });
                },
                { once: true, passive: true },
              );
            }
          } catch {
            // Never alter native WebSocket construction.
          }
          return ws;
        },
      });
      window.WebSocket = ProxiedWebSocket;
    }

    // 4. Buffered Resource / Navigation Timing observer for pre-mount 4xx/5xx documents & static assets.
    const observers: PerformanceObserver[] = [];
    if (s.httpStatusSupported && typeof PerformanceObserver !== "undefined") {
      const handleEntries = (list: PerformanceObserverEntryList) => {
        for (const entry of list.getEntries()) {
          // Fast path: 99%+ of resources are 2xx/3xx; skip with zero string or URL allocations.
          const status = readResponseStatus(entry);
          if (status === null || status < 400) continue;

          const initiator = (entry as PerformanceResourceTiming).initiatorType;
          const observedByFetch =
            wrappedFetch !== null && initiator === "fetch" && entry.startTime >= fetchObservedFrom;
          const observedByXhr =
            wrappedXhrSend !== null && initiator === "xmlhttprequest" && entry.startTime >= xhrObservedFrom;
          if (!observedByFetch && !observedByXhr && !isUatAssistantOwnRequest(entry.name)) {
            recordUatDiagnostic({
              kind: "http_error",
              message: `HTTP ${status}`,
              url: entry.name,
              status,
            });
          }
        }
      };
      for (const type of ["resource", "navigation"] as const) {
        try {
          const observer = new PerformanceObserver(handleEntries);
          observer.observe({ type, buffered: true });
          observers.push(observer);
        } catch {
          // Entry type unsupported in this browser: that source is simply unavailable.
        }
      }
    }

    s.teardown = () => {
      if (console.error === wrappedConsoleError) console.error = originalConsoleError;
      if (wrappedFetch && originalFetch && window.fetch === wrappedFetch) window.fetch = originalFetch;
      if (xhrProto && wrappedXhrOpen && originalXhrOpen && xhrProto.open === wrappedXhrOpen) {
        xhrProto.open = originalXhrOpen;
      }
      if (xhrProto && wrappedXhrSend && originalXhrSend && xhrProto.send === wrappedXhrSend) {
        xhrProto.send = originalXhrSend;
      }
      if (ProxiedWebSocket && OriginalWebSocket && window.WebSocket === ProxiedWebSocket) {
        window.WebSocket = OriginalWebSocket;
      }
      window.removeEventListener("error", onError, true);
      window.removeEventListener("unhandledrejection", onRejection);
      for (const observer of observers) observer.disconnect();
    };
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    const current = getState();
    current.installCount = Math.max(0, current.installCount - 1);
    if (current.installCount === 0 && current.teardown) {
      current.teardown();
      current.teardown = null;
    }
  };
}

/** Test-only: forget all state (including any early pre-shell buffer). */
export function resetUatDiagnosticsForTests(): void {
  if (state?.teardown) state.teardown();
  state = null;
  resetEarlyUatErrorsForTests();
}

export const DIAGNOSTIC_KIND_LABELS: Record<UatDiagnosticKind, string> = {
  console_error: "Console error",
  uncaught_error: "Uncaught error",
  unhandled_rejection: "Unhandled promise rejection",
  http_error: "HTTP error",
  request_failed: "Request failed",
  resource_failed: "Resource failed to load",
  websocket_failed: "WebSocket failed",
};
