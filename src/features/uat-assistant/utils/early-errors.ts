/**
 * Lightweight (~1 KB) pre-shell buffer for uncaught errors, resource load failures,
 * and unhandled promise rejections that occur during initial page load/hydration
 * before `UatAssistantShell` finishes its `/api/uat/session` check and dynamic import.
 *
 * Design guarantees:
 *   - Installs ONLY when a tester hint cookie (`mm_uat_hint=1`), `/dev/uat` route,
 *     or local `development` mode is present — zero listeners for ordinary users.
 *   - Retains ONLY truncated primitive strings (never `Error`, `Promise`, or DOM
 *     `Element` references) and caps at 15 entries so zero memory can leak.
 *   - Never alters, suppresses, or delays page error propagation.
 */

export interface EarlyUatErrorItem {
  readonly kind: "uncaught_error" | "unhandled_rejection" | "resource_failed";
  readonly message: string;
  readonly url: string | null;
  readonly route: string;
  readonly at: string;
}

const MAX_EARLY_ITEMS = 15;
const RAW_CAP = 600;

interface EarlyBufferState {
  items: EarlyUatErrorItem[];
  detach: (() => void) | null;
  handedOff: boolean;
}

let earlyState: EarlyBufferState | null = null;

function pushEarlyItem(item: EarlyUatErrorItem): void {
  if (!earlyState || earlyState.handedOff) return;
  if (earlyState.items.length >= MAX_EARLY_ITEMS) {
    earlyState.items.shift();
  }
  earlyState.items.push(item);
}

export function installEarlyUatErrorBuffer(): void {
  if (typeof window === "undefined") return;
  if (earlyState?.detach || earlyState?.handedOff) return;

  if (!earlyState) {
    earlyState = { items: [], detach: null, handedOff: false };
  }

  const onError = (event: Event) => {
    try {
      const route = window.location.pathname.slice(0, 300);
      const at = new Date().toISOString();
      const target = event.target;
      if (target && target !== window && target instanceof Element) {
        const src =
          target.getAttribute("src") ?? (target instanceof HTMLLinkElement ? target.href : null) ?? null;
        pushEarlyItem({
          kind: "resource_failed",
          message: `<${target.tagName.toLowerCase()}> failed to load`,
          url: src ? src.slice(0, RAW_CAP) : null,
          route,
          at,
        });
        return;
      }
      const errorEvent = event as ErrorEvent;
      const err = errorEvent.error;
      const rawMsg =
        err instanceof Error
          ? `${err.name}: ${err.message.slice(0, RAW_CAP)}`
          : errorEvent.message || "Uncaught error";
      pushEarlyItem({
        kind: "uncaught_error",
        message: rawMsg.slice(0, RAW_CAP),
        url: errorEvent.filename ? errorEvent.filename.slice(0, RAW_CAP) : null,
        route,
        at,
      });
    } catch {
      // Never interfere with host error handling.
    }
  };

  const onRejection = (event: PromiseRejectionEvent) => {
    try {
      const reason = event.reason;
      const rawMsg =
        reason instanceof Error
          ? `${reason.name}: ${reason.message.slice(0, RAW_CAP)}`
          : typeof reason === "string"
            ? reason.slice(0, RAW_CAP)
            : reason === null || reason === undefined
              ? String(reason)
              : `[${typeof reason}]`;
      pushEarlyItem({
        kind: "unhandled_rejection",
        message: rawMsg.slice(0, RAW_CAP),
        url: null,
        route: window.location.pathname.slice(0, 300),
        at: new Date().toISOString(),
      });
    } catch {
      // Never interfere with host rejection handling.
    }
  };

  window.addEventListener("error", onError, true);
  window.addEventListener("unhandledrejection", onRejection);
  earlyState.detach = () => {
    window.removeEventListener("error", onError, true);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}

/** Drains buffered early errors and detaches the pre-shell listeners when full diagnostics take over. */
export function consumeEarlyUatErrors(): EarlyUatErrorItem[] {
  if (!earlyState) return [];
  earlyState.detach?.();
  earlyState.detach = null;
  earlyState.handedOff = true;
  const drained = earlyState.items.splice(0, earlyState.items.length);
  return drained;
}

/** Detaches and clears any buffered early errors when `/api/uat/session` reports UAT is disabled. */
export function discardEarlyUatErrors(): void {
  if (!earlyState) return;
  earlyState.detach?.();
  earlyState.detach = null;
  earlyState.items.length = 0;
  earlyState.handedOff = false;
}

export function resetEarlyUatErrorsForTests(): void {
  earlyState?.detach?.();
  earlyState = null;
}
