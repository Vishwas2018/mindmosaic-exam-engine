import type { UatPortalSurface } from "../types";

/**
 * Query and hash parameter names that may carry auth tokens, reset codes,
 * secrets, session identifiers, or personal identifiers and must never be recorded in defect reports.
 */
const SENSITIVE_PARAM_PATTERN =
  /^(token|token_hash|access_token|refresh_token|provider_token|id_token|code|apikey|api_key|key|secret|client_secret|password|passwd|pin|otp|auth|signature|sig|nonce|email|child|child_id|student|student_id|user_id|oobcode|invite|state)$/i;

/**
 * Secret-like token, credential, PII, and unpublished assessment answer-key patterns
 * redacted from free-text notes, DOM snippets, console diagnostics, and outbound AI / GitHub payloads.
 */
const SECRET_PATTERNS: readonly { pattern: RegExp; replacement: string }[] = [
  // Postgres / database connection strings
  {
    pattern: /\bpostgres(?:ql)?:\/\/[^\s"'<>()`]+/gi,
    replacement: "postgresql://[REDACTED_DB_URL]",
  },
  // JWT tokens (three base64url segments starting with eyJ)
  {
    pattern: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
    replacement: "[REDACTED_JWT]",
  },
  // Bearer / Basic authorization headers
  {
    pattern: /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/-]+=*/gi,
    replacement: "$1 [REDACTED_TOKEN]",
  },
  // Stripe, Supabase, GitHub, OpenAI, Anthropic, Google, NVIDIA NIM API key & session shapes
  {
    pattern:
      /\b(sk_(?:live|test)_[A-Za-z0-9]{10,}|rk_(?:live|test)_[A-Za-z0-9]{10,}|pk_(?:live|test)_[A-Za-z0-9]{10,}|cs_(?:live|test)_[A-Za-z0-9_]{10,}|whsec_[A-Za-z0-9]{10,}|sbp_[A-Za-z0-9]{10,}|sb_(?:secret|publishable)_[A-Za-z0-9_-]{10,}|ghp_[A-Za-z0-9]{16,}|gho_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{20,}|sk-ant-[A-Za-z0-9_-]{12,}|sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{25,}|nvapi-[A-Za-z0-9_-]{16,})\b/g,
    replacement: "[REDACTED_KEY]",
  },
  // Named MindMosaic cookies and *_SECRET_KEY / *_WEBHOOK_SECRET / *_SERVICE_ROLE_KEY / *_API_KEY env assignments
  {
    pattern:
      /\b(mm_uat_tester|sb-[a-z0-9-]+-auth-token|[A-Z][A-Z0-9_]*_(?:SECRET_KEY|WEBHOOK_SECRET|SERVICE_ROLE_KEY|API_KEY|GITHUB_TOKEN|GATE_SECRET))\s*([:=])\s*([^\s,;'"`]{4,})/gi,
    replacement: "$1$2[REDACTED]",
  },
  // Explicit key/password/pin assignments in text (e.g. password=..., pin: 123456)
  {
    pattern:
      /\b(password|passwd|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|pin)\s*([:=])\s*([^\s,;'"`]{3,})/gi,
    replacement: "$1$2[REDACTED]",
  },
  // Student PINs written without a separator ("PIN 194728", "pin is 1234", "pin code 5678").
  {
    pattern: /\b(pin)(\s+(?:is|code|number))?\s+\d{4,8}\b/gi,
    replacement: "$1 [REDACTED]",
  },
  // Explicit student/child login codes ("login code K7XJ-2P9R", "student code: ABCD2345")
  {
    pattern: /\b((?:login|student|child)\s+code(?:\s+is)?)\s*[:=]?\s*[A-Z0-9]{4}-?[A-Z0-9]{4}\b/gi,
    replacement: "$1 [REDACTED_LOGIN_CODE]",
  },
  // Structured assessment answer-key / rationale fields if logged or pasted as JSON
  {
    pattern:
      /"(correctAnswer|correctOption(?:Id)?|answerKey|workedSolution|modelAnswer|markingGuide|distractorRationale|expectedAnswer)"\s*:\s*("[^"]*"|\[[^\]]*\]|-?\d+(?:\.\d+)?|true|false)/gi,
    replacement: '"$1":"[REDACTED_ASSESSMENT_CONTENT]"',
  },
  // Payment card numbers (16 digits in 4x4 groups)
  {
    pattern: /\b(?:\d{4}[ -]){3}\d{4}\b/g,
    replacement: "[REDACTED_CARD]",
  },
  // Australian mobile/landline and international E.164-like phone numbers
  {
    pattern:
      /(?:\+61[\s.-]?4\d{2}[\s.-]?\d{3}[\s.-]?\d{3}\b|\b04\d{2}[\s.-]?\d{3}[\s.-]?\d{3}\b|\(\s*0[2378]\s*\)[\s.-]?\d{4}[\s.-]?\d{4}\b)/g,
    replacement: "[REDACTED_PHONE]",
  },
  // Explicit child/student/parent name labels in notes ("child name: ...", "student_name=...")
  {
    pattern:
      /\b((?:child|student|parent|learner)(?:'s)?\s+full\s+name|child_name|student_name)\s*([:=])\s*([^\n,;."'`]{2,40})/gi,
    replacement: "$1$2[REDACTED_PII]",
  },
];

/**
 * Formatted 4-4 Crockford student login codes (e.g. `CVTN-SBRS`, `2PM7-HFA6`).
 * Requires at least one digit across the 8 characters so hyphenated English words
 * (`READ-ONLY`, `FULL-PAGE`) are never touched; preserves the public UI placeholder
 * `K7XJ-2P9R` and local E2E fixtures (`E2ST*`, `E2SU*`).
 */
const FORMATTED_LOGIN_CODE_PATTERN =
  /\b([23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4})\b/g;

function redactStandaloneLoginCodes(input: string): string {
  return input.replace(FORMATTED_LOGIN_CODE_PATTERN, (match) => {
    if (match === "K7XJ-2P9R" || match.startsWith("E2ST") || match.startsWith("E2SU")) {
      return match;
    }
    const [left = "", right = ""] = match.split("-");
    const hasDigit = /\d/.test(match);
    // Crockford excludes I/L/O, so A/E/U are the only remaining vowels; random letter-only codes like CVTN-SBRS lack vowels in at least one half, whereas English words (DARK-MODE, NEXT-PAGE) have vowels in both.
    const lacksVowelInHalf = !/[AEU]/.test(left) || !/[AEU]/.test(right);
    if (!hasDigit && !lacksVowelInHalf) {
      return match;
    }
    return "[REDACTED_LOGIN_CODE]";
  });
}

/**
 * Synthetic test-account domains that are safe (and useful) to keep in a defect: they identify a fixture, not a
 * person. Every other email address is treated as personal data and replaced.
 * Internal student alias emails (`childcode+...@students.mindmosaic.internal`) encode a child's login code and are
 * redacted unless they belong to the published `e2stud*`/`e2subs*` E2E fixtures.
 */
const SYNTHETIC_EMAIL_DOMAIN = /(?:^|\.)(?:example\.(?:com|org|net)|[a-z0-9-]+\.local|test|invalid|localhost)$/i;
const EMAIL_PATTERN = /\b([A-Za-z0-9._%+-]+)@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)\b/g;

/**
 * Sanitizes a full or relative URL so auth codes, recovery hashes, tokens, and
 * personal query identifiers are never captured in local storage, exports, AI prompts, or GitHub issues.
 */
export function sanitizeUrlForReport(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "/";

  const isRelative = trimmed.startsWith("/");
  try {
    const parsed = new URL(trimmed, "https://mindmosaic.local");
    parsed.username = "";
    parsed.password = "";

    for (const key of Array.from(parsed.searchParams.keys())) {
      if (SENSITIVE_PARAM_PATTERN.test(key)) {
        parsed.searchParams.set(key, "[REDACTED]");
      }
    }

    if (parsed.hash && parsed.hash.length > 1) {
      const hashBody = parsed.hash.slice(1);
      if (hashBody.includes("=")) {
        const hashParams = new URLSearchParams(hashBody);
        let hadSensitive = false;
        for (const key of Array.from(hashParams.keys())) {
          if (SENSITIVE_PARAM_PATTERN.test(key)) {
            hashParams.set(key, "[REDACTED]");
            hadSensitive = true;
          }
        }
        parsed.hash = hadSensitive ? `#${hashParams.toString()}` : parsed.hash;
      }
    }

    const cleanSearch = parsed.search.replace(/%5BREDACTED%5D/g, "[REDACTED]");
    const cleanHash = parsed.hash.replace(/%5BREDACTED%5D/g, "[REDACTED]");

    if (isRelative) {
      return redactSensitiveText(`${parsed.pathname}${cleanSearch}${cleanHash}`);
    }
    return redactSensitiveText(`${parsed.origin}${parsed.pathname}${cleanSearch}${cleanHash}`);
  } catch {
    return redactSensitiveText(trimmed).slice(0, 500);
  }
}

/**
 * Redacts credentials, tokens, API keys, student login codes/PINs, personal emails/phones,
 * and structured assessment answer keys from free-form text while preserving defect observations.
 */
export function redactSensitiveText(input: string): string {
  let result = input;
  for (const { pattern, replacement } of SECRET_PATTERNS) {
    result = result.replace(pattern, replacement);
  }
  result = redactStandaloneLoginCodes(result);
  // Real people's email addresses (parents, testers, teachers) and non-fixture student alias emails
  // never leave the browser in a report: the GitHub repository is public and the AI provider is a third party.
  result = result.replace(EMAIL_PATTERN, (match, localPart: string, domain: string) => {
    if (domain.toLowerCase() === "students.mindmosaic.internal") {
      return /^childcode\+e2s(?:tud|ubs)\d+$/i.test(localPart) ? match : "[REDACTED_STUDENT_ALIAS]";
    }
    return SYNTHETIC_EMAIL_DOMAIN.test(domain) ? match : "[REDACTED_EMAIL]";
  });
  return result;
}

/**
 * Classifies the MindMosaic portal surface from a route pathname.
 */
export function detectPortalSurface(pathname: string): UatPortalSurface {
  const clean = pathname.split("?")[0]?.split("#")[0] ?? "/";
  if (clean === "/admin" || clean.startsWith("/admin/")) return "admin";
  if (
    clean === "/student" ||
    clean.startsWith("/student/") ||
    clean === "/exam" ||
    clean.startsWith("/exam/") ||
    clean === "/practice/session" ||
    clean.startsWith("/practice/session/") ||
    clean === "/results" ||
    clean.startsWith("/results/")
  ) {
    return "student";
  }
  if (
    clean === "/parent" ||
    clean.startsWith("/parent/") ||
    clean === "/billing" ||
    clean.startsWith("/billing/")
  ) {
    return "parent";
  }
  if (clean === "/teacher" || clean.startsWith("/teacher/")) return "teacher";
  if (clean === "/dev" || clean.startsWith("/dev/") || clean === "/showcase") return "dev";
  return "public";
}

/**
 * Routes where draft / unpublished question bank content, marking rubrics, or answer keys may be
 * rendered for review or restricted pilots. On these surfaces, visible text snippets inside non-control
 * containers are omitted so unpublished assessment content is never scraped into reports, AI prompts, or GitHub.
 */
export function isUnpublishedReviewSurface(pathname: string): boolean {
  const clean = pathname.split("?")[0] ?? "";
  return (
    clean === "/admin/review" ||
    clean.startsWith("/admin/review/") ||
    clean.startsWith("/admin/questions") ||
    clean.startsWith("/admin/papers") ||
    clean.startsWith("/admin/publication") ||
    clean.startsWith("/admin/writing") ||
    clean.startsWith("/student/vihaan") ||
    clean.startsWith("/parent/vihaan") ||
    clean.startsWith("/writing/mark") ||
    clean.startsWith("/teacher/marking") ||
    clean.startsWith("/dev/writing") ||
    clean.startsWith("/dev/bar-model")
  );
}

const SENSITIVE_SELECTOR = [
  'input[type="password"]',
  'input[type="hidden"]',
  'input[autocomplete*="password"]',
  'input[autocomplete="one-time-code"]',
  'input[autocomplete^="cc-"]',
  'input[autocomplete="tel"]',
  'input[autocomplete="name"]',
  'input[autocomplete="given-name"]',
  'input[autocomplete="family-name"]',
  'input[name*="password" i]',
  'input[name*="secret" i]',
  'input[name*="token" i]',
  'input[name*="pin" i]',
  "[data-sensitive]",
  "[data-uat-redact]",
  "[data-pii]",
  "[data-child-name]",
  "[data-student-name]",
  "[data-correct]",
  "[data-answer]",
  "[data-solution]",
  "[data-explanation]",
  "[data-question-answer]",
  "[data-correct-answer]",
  "[data-rationale]",
  "[data-rubric]",
  "[data-marking-guide]",
  "[data-draft-question]",
  "[data-unpublished]",
  ".worked-solution",
].join(", ");

const QUESTION_ANSWER_REVIEW_SELECTOR = [
  "[data-question-answer]",
  "[data-correct-answer]",
  "[data-rationale]",
  "[data-rubric]",
  "[data-draft-question]",
  "article",
  "pre",
  "code",
].join(", ");

/**
 * Determines whether an element or one of its ancestors carries credentials,
 * tokens, PII, or answer-key material whose text must never be scraped.
 */
export function isSensitiveDomElement(element: Element, pathname: string = "/"): boolean {
  try {
    if (element.matches(SENSITIVE_SELECTOR) || element.closest(SENSITIVE_SELECTOR)) {
      return true;
    }
    const textSample = (element.textContent ?? "").slice(0, 600).toLowerCase();
    if (
      /\b(correct answer|answer key|model answer|worked solution|marking guide|distractor rationale)\b/.test(
        textSample,
      )
    ) {
      return true;
    }
    if (isUnpublishedReviewSurface(pathname)) {
      if (
        element.matches(
          '[data-question-id], [data-question-stem], [data-question-options], fieldset, [role="radiogroup"]',
        ) ||
        element.closest(
          '[data-question-id], [data-question-stem], [data-question-options], fieldset, [role="radiogroup"]',
        )
      ) {
        return true;
      }
      if (
        element.matches(QUESTION_ANSWER_REVIEW_SELECTOR) &&
        /\b(correct|answer|explanation|rationale|solution|stem|passage|prompt|rubric)\b/i.test(
          element.className || element.id || "",
        )
      ) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Summarises a browser User-Agent string into a clean, non-identifying label.
 */
export function summarizeBrowserUserAgent(userAgent: string): string {
  if (!userAgent) return "Unknown browser";
  const os = /Windows NT/i.test(userAgent)
    ? "Windows"
    : /Mac OS X|Macintosh/i.test(userAgent)
      ? "macOS"
      : /Android/i.test(userAgent)
        ? "Android"
        : /iPhone|iPad|iPod/i.test(userAgent)
          ? "iOS"
          : /Linux/i.test(userAgent)
            ? "Linux"
            : "Unknown OS";

  const edge = /Edg\/(\d+)/.exec(userAgent);
  if (edge) return `Edge ${edge[1]} · ${os}`;
  const firefox = /Firefox\/(\d+)/.exec(userAgent);
  if (firefox) return `Firefox ${firefox[1]} · ${os}`;
  const chrome = /Chrome\/(\d+)/.exec(userAgent);
  if (chrome) return `Chrome ${chrome[1]} · ${os}`;
  const safari = /Version\/(\d+).*Safari\//.exec(userAgent);
  if (safari) return `Safari ${safari[1]} · ${os}`;
  return os;
}

export interface UatWorkspaceContext {
  readonly portal: UatPortalSurface;
  readonly activeWorkspace: "admin" | "student" | "parent" | "teacher" | null;
  readonly workspaceEntitled: boolean;
  readonly activeRole: string | null;
}

/**
 * Labels a report with the workspace it was filed from. Pure and advisory: the route is client-observed, so the result
 * is only ever stored on a defect, never used to authorise anything. `entitledRoles` comes from the server.
 */
export function resolveWorkspaceContext(
  pathname: string,
  primaryRole: string | null,
  entitledRoles: readonly string[],
): UatWorkspaceContext {
  const portal = detectPortalSurface(pathname);
  const activeWorkspace =
    portal === "admin" || portal === "student" || portal === "parent" || portal === "teacher" ? portal : null;
  const workspaceEntitled = activeWorkspace === null ? true : entitledRoles.includes(activeWorkspace);
  return {
    portal,
    activeWorkspace,
    workspaceEntitled,
    activeRole: activeWorkspace && workspaceEntitled ? activeWorkspace : primaryRole,
  };
}
