import "./lib/allow-server-only.mts";

import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import postcss from "postcss";
import tailwindcss from "@tailwindcss/postcss";

import { publishedExamBank } from "@/content/questions/practice-bank";
import { getSourceManifestForQuestion } from "@/features/content-governance/approval-verification";
import { CONTENT_HOLDS } from "@/features/content-governance/content-holds";
import { programmeIdForQuestion } from "@/features/content-governance/gate-config";
import { canonicalQuestionHash } from "@/features/content-governance/publication-integrity";
import { getWorkspaceRoot } from "@/features/question-factory/config";
import { buildPublishedQuestion } from "@/features/question-factory/publication/build-published-question";
import { FsFactoryRepository } from "@/features/question-factory/storage";
import { parseCandidateQuestion } from "@/features/question-factory/validation";
import { ExamQuestion } from "@/features/exam-engine/components/ExamQuestion";
import { toCandidateQuestion } from "@/features/exam-engine/types/candidate-question";
import { getPublicationEligibility } from "@/server/publication-evidence";
import type { Question } from "@/schemas/question.schema";
import { evaluateQuestionCorrectness } from "./check-question-correctness.mjs";
import { loadWritingDraftSubjects } from "./lib/writing-draft-tasks";
import { renderWritingReviewSheet } from "./lib/writing-review-sheet";

function formatProgrammeTitle(programmeId: string): string {
  const parts = programmeId.split("-");
  if (parts.length < 3) return programmeId;
  const family = parts[0].toUpperCase();
  const year = parts[1].replace(/^y/, "Year ");
  const subject = parts.slice(2).join(" ").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  return `${family} ${year} ${subject}`;
}

function parseCliArgs(args: readonly string[]): {
  programme?: string;
  skill?: string;
  limit: number;
  offset: number;
  candidateIds?: string[];
  outDir: string;
  csvPath?: string;
  htmlPath?: string;
  writing: boolean;
} {
  let writing = false;
  let programme: string | undefined;
  let candidateIds: string[] | undefined;
  let outDir = "content/question-factory/reports/human-approval";
  let skill: string | undefined;
  let limit = 25;
  let offset = 0;
  let csvPath: string | undefined;
  let htmlPath: string | undefined;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--programme" && args[i + 1]) {
      programme = args[++i];
    } else if (arg === "--skill" && args[i + 1]) {
      skill = args[++i];
    } else if (arg === "--limit" && args[i + 1]) {
      limit = Number(args[++i]);
    } else if (arg === "--offset" && args[i + 1]) {
      offset = Number(args[++i]);
    } else if (arg === "--candidate-ids" && args[i + 1]) {
      candidateIds = args[++i].split(",").map((s) => s.trim()).filter(Boolean);
    } else if (arg === "--out-dir" && args[i + 1]) {
      outDir = args[++i];
    } else if (arg === "--csv" && args[i + 1]) {
      csvPath = args[++i];
    } else if (arg === "--html" && args[i + 1]) {
      htmlPath = args[++i];
    } else if (arg === "--writing") {
      writing = true;
    } else {
      throw new Error(`Unknown or incomplete review-sheet argument: ${arg}`);
    }
  }

  if (writing && (programme || skill || candidateIds)) {
    throw new Error("--writing builds a sheet of writing prompts; it cannot be combined with --programme, --skill or --candidate-ids.");
  }
  if (!programme && !writing) {
    throw new Error("Usage: content:review-sheet -- --programme <id> [--skill <skillId>] [--limit 25] [--offset 0] | --writing [--limit 25]");
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 25) throw new Error("--limit must be an integer from 1 to 25.");
  if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("--offset must be a non-negative integer.");
  return { programme, skill, limit, offset, candidateIds, outDir, csvPath, htmlPath, writing };
}

function escapeCsvCell(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return "";
  const str = String(val);
  if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function renderAnswerKeySummary(question: Question): string {
  const key = question.answerKey;
  if (key.kind === "single_option") {
    const opt = question.options?.find((o) => o.id === key.optionId);
    return `<strong>Single Option:</strong> [${escapeHtml(key.optionId)}] ${escapeHtml(opt?.text ?? "")}`;
  }
  if (key.kind === "multiple_options") {
    const summary = key.optionIds
      .map((id) => {
        const opt = question.options?.find((o) => o.id === id);
        return `[${escapeHtml(id)}] ${escapeHtml(opt?.text ?? "")}`;
      })
      .join(", ");
    return `<strong>Multiple Options:</strong> ${summary}`;
  }
  if (key.kind === "number") {
    return `<strong>Number Value:</strong> ${escapeHtml(String(key.value))}${
      key.tolerance ? ` (±${key.tolerance})` : ""
    }`;
  }
  if (key.kind === "text") {
    return `<strong>Accepted Text:</strong> ${escapeHtml(key.acceptableAnswers.join(" | "))}`;
  }
  if (key.kind === "boolean") {
    return `<strong>Boolean:</strong> ${key.value ? "True" : "False"}`;
  }
  if (key.kind === "manual") {
    return `<strong>Manual Rubric:</strong> ${escapeHtml(key.rubric)}`;
  }
  return `<strong>${escapeHtml(key.kind)}:</strong> ${escapeHtml(JSON.stringify(key))}`;
}

async function writeWritingSheet(options: ReturnType<typeof parseCliArgs>): Promise<void> {
  const subjects = (await loadWritingDraftSubjects()).slice(0, options.limit);
  if (subjects.length === 0) {
    console.log("No writing prompts matched the review criteria.");
    return;
  }
  await mkdir(options.outDir, { recursive: true });
  const sheetId = `review-sheet-writing-prompts-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const finalCsvPath = options.csvPath ?? path.join(options.outDir, `${sheetId}.csv`);
  const finalHtmlPath = options.htmlPath ?? path.join(options.outDir, `${sheetId}.html`);
  const sheet = renderWritingReviewSheet(subjects, path.basename(finalCsvPath));
  await writeFile(finalCsvPath, sheet.csv, { encoding: "utf8", flag: "wx" });
  try {
    await writeFile(finalHtmlPath, sheet.html, { encoding: "utf8", flag: "wx" });
  } catch (error) {
    await unlink(finalCsvPath);
    throw error;
  }
  console.log(`Generated review sheet for ${subjects.length} writing prompt(s):`);
  console.log(`  HTML: ${finalHtmlPath}`);
  console.log(`  CSV:  ${finalCsvPath}`);
}

async function main(): Promise<void> {
  const options = parseCliArgs(process.argv.slice(2));
  if (options.writing) return writeWritingSheet(options);

  let questions: readonly Question[] = publishedExamBank;
  const stagedSources = new Map<string, { revision: number; sourceManifestHash: null }>();
  if (options.candidateIds?.length) {
    const repository = new FsFactoryRepository(getWorkspaceRoot());
    const stagedQuestions: Question[] = [];
    for (const candidateId of options.candidateIds) {
      const record = await repository.read("staged", candidateId) as
        { question?: unknown; provenance?: { revision?: number } } | undefined;
      if (!record) throw new Error(`Candidate ${candidateId} is not staged.`);
      const parsed = parseCandidateQuestion(record.question);
      if (!parsed.ok) throw new Error(`Candidate ${candidateId} has invalid question content.`);
      const built = buildPublishedQuestion(parsed.data);
      if (!built.ok || !Number.isSafeInteger(record.provenance?.revision)) {
        throw new Error(`Candidate ${candidateId} has invalid publication preview or revision.`);
      }
      stagedQuestions.push(built.question);
      stagedSources.set(built.question.id, { revision: record.provenance!.revision!, sourceManifestHash: null });
    }
    questions = stagedQuestions;
  }
  if (options.programme) {
    questions = questions.filter((q) => programmeIdForQuestion(q) === options.programme);
  }
  if (options.skill) questions = questions.filter((q) => q.metadata.skill === options.skill);
  if (!options.candidateIds?.length) {
    // Already signed, or held back for a known defect: neither belongs in front of a reviewer.
    const signed = getPublicationEligibility().approvals;
    questions = questions.filter((q) => !signed.has(q.id) && !Object.hasOwn(CONTENT_HOLDS, q.id));
  }
  questions = questions.slice(options.offset, options.offset + options.limit);

  if (questions.length === 0) {
    console.log("No questions matched the review criteria.");
    return;
  }

  await mkdir(options.outDir, { recursive: true });

  const csvRows: string[] = [
    "questionId,contentHash,revision,sourceManifestHash,correctness,originality,ageAppropriateness,decision,notes",
  ];

  interface ReviewItemData {
    question: Question;
    programmeId: string;
    contentHash: string;
    revision: number;
    sourceManifestHash: string | null;
    isMachineVerifiable: boolean;
    verificationNotes: string[];
    questionHtml: string;
  }

  const reviewItems: ReviewItemData[] = [];
  let machineVerifiableCount = 0;
  let editorialReviewCount = 0;

  for (const q of questions) {
    const programmeId = programmeIdForQuestion(q);
    const contentHash = canonicalQuestionHash(q);
    const source = stagedSources.get(q.id) ?? await getSourceManifestForQuestion(q);
    const correctnessResult = evaluateQuestionCorrectness(q);
    const isMachineVerifiable = correctnessResult.computed && correctnessResult.failures.length === 0;

    if (isMachineVerifiable) {
      machineVerifiableCount++;
    } else {
      editorialReviewCount++;
    }

    const candidate = toCandidateQuestion(q);
    let questionHtml = "";
    try {
      questionHtml = renderToStaticMarkup(React.createElement(ExamQuestion, { question: candidate }));
    } catch (err) {
      questionHtml = `<div class="p-4 bg-red-50 text-red-700">Failed to render question: ${escapeHtml(
        String(err),
      )}</div>`;
    }

    reviewItems.push({
      question: q,
      programmeId,
      contentHash,
      revision: source.revision,
      sourceManifestHash: source.sourceManifestHash,
      isMachineVerifiable,
      verificationNotes: [...correctnessResult.warnings, ...correctnessResult.failures],
      questionHtml,
    });

    // CSV format specified in Section 10:
    // questionId,contentHash,revision,sourceManifestHash,correctness,originality,ageAppropriateness,decision,notes
    // Last 5 columns start BLANK.
    csvRows.push(
      [
        escapeCsvCell(q.id),
        escapeCsvCell(contentHash),
        escapeCsvCell(source.revision),
        escapeCsvCell(source.sourceManifestHash),
        "", // correctness
        "", // originality
        "", // ageAppropriateness
        "", // decision
        "", // notes
      ].join(","),
    );
  }

  // Reuse the application's tokens and actual renderer utilities in this
  // standalone page. No running Next server or prior build is required.
  const stylesheet = path.resolve("src/app/globals.css");
  const rendererStyles = await postcss([tailwindcss({ base: process.cwd() })])
    .process(await readFile(stylesheet, "utf8"), { from: stylesheet });

  // Write CSV
  const sheetId = `review-sheet-${options.programme}-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const csvFileName = `${sheetId}.csv`;
  const finalCsvPath = options.csvPath ?? path.join(options.outDir, csvFileName);
  await writeFile(finalCsvPath, csvRows.join("\r\n") + "\r\n", { encoding: "utf8", flag: "wx" });

  // Generate HTML
  const htmlTitle = options.programme
    ? `Human Review Sheet — ${formatProgrammeTitle(options.programme)}`
    : "MindMosaic Human Publication Review Sheet";

  const htmlContent = `<!DOCTYPE html>
<html lang="en-AU">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(htmlTitle)}</title>
  <style>${rendererStyles.css.replace(/<\/style/gi, "<\\/style")}</style>
  <style>
    :root {
      --font-sans: var(--font-geist, "Helvetica Neue"), system-ui, -apple-system, "Segoe UI", sans-serif;
      --color-primary: var(--mm-brand);
      --color-border: var(--mm-line);
      --color-bg: var(--bg-page);
      --color-card: var(--mm-surface);
      --color-text: var(--mm-ink);
      --color-muted: var(--mm-muted);
      --color-tag-bg: var(--mm-surface-quiet);
      --color-success-bg: var(--mm-positive-soft);
      --color-success-text: var(--mm-positive);
      --color-info-bg: var(--mm-tint);
      --color-info-text: var(--mm-brand);
      --color-warn-bg: var(--mm-warm);
      --color-warn-text: var(--warning);
    }
    body {
      margin: 0;
      font-family: var(--font-sans);
      background-color: var(--color-bg);
      color: var(--color-text);
      line-height: 1.6;
      padding: 2rem 1rem;
    }
    .container { max-width: 960px; margin: 0 auto; }
    header {
      background: var(--color-card);
      border: 1px solid var(--color-border);
      border-radius: 1rem;
      padding: 2rem;
      margin-bottom: 2rem;
      box-shadow: 0 1px 3px rgba(0,0,0,0.05);
    }
    h1 { font-family: var(--font-instrument-sans, "Helvetica Neue"), system-ui, sans-serif; font-size: 1.75rem; color: var(--color-primary); margin-bottom: 0.5rem; }
    .lead { color: var(--color-muted); font-size: 1rem; margin-bottom: 1.5rem; }
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 1rem;
      margin-top: 1rem;
      padding-top: 1rem;
      border-top: 1px solid var(--color-border);
    }
    .stat-card {
      background: var(--color-tag-bg);
      border-radius: 0.5rem;
      padding: 0.75rem 1rem;
    }
    .stat-label { font-size: 0.75rem; text-transform: uppercase; color: var(--color-muted); font-weight: 600; }
    .stat-value { font-size: 1.25rem; font-weight: 700; color: var(--color-primary); }
    .instructions {
      margin-top: 1.5rem;
      padding: 1rem;
      background: var(--color-info-bg);
      color: var(--color-info-text);
      border-radius: 0.5rem;
      font-size: 0.875rem;
    }
    .question-card {
      background: var(--color-card);
      border: 1px solid var(--color-border);
      border-radius: 1rem;
      margin-bottom: 2.5rem;
      padding: 2rem;
      box-shadow: 0 2px 4px rgba(0,0,0,0.04);
    }
    .question-header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 0.75rem;
      margin-bottom: 1.25rem;
      padding-bottom: 1rem;
      border-bottom: 1px solid var(--color-border);
    }
    .question-id { font-size: 1.25rem; font-weight: 700; color: var(--color-primary); }
    .badge {
      display: inline-block;
      padding: 0.25rem 0.6rem;
      border-radius: 9999px;
      font-size: 0.75rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.025em;
    }
    .badge-info { background: var(--color-info-bg); color: var(--color-info-text); }
    .badge-success { background: var(--color-success-bg); color: var(--color-success-text); }
    .badge-warn { background: var(--color-warn-bg); color: var(--color-warn-text); }
    .meta-details {
      display: flex;
      flex-wrap: wrap;
      gap: 1rem;
      font-size: 0.8125rem;
      color: var(--color-muted);
      margin-bottom: 1.5rem;
    }
    .meta-item { display: flex; flex-wrap: wrap; min-width: 0; gap: 0.25rem; }
    .meta-item strong { color: var(--color-text); }
    .student-view-box {
      border: 2px dashed var(--mm-line-quiet);
      border-radius: 0.75rem;
      padding: 1.5rem;
      background: var(--mm-surface-quiet);
      margin-bottom: 1.5rem;
    }
    .student-view-label {
      font-size: 0.75rem;
      font-weight: 700;
      text-transform: uppercase;
      color: var(--mm-muted);
      letter-spacing: 0.05em;
      margin-bottom: 1rem;
    }
    .audit-box {
      background: var(--mm-surface-quiet);
      border: 1px solid var(--color-border);
      border-radius: 0.5rem;
      padding: 1rem;
      margin-top: 1rem;
      font-size: 0.875rem;
    }
    .audit-title { font-weight: 700; color: var(--color-primary); margin-bottom: 0.5rem; }
    .explanation-box {
      margin-top: 0.75rem;
      padding: 0.75rem;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 0.375rem;
    }
    .checklist-table {
      width: 100%;
      margin-top: 1rem;
      border-collapse: collapse;
      font-size: 0.8125rem;
    }
    .checklist-table th, .checklist-table td {
      border: 1px solid var(--color-border);
      padding: 0.5rem 0.75rem;
      text-align: left;
    }
    .checklist-table th { background: var(--color-tag-bg); }
    code { font-family: monospace; background: var(--mm-surface-quiet); padding: 0.1rem 0.3rem; border-radius: 0.25rem; overflow-wrap: anywhere; }
    .decision { margin-top: 1.25rem; padding: 1rem; border: 2px solid var(--color-primary); border-radius: 0.75rem; }
    .decision legend { font-weight: 700; padding: 0 0.5rem; }
    .decision-row { display: flex; flex-wrap: wrap; gap: 0.5rem 1.5rem; }
    .decision label { display: inline-flex; align-items: center; gap: 0.5rem; min-height: 2.75rem; }
    .decision input[type="checkbox"], .decision input[type="radio"] { width: 1.25rem; height: 1.25rem; }
    .decision-notes input { border: 1px solid var(--color-border); border-radius: 0.375rem; padding: 0.4rem; min-width: 12rem; }
    .save-bar { position: sticky; bottom: 0; display: flex; flex-wrap: wrap; gap: 1rem; align-items: center; justify-content: space-between; padding: 1rem; background: var(--color-card); border: 1px solid var(--color-border); border-radius: 0.75rem; }
    .save-bar button { min-height: 2.75rem; padding: 0 1.25rem; border-radius: 0.5rem; background: var(--color-primary); color: #fff; font-weight: 700; }
    @media (max-width: 640px) {
      header, .question-card { padding: 1rem; }
      .student-view-box { padding: 0.75rem; }
      .question-id, .checklist-table td { overflow-wrap: anywhere; }
      .checklist-table th, .checklist-table td { padding: 0.5rem; }
    }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <h1>${escapeHtml(htmlTitle)}</h1>
      <p class="lead">
        Mandatory Human Review Gate. Material production presentation re-rendered via deterministic visual pipeline.
        Review all criteria before approving in the accompanying CSV sheet.
      </p>

      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-label">Total Questions</div>
          <div class="stat-value">${reviewItems.length}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Machine-Verifiable (Current)</div>
          <div class="stat-value">${machineVerifiableCount}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Editorial Review Required</div>
          <div class="stat-value">${editorialReviewCount}</div>
        </div>
      </div>

      <div class="instructions">
        <strong>Review Instructions:</strong>
        <ol style="margin-left: 1.5rem; margin-top: 0.5rem;">
          <li>Review each question against the three criteria: <strong>Correctness</strong>, <strong>Originality</strong>, and <strong>Age-appropriateness</strong>.</li>
          <li>Choose <code>approve</code>, <code>revise</code> or <code>reject</code> under each question. Nothing is chosen for you. Then press <strong>Download my decisions</strong> at the bottom. (You can fill in the companion CSV <code>${escapeHtml(path.basename(finalCsvPath))}</code> by hand instead.)</li>
          <li>For an approval, all three checks must be marked <code>yes</code>. Blank decision means not reviewed.</li>
          <li>${options.candidateIds?.length
            ? `Publish these staged candidates using <code>npm run questions:publish -- --candidate-ids ${escapeHtml(options.candidateIds.join(","))} --sheet &lt;path&gt; --reviewer "&lt;Your Full Name&gt;"</code>.`
            : `Record historical approvals using <code>npm run content:record-approvals -- --sheet &lt;path&gt; --reviewer "&lt;Your Full Name&gt;"</code>.`}</li>
        </ol>
      </div>
    </header>

    <main>
      ${reviewItems
        .map(
          (item, idx) => `
      <article class="question-card" id="q-${escapeHtml(item.question.id)}">
        <div class="question-header">
          <div class="question-id">#${idx + 1}: ${escapeHtml(item.question.id)}</div>
          <div>
            <span class="badge ${item.isMachineVerifiable ? "badge-success" : "badge-warn"}">
              ${item.isMachineVerifiable ? "Machine-Verifiable Answer" : "Editorial Review Required"}
            </span>
            <span class="badge badge-info">${escapeHtml(item.question.examStyle.replace("_style", ""))}</span>
          </div>
        </div>

        <div class="meta-details">
          <div class="meta-item"><span>Programme:</span> <strong>${escapeHtml(formatProgrammeTitle(item.programmeId))}</strong></div>
          <div class="meta-item"><span>Year:</span> <strong>Year ${item.question.yearLevel}</strong></div>
          <div class="meta-item"><span>Subject:</span> <strong>${escapeHtml(item.question.metadata.subject)}</strong></div>
          <div class="meta-item"><span>Skill:</span> <strong>${escapeHtml(item.question.metadata.skill ?? "Unspecified")}</strong></div>
          <div class="meta-item"><span>Revision:</span> <strong>r${item.revision}</strong></div>
          <div class="meta-item"><span>Content Hash:</span> <code>${escapeHtml(item.contentHash.slice(0, 12))}...</code></div>
          ${
            item.sourceManifestHash
              ? `<div class="meta-item"><span>Manifest:</span> <code>${escapeHtml(item.sourceManifestHash.slice(0, 12))}...</code></div>`
              : ""
          }
        </div>

        <div class="student-view-box">
          <div class="student-view-label">Student Presentation (Production Renderer)</div>
          ${item.questionHtml}
        </div>

        <div class="audit-box">
          <div class="audit-title">Authoring & Verification Evidence</div>
          <div>${renderAnswerKeySummary(item.question)}</div>

          ${
            item.question.explanation
              ? `
          <div class="explanation-box">
            <strong>Authoring Explanation / Worked Solution:</strong>
            <p style="margin-top: 0.25rem;">${escapeHtml(item.question.explanation)}</p>
          </div>`
              : ""
          }

          ${
            item.verificationNotes.length > 0
              ? `
          <div style="margin-top: 0.5rem; font-size: 0.8125rem; color: #92400e;">
            <strong>Verification notes:</strong>
            <ul style="margin-left: 1.25rem;">
              ${item.verificationNotes.map((n) => `<li>${escapeHtml(n)}</li>`).join("")}
            </ul>
          </div>`
              : ""
          }

          <table class="checklist-table">
            <thead>
              <tr>
                <th>Criterion</th>
                <th>Standard</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>Correctness</strong></td>
                <td>Answer key is unequivocally right; worked solution mathematically/linguistically sound.</td>
                <td>${item.isMachineVerifiable ? "Verified by independent calculation" : "Requires human semantic verification"}</td>
              </tr>
              <tr>
                <td><strong>Originality</strong></td>
                <td>Strictly original. No reproduction of past NAPLAN/ICAS or commercial items.</td>
                <td>Requires human reviewer sign-off</td>
              </tr>
              <tr>
                <td><strong>Age-Appropriateness</strong></td>
                <td>Vocabulary, syntax, and cognitive load suited for Australian Year ${item.question.yearLevel} students.</td>
                <td>Requires human reviewer sign-off</td>
              </tr>
            </tbody>
          </table>
        </div>

        <fieldset class="decision" data-question="${escapeHtml(item.question.id)}" data-hash="${escapeHtml(item.contentHash)}" data-revision="${item.revision}" data-manifest="${escapeHtml(item.sourceManifestHash ?? "")}">
          <legend>Your decision</legend>
          <div class="decision-row">
            <label><input type="checkbox" data-check="correctness" /> The answer is correct</label>
            <label><input type="checkbox" data-check="originality" /> It is original</label>
            <label><input type="checkbox" data-check="ageAppropriateness" /> It suits Year ${item.question.yearLevel}</label>
          </div>
          <div class="decision-row">
            <label><input type="radio" name="d-${idx}" value="approve" /> Approve</label>
            <label><input type="radio" name="d-${idx}" value="revise" /> Revise</label>
            <label><input type="radio" name="d-${idx}" value="reject" /> Reject</label>
          </div>
          <label class="decision-notes">Notes <input type="text" data-notes /></label>
        </fieldset>
      </article>
      `,
        )
        .join("\n")}
    </main>
    <div class="save-bar">
      <span id="progress" role="status"></span>
      <button type="button" id="save">Download my decisions</button>
    </div>
  </div>
  <script>
    (function () {
      var fields = Array.prototype.slice.call(document.querySelectorAll(".decision"));
      var checks = ["correctness", "originality", "ageAppropriateness"];
      var storeKey = "mm-review:" + ${JSON.stringify(sheetId)};
      function read(field) {
        var picked = field.querySelector("input[type=radio]:checked");
        var row = { decision: picked ? picked.value : "", notes: field.querySelector("[data-notes]").value.replace(/[\\r\\n]+/g, " ") };
        checks.forEach(function (c) { row[c] = field.querySelector("[data-check=" + c + "]").checked; });
        return row;
      }
      function incomplete(row) { return row.decision === "approve" && !checks.every(function (c) { return row[c]; }); }
      function cell(v) { v = String(v); return /[",]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
      function update() {
        var rows = fields.map(read);
        var bad = rows.filter(incomplete).length;
        document.getElementById("progress").textContent =
          rows.filter(function (r) { return r.decision; }).length + " of " + rows.length + " decided" +
          (bad ? ". " + bad + " approved without all three boxes ticked" : "");
        document.getElementById("save").disabled = bad > 0;
        try { localStorage.setItem(storeKey, JSON.stringify(rows)); } catch (e) {}
      }
      try {
        (JSON.parse(localStorage.getItem(storeKey)) || []).forEach(function (row, i) {
          checks.forEach(function (c) { fields[i].querySelector("[data-check=" + c + "]").checked = row[c]; });
          fields[i].querySelector("[data-notes]").value = row.notes;
          if (row.decision) fields[i].querySelector("input[value=" + row.decision + "]").checked = true;
        });
      } catch (e) {}
      document.addEventListener("change", update);
      document.addEventListener("input", update);
      document.getElementById("save").addEventListener("click", function () {
        var lines = ["questionId,contentHash,revision,sourceManifestHash,correctness,originality,ageAppropriateness,decision,notes"];
        fields.forEach(function (field) {
          var row = read(field), d = field.dataset;
          lines.push([d.question, d.hash, d.revision, d.manifest].concat(checks.map(function (c) { return row[c] ? "yes" : ""; }), [row.decision, row.notes]).map(cell).join(","));
        });
        var link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([lines.join("\\r\\n") + "\\r\\n"], { type: "text/csv" }));
        link.download = ${JSON.stringify(`reviewed-${csvFileName}`)};
        link.click();
      });
      update();
    })();
  </script>
</body>
</html>`;

  const htmlFileName = `${sheetId}.html`;
  const finalHtmlPath = options.htmlPath ?? path.join(options.outDir, htmlFileName);
  try {
    await writeFile(finalHtmlPath, htmlContent, { encoding: "utf8", flag: "wx" });
  } catch (error) {
    await unlink(finalCsvPath);
    throw error;
  }

  console.log(`Generated review sheet for ${reviewItems.length} question(s):`);
  console.log(`  HTML: ${finalHtmlPath}`);
  console.log(`  CSV:  ${finalCsvPath}`);
  console.log(`  Machine-verifiable (dynamic): ${machineVerifiableCount}`);
  console.log(`  Editorial review required:    ${editorialReviewCount}`);
}

main().catch((err) => {
  console.error("Failed to generate review sheet:", err);
  process.exitCode = 1;
});
