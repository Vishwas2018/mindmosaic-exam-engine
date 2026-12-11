import "./lib/allow-server-only.mts";

import { randomBytes } from "node:crypto";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import postcss from "postcss";
import tailwindcss from "@tailwindcss/postcss";

import { publishedExamBank } from "@/content/questions/practice-bank";
import { getSourceManifestForQuestion, type ApprovalInputRow } from "@/features/content-governance/approval-verification";
import { CONTENT_HOLDS } from "@/features/content-governance/content-holds";
import { canonicalQuestionHash, canonicalWritingPromptHash } from "@/features/content-governance/publication-integrity";
import { ExamQuestion } from "@/features/exam-engine/components/ExamQuestion";
import {
  EXAM_PATTERNS,
  buildPatternReadiness,
  selectPatternQuestions,
  type ExamPattern,
} from "@/features/exam-engine/exam-patterns";
import { sourcePool } from "@/features/exam-engine/exam-patterns/select-pattern-questions";
import { toCandidateQuestion } from "@/features/exam-engine/types/candidate-question";
import type { Question } from "@/schemas/question.schema";
import { WITHDRAWN_QUESTION_IDS } from "@/server/exam-bank";
import { getPublicationEligibility } from "@/server/publication-evidence";
import { loadApprovedWritingPrompts } from "@/server/writing/tasks";
import { evaluateQuestionCorrectness } from "./check-question-correctness.mjs";
import { AMC_EXCLUDED_FROM_REVIEW, loadAmcReviewTargets } from "./lib/amc-review-sources.mjs";
import { validateReviewedRows, writeReviewedRows } from "./lib/record-approval-batch.mjs";
import { loadWritingDraftSubjects } from "./lib/writing-draft-tasks";

/**
 * One local page for every content decision that still needs a person (AGENTS.md rule 8).
 *
 *   npm run content:review-dashboard            # http://127.0.0.1:3410
 *   npm run content:review-dashboard -- --plan  # print what it would show, then exit
 *
 * It lists only the smallest set of unsigned questions that completes each full paper, paper by paper. Signing goes
 * through the same validator and writer as `content:record-approvals`. Nothing is pre-approved: a person marks each
 * question, or a whole paper once every question in it has been on screen, then types their own name.
 * Loopback only, with a per-run token, because the page shows answer keys and can write approval records.
 */

const SENT_BACK_DIR = path.resolve("content/question-factory/reports/human-approval");
const HOST = "127.0.0.1";
const args = process.argv.slice(2);
const portIndex = args.indexOf("--port");
const PORT = portIndex < 0 ? 3410 : Number(args[portIndex + 1]);
const TOKEN = randomBytes(24).toString("hex");

interface Item {
  readonly id: string;
  readonly contentHash: string;
  readonly revision: number;
  readonly sourceManifestHash: string | null;
  readonly calculated: boolean;
  readonly notes: readonly string[];
  readonly body: string;
}

interface Section {
  readonly id: string;
  readonly title: string;
  readonly outcome: string;
  readonly items: readonly Item[];
}

const escapeHtml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");

function answerText(question: Question): string {
  const key = question.answerKey;
  const option = (id: string) => question.options?.find((entry) => entry.id === id)?.text || id;
  switch (key.kind) {
    case "single_option": return option(key.optionId);
    case "multiple_options": return key.optionIds.map(option).join("; ");
    case "ordering": return key.optionIds.map(option).join(" → ");
    case "number": return `${key.value}${key.unit ? ` ${key.unit}` : ""}`;
    case "boolean": return key.value ? "True" : "False";
    case "text": return key.acceptableAnswers.join(" or ");
    case "fill_blank": return key.blanks.map((blank) => blank.acceptedAnswers.join(" or ")).join("; ");
    default: {
      // Remaining kinds are id maps. Show the child-facing label wherever the question has one.
      const labels = new Map<string, string>();
      JSON.stringify(question, (_name, value) => {
        if (value && typeof value === "object" && typeof value.id === "string") {
          const label = value.text ?? value.label;
          if (typeof label === "string" && label) labels.set(value.id, label);
        }
        return value;
      });
      return JSON.stringify(key, (name, value) =>
        name === "kind" ? undefined : typeof value === "string" ? labels.get(value) ?? value : value)
        .replace(/["{}[\]]/g, "").replace(/,/g, ", ");
    }
  }
}

function questionItem(question: Question, source: { revision: number; sourceManifestHash: string | null }): Item {
  const result = evaluateQuestionCorrectness(question);
  let view: string;
  let rendered = true;
  try {
    view = renderToStaticMarkup(React.createElement(ExamQuestion, { question: toCandidateQuestion(question) }));
  } catch (error) {
    rendered = false;
    view = `<p class="rv-bad">This question could not be drawn: ${escapeHtml(String(error))}</p>`;
  }
  return {
    id: question.id,
    contentHash: canonicalQuestionHash(question),
    revision: source.revision,
    sourceManifestHash: source.sourceManifestHash,
    calculated: result.computed && result.failures.length === 0,
    notes: [...result.failures, ...(rendered ? [] : ["could not be drawn"])],
    body: `<div class="rv-view">${view}</div>
      <p class="rv-answer"><strong>Answer:</strong> ${escapeHtml(answerText(question))}</p>
      <p class="rv-why"><strong>Explanation the child sees:</strong> ${escapeHtml(question.explanation)}</p>`,
  };
}

/** The fewest unsigned questions that let this paper be sat, or undefined if the bank cannot fill it even unsigned. */
function questionsToComplete(
  pattern: ExamPattern,
  signed: readonly Question[],
  available: readonly Question[],
): readonly Question[] | undefined {
  if (buildPatternReadiness(signed, pattern).state === "ready") return [];
  const usable = [...signed, ...available];
  if (buildPatternReadiness(usable, pattern).state !== "ready") return undefined;
  const signedIds = new Set(signed.map((question) => question.id));
  if (pattern.stimulusRule) {
    // Whole passages only, so take one real draw.
    const draw = selectPatternQuestions(usable, pattern, "review", { form: 0, formCount: 1 });
    return draw.ok ? draw.questions.filter((question) => !signedIds.has(question.id)) as readonly Question[] : undefined;
  }
  return pattern.sources.flatMap((source) => {
    const have = sourcePool(signed, source).length;
    // Questions whose answer is proved by calculation first: they are the quickest to sign.
    const pool = [...sourcePool(available, source)] as Question[];
    const proved = (question: Question) => {
      const result = evaluateQuestionCorrectness(question);
      return result.computed && result.failures.length === 0 ? 0 : 1;
    };
    return pool
      .map((question) => ({ question, rank: proved(question) }))
      .sort((a, b) => a.rank - b.rank || a.question.id.localeCompare(b.question.id))
      .slice(0, Math.max(0, source.count - have))
      .map((entry) => entry.question);
  });
}

async function buildSections(): Promise<readonly Section[]> {
  const report = getPublicationEligibility();
  if (report.problems.length) throw new Error(report.problems.join("\n"));
  const servable = publishedExamBank.filter((question) => !WITHDRAWN_QUESTION_IDS.has(question.id) && !Object.hasOwn(CONTENT_HOLDS, question.id));
  const signed: Question[] = servable.filter((question) => report.approvals.has(question.id) || report.automated.has(question.id));
  let available = servable.filter((question) => !report.approvals.has(question.id) && !report.automated.has(question.id));

  const sections: Section[] = [];
  for (const pattern of EXAM_PATTERNS) {
    if (pattern.status !== "available") continue;
    const needed = questionsToComplete(pattern, signed, available);
    if (!needed?.length) continue;
    const items: Item[] = [];
    for (const question of needed) items.push(questionItem(question, await getSourceManifestForQuestion(question)));
    sections.push({
      id: pattern.id,
      title: pattern.label.replace("-style", "").replace(" — full-length practice", " paper"),
      outcome: `Signing these ${items.length} opens the ${pattern.questionCount}-question paper.`,
      items,
    });
    // Later papers reuse what this one adds, so a question is only ever asked for once.
    const taken = new Set(needed.map((question) => question.id));
    signed.push(...needed);
    available = available.filter((question) => !taken.has(question.id));
  }

  const signedIds = new Set(report.approvals.keys());
  const amc = (await loadAmcReviewTargets()).filter((target) => !signedIds.has(target.question.id) && !Object.hasOwn(AMC_EXCLUDED_FROM_REVIEW, target.question.id));
  if (amc.length) {
    sections.push({
      id: "amc-drafts",
      title: "AMC Mathematics: last drafts",
      outcome: "Once signed, these go through the question factory before a child sees them.",
      items: amc.map((target) => questionItem(target.question, { revision: target.source.revision, sourceManifestHash: target.sourceManifestHash })),
    });
  }

  const writingSigned = loadApprovedWritingPrompts(path.join(process.cwd(), "content/publication-approvals/writing-prompts"));
  const prompts = (await loadWritingDraftSubjects()).filter((subject) => !writingSigned.approvals.has(subject.task.id));
  if (prompts.length) {
    sections.push({
      id: "writing-prompts",
      title: "Year 6 writing prompts",
      outcome: "Each signed prompt becomes available straight away.",
      items: prompts.map(({ task, revision }) => ({
        id: task.id,
        contentHash: canonicalWritingPromptHash(task),
        revision,
        sourceManifestHash: null,
        calculated: false,
        notes: [],
        body: `<div class="rv-view"><h4>${escapeHtml(task.title)}</h4><p style="white-space:pre-line">${escapeHtml(task.prompt)}</p></div>`,
      })),
    });
  }
  return sections;
}

function renderPage(sections: readonly Section[], css: string): string {
  const total = sections.reduce((sum, section) => sum + section.items.length, 0);
  const card = (item: Item, index: number) => `
    <article class="rv-card" data-id="${escapeHtml(item.id)}" data-hash="${item.contentHash}" data-revision="${item.revision}" data-manifest="${item.sourceManifestHash ?? ""}">
      <header><span>Question ${index + 1}</span>
        <span class="rv-tag ${item.notes.length ? "rv-warn" : item.calculated ? "rv-good" : ""}">${item.notes.length ? "Look closely" : item.calculated ? "Answer proved by calculation" : "Needs your judgement"}</span></header>
      ${item.notes.map((note) => `<p class="rv-note">${escapeHtml(note)}</p>`).join("")}
      ${item.body}
      <div class="rv-actions" role="group" aria-label="Decision for question ${index + 1}">
        <button type="button" data-set="approve" aria-pressed="false">OK</button>
        <button type="button" data-set="revise" aria-pressed="false">Send back</button>
        <label>What is wrong? <input type="text" data-notes maxlength="300" /></label>
      </div>
    </article>`;
  return `<!doctype html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>MindMosaic content sign-off</title><style>${css.replace(/<\/style/gi, "<\\/style")}</style><style>
body{background:var(--bg-page);color:var(--mm-ink);font-family:system-ui,sans-serif;line-height:1.55;margin:0;padding:24px 16px 80px}
.rv-wrap{max-width:860px;margin:0 auto}.rv-wrap h1{font-size:1.7rem;font-weight:700}.rv-wrap h2{font-size:1.2rem;font-weight:700}
details.rv-section{background:var(--mm-surface);border:1px solid var(--mm-line);border-radius:14px;margin-top:14px}
details.rv-section>summary{cursor:pointer;padding:16px 18px;display:flex;flex-wrap:wrap;gap:4px 14px;align-items:baseline;justify-content:space-between}
.rv-inner{padding:0 18px 18px}.rv-muted{color:var(--mm-muted);font-size:.92rem}
.rv-card{border-top:1px solid var(--mm-line);padding:20px 0}.rv-card>header{display:flex;justify-content:space-between;gap:12px;font-weight:700;margin-bottom:10px}
.rv-tag{font-size:.8rem;font-weight:600;padding:2px 10px;border-radius:99px;background:var(--mm-surface-quiet);color:var(--mm-muted)}
.rv-good{background:var(--mm-positive-soft);color:var(--mm-positive)}.rv-warn{background:var(--mm-warm);color:var(--warning)}
.rv-note,.rv-bad{background:var(--mm-warm);padding:8px 12px;border-radius:8px;font-size:.9rem}
.rv-view{border:1px solid var(--mm-line-quiet);border-radius:10px;padding:16px;background:var(--mm-surface);pointer-events:none;overflow-x:auto}
.rv-answer{margin-top:10px}.rv-why{color:var(--mm-muted);font-size:.94rem}
.rv-actions{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:12px}
.rv-wrap button{min-height:44px;padding:0 18px;border:1px solid var(--mm-line);border-radius:10px;background:var(--mm-surface);font-weight:600;cursor:pointer}
.rv-wrap button:focus-visible,.rv-wrap input:focus-visible,summary:focus-visible{outline:3px solid var(--mm-brand);outline-offset:2px}
.rv-wrap button:disabled{opacity:.5;cursor:not-allowed}
[data-set=approve][aria-pressed=true]{background:var(--mm-positive-soft);border-color:var(--mm-positive);color:var(--mm-positive)}
[data-set=revise][aria-pressed=true]{background:var(--mm-warm);border-color:var(--warning);color:var(--warning)}
.rv-wrap input[type=text]{min-height:44px;border:1px solid var(--mm-line);border-radius:10px;padding:0 12px;background:var(--mm-surface);color:inherit}
.rv-sign{border-top:2px solid var(--mm-line);padding-top:18px;display:grid;gap:12px}.rv-sign .rv-primary{background:var(--mm-brand);border-color:var(--mm-brand);color:#fff}
</style></head><body><main class="rv-wrap">
<h1>Content sign-off</h1>
<p>${total} questions in ${sections.length} groups. Sign any group, in any order; each one opens on its own. Your marks are kept in this browser until you sign.</p>
<p class="rv-muted">These questions have been read and checked by AI. That is not an approval: only your signature is.</p>
${sections.map((section) => `
<details class="rv-section" id="${section.id}"><summary><h2>${escapeHtml(section.title)}</h2><span class="rv-muted" data-progress>${section.items.length} to review</span></summary>
<div class="rv-inner"><p class="rv-muted">${escapeHtml(section.outcome)}</p>
${section.items.map(card).join("")}
<div class="rv-sign">
<button type="button" data-rest disabled>Mark everything else in this group OK</button>
<p class="rv-muted" data-rest-help></p>
<label><input type="checkbox" data-declare> I have looked at every question I marked OK. Each answer is correct, each is original as far as I know, and each suits the year level.</label>
<label>Your full name <input type="text" data-name autocomplete="name"></label>
<button type="button" class="rv-primary" data-sign disabled>Sign</button>
<p role="status" data-status></p>
</div></div></details>`).join("")}
</main><script>
(function(){
var TOKEN=${JSON.stringify(TOKEN)};
document.querySelectorAll(".rv-section").forEach(function(sec){
  var cards=[].slice.call(sec.querySelectorAll(".rv-card")),seen={},key="mm-signoff:"+sec.id,state={};
  try{state=JSON.parse(localStorage.getItem(key))||{};}catch(e){}
  var $=function(s){return sec.querySelector(s);},rest=$("[data-rest]"),sign=$("[data-sign]"),status=$("[data-status]"),done=false;
  function entry(c){return state[c.dataset.id+c.dataset.hash]||{};}
  function put(c,v){state[c.dataset.id+c.dataset.hash]=v;try{localStorage.setItem(key,JSON.stringify(state));}catch(e){}paint();}
  function paint(){
    var ok=0,back=0;
    cards.forEach(function(c){var d=entry(c).d;if(d==="approve")ok++;if(d==="revise")back++;
      c.querySelectorAll("[data-set]").forEach(function(b){b.setAttribute("aria-pressed",String(b.dataset.set===d));});});
    var unseen=cards.filter(function(c){return !seen[c.dataset.id]&&!entry(c).d;}).length;
    if(!done)$("[data-progress]").textContent=ok+" OK, "+back+" sent back, "+(cards.length-ok-back)+" left";
    rest.disabled=done||unseen>0||ok+back===cards.length;
    $("[data-rest-help]").textContent=unseen?unseen+" question"+(unseen===1?" has":"s have")+" not been on screen yet.":"";
    sign.textContent="Sign "+ok+" question"+(ok===1?"":"s");
    sign.disabled=done||!ok||!$("[data-declare]").checked||$("[data-name]").value.trim().split(/\\s+/).length<2;
  }
  // A question counts as looked at once its decision buttons have been on screen for a second.
  var timers=new Map(),io=new IntersectionObserver(function(es){es.forEach(function(e){var c=e.target.closest(".rv-card");
    if(e.isIntersecting)timers.set(c,setTimeout(function(){seen[c.dataset.id]=1;paint();},1000));else clearTimeout(timers.get(c));});},{threshold:1});
  cards.forEach(function(c){io.observe(c.querySelector(".rv-actions"));
    var n=c.querySelector("[data-notes]");n.value=entry(c).n||"";
    n.addEventListener("change",function(){put(c,{d:entry(c).d,n:n.value});});
    c.querySelectorAll("[data-set]").forEach(function(b){b.addEventListener("click",function(){put(c,{d:entry(c).d===b.dataset.set?"":b.dataset.set,n:n.value});});});});
  rest.addEventListener("click",function(){cards.forEach(function(c){if(!entry(c).d)put(c,{d:"approve",n:entry(c).n||""});});});
  sec.addEventListener("input",paint);
  sign.addEventListener("click",function(){
    sign.disabled=true;status.textContent="Saving…";
    fetch("/sign",{method:"POST",headers:{"content-type":"application/json","x-review-token":TOKEN},body:JSON.stringify({
      reviewer:$("[data-name]").value.trim(),declared:$("[data-declare]").checked,
      rows:cards.map(function(c){var e=entry(c);return{questionId:c.dataset.id,contentHash:c.dataset.hash,revision:Number(c.dataset.revision),sourceManifestHash:c.dataset.manifest||null,decision:e.d||"",notes:e.n||""};})})})
    .then(function(r){return r.json().then(function(j){return{ok:r.ok,j:j};});})
    .then(function(r){if(!r.ok)throw new Error(r.j.error);done=true;status.textContent=r.j.message;$("[data-progress]").textContent="Signed";paint();})
    .catch(function(e){status.textContent="Not saved. "+e.message;paint();});
  });
  paint();
});
})();
</script></body></html>`;
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => {
      body += chunk;
      if (body.length > 2_000_000) reject(new Error("Request too large."));
    });
    request.on("end", () => resolve(body));
    request.on("error", reject);
  });
}

async function sign(body: string): Promise<{ status: number; payload: Record<string, unknown> }> {
  const input = JSON.parse(body) as { reviewer?: unknown; declared?: unknown; rows?: unknown };
  if (typeof input.reviewer !== "string" || input.declared !== true || !Array.isArray(input.rows)) {
    return { status: 400, payload: { error: "Your name and the declaration are both needed." } };
  }
  // The declaration is the reviewer's three checks, and it covers only the questions they marked OK.
  const rows = (input.rows as ApprovalInputRow[]).map((row) => {
    const approved = row.decision === "approve" ? "yes" : "";
    return { ...row, correctness: approved, originality: approved, ageAppropriateness: approved };
  });
  const validation = await validateReviewedRows(rows, input.reviewer);
  if (!validation.ok) return { status: 422, payload: { error: validation.fatalErrors.slice(0, 5).join(" ") } };
  await writeReviewedRows(validation);
  const sentBack = rows.filter((row) => row.decision === "revise");
  if (sentBack.length) {
    // Kept beside the review sheets (git-ignored), so the reviewer's reasons outlive this terminal.
    await mkdir(SENT_BACK_DIR, { recursive: true });
    await appendFile(path.join(SENT_BACK_DIR, "sent-back.jsonl"), sentBack.map((row) => JSON.stringify({ questionId: row.questionId, contentHash: row.contentHash, notes: row.notes ?? "", at: new Date().toISOString() }) + "\n").join(""));
  }
  const count = validation.newApprovals.length + validation.newWritingApprovals.length;
  console.log(`Recorded ${count} approval(s) signed in the dashboard.`);
  return { status: 200, payload: { message: `Saved ${count} signature${count === 1 ? "" : "s"}. ${sentBack.length} sent back.` } };
}

const sections = await buildSections();
for (const section of sections) {
  console.log(`${section.id}: ${section.items.length} to sign (${section.items.filter((item) => item.calculated).length} proved by calculation, ${section.items.filter((item) => item.notes.length).length} flagged)`);
}
if (args.includes("--plan")) {
  console.log(`Total: ${sections.reduce((sum, section) => sum + section.items.length, 0)}`);
} else {
  const stylesheet = path.resolve("src/app/globals.css");
  const css = (await postcss([tailwindcss({ base: process.cwd() })]).process(await readFile(stylesheet, "utf8"), { from: stylesheet })).css;
  const page = renderPage(sections, css);
  const origins = new Set([`http://${HOST}:${PORT}`, `http://localhost:${PORT}`]);
  const send = (response: ServerResponse, status: number, payload: Record<string, unknown>) => {
    response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    response.end(JSON.stringify(payload));
  };
  createServer((request, response) => {
    void (async () => {
      // A page on another site must not be able to reach this server by rebinding its hostname to loopback.
      if (!origins.has(`http://${request.headers.host ?? ""}`)) return send(response, 403, { error: "Forbidden." });
      if (request.method === "GET" && request.url === "/") {
        response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY" });
        return response.end(page);
      }
      if (request.method === "POST" && request.url === "/sign") {
        if (request.headers["x-review-token"] !== TOKEN || !origins.has(request.headers.origin ?? "")) {
          return send(response, 403, { error: "Reload the page and try again." });
        }
        const result = await sign(await readBody(request));
        return send(response, result.status, result.payload);
      }
      send(response, 404, { error: "Not found." });
    })().catch((error: unknown) => send(response, 500, { error: error instanceof Error ? error.message : "Failed." }));
  }).listen(PORT, HOST, () => console.log(`Sign-off dashboard: http://${HOST}:${PORT}`));
}
