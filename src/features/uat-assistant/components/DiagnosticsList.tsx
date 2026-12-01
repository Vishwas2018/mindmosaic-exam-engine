import type { UatDiagnostics } from "../types";
import { DIAGNOSTIC_KIND_LABELS } from "../utils/diagnostics";

/** Read-only list of sanitised console & network evidence (used in the report dialog and the defect detail). */
export function DiagnosticsList({
  diagnostics,
  testId,
  limit,
}: {
  diagnostics: UatDiagnostics;
  testId?: string;
  limit?: number;
}) {
  const entries = [...diagnostics.entries].reverse();
  const shown = typeof limit === "number" ? entries.slice(0, limit) : entries;
  const hidden = entries.length - shown.length;

  return (
    <div data-testid={testId} className="rounded-xl border border-mm-line bg-mm-page p-3 text-xs">
      <p className="font-semibold text-mm-ink-soft">
        Console &amp; network evidence (sanitised) · <span className="tabular-nums">{entries.length}</span>
      </p>
      <ul className="mt-1.5 max-h-52 space-y-1.5 overflow-y-auto pr-1">
        {shown.map((entry) => (
          <li
            key={`${entry.kind}|${entry.status ?? ""}|${entry.url ?? ""}|${entry.message}`}
            className="leading-5 text-mm-ink break-words"
          >
            <span className="font-semibold">{DIAGNOSTIC_KIND_LABELS[entry.kind]}</span>
            {entry.status !== null && <span className="tabular-nums"> {entry.status}</span>}
            {entry.count > 1 && <span className="text-mm-muted tabular-nums"> ×{entry.count}</span>}
            <span className="text-mm-muted"> · {entry.route}</span>
            <span className="block text-mm-ink-soft">{entry.message}</span>
            {entry.url && <code className="block font-mono text-mm-muted break-all">{entry.url}</code>}
          </li>
        ))}
      </ul>
      {hidden > 0 && <p className="mt-1.5 text-mm-muted tabular-nums">+{hidden} older entries (all are attached)</p>}
      {diagnostics.truncated && <p className="mt-1.5 text-mm-muted">Older entries beyond the cap were dropped.</p>}
    </div>
  );
}
