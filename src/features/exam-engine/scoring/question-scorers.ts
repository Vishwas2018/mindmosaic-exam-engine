import { isUnansweredResponse } from "@/features/exam-engine/types";
import type { CandidateAnswer } from "@/features/exam-engine/types";
import type { AnswerKey, Question } from "@/schemas/question.schema";

/**
 * Everything scoring reads off a question, and nothing else.
 *
 * `Question` satisfies this structurally, so every existing caller is
 * unaffected — this widens what the scorers accept rather than changing it. It
 * exists because the signed-in path no longer has a `Question` to hand:
 * `src/server/scoring/answer-access.ts` reassembles these four facts from the
 * pinned runtime rows (`item_versions.question_type`,
 * `item_versions.marks_available`, `item_answer_versions.answer_key`) and must
 * be able to call the same scorer the guest path calls, since ADR-006
 * Amendment A's whole argument is that there is exactly one of them.
 *
 * Stating the dependency as a type is also a security claim worth being able to
 * check: scoring needs the answer key and three scalars. It does not need the
 * learner, the session, the prompt, or anything else that might otherwise drift
 * into a function that runs while holding the answer table's credential.
 */
export interface ScorableQuestion {
  readonly id: Question["id"];
  readonly type: Question["type"];
  readonly answerKey: AnswerKey;
  readonly metadata: { readonly marks: number };
}

export type ScoreStatus =
  | "correct"
  | "incorrect"
  | "manual_review"
  | "unanswered";

/**
 * The result of scoring a single response with a pure function.
 *
 * `correct` and `earnedMarks` are `null` for responses that require manual
 * review (for example essays), where no automatic mark can be awarded.
 *
 * `requiresManualMarking` and `manualReviewRequired` are deliberately
 * distinct: the former is a question-level fact (this question type is
 * never auto-marked) that holds whether or not it was attempted, while the
 * latter is only true once a non-blank response exists for a manually
 * marked question — i.e. there is actually something for a person to
 * review. A blank essay therefore has `requiresManualMarking: true` but
 * `manualReviewRequired: false` and `status: "unanswered"`.
 */
export interface ScoredResponse {
  status: ScoreStatus;
  correct: boolean | null;
  earnedMarks: number | null;
  availableMarks: number;
  requiresManualMarking: boolean;
  manualReviewRequired: boolean;
}

/* Shared helpers */

/**
 * Delegates to the single shared definition of "unanswered" (see
 * types/response-utils.ts) so every consumer — scoring, the answered
 * count, the question navigation map — agrees that a field a learner
 * cleared back to blank is unanswered, not "answered with nothing".
 */
export function isUnanswered(answer: CandidateAnswer | undefined): boolean {
  return isUnansweredResponse(answer);
}

function isStringArray(
  answer: CandidateAnswer | undefined,
): answer is readonly string[] {
  return Array.isArray(answer) && answer.every((v) => typeof v === "string");
}

function isStringRecord(
  answer: CandidateAnswer | undefined,
): answer is Readonly<Record<string, string>> {
  return (
    typeof answer === "object" &&
    answer !== null &&
    !Array.isArray(answer) &&
    Object.values(answer).every((value) => typeof value === "string")
  );
}

function arraysMatchAsSets(
  received: readonly string[],
  expected: readonly string[],
): boolean {
  const receivedSet = new Set(received);
  const expectedSet = new Set(expected);
  return (
    receivedSet.size === received.length &&
    expectedSet.size === expected.length &&
    receivedSet.size === expectedSet.size &&
    [...expectedSet].every((value) => receivedSet.has(value))
  );
}

function arraysMatchInOrder(
  received: readonly string[],
  expected: readonly string[],
): boolean {
  return (
    received.length === expected.length &&
    expected.every((value, index) => received[index] === value)
  );
}

function recordsMatch(
  received: Readonly<Record<string, string>>,
  expected: Readonly<Record<string, string>>,
): boolean {
  const expectedEntries = Object.entries(expected);
  return (
    Object.keys(received).length === expectedEntries.length &&
    expectedEntries.every(([key, value]) => received[key] === value)
  );
}

/**
 * Tablets and phones type curly quotes by default ("smart punctuation"), so a
 * child who correctly types "don’t" must match an answer authored as "don't".
 * Applied to both sides of every comparison.
 */
function straightenQuotes(value: string): string {
  return value.replace(/[\u2018\u2019\u02BC]/g, "'").replace(/[\u201C\u201D]/g, '"');
}

function normaliseText(
  value: string,
  options: { caseSensitive: boolean; trimWhitespace: boolean },
): string {
  const punctuated = straightenQuotes(value);
  const whitespaceNormalised = options.trimWhitespace
    ? punctuated.trim().replace(/\s+/g, " ")
    : punctuated;
  return options.caseSensitive
    ? whitespaceNormalised
    : whitespaceNormalised.toLocaleLowerCase("en-AU");
}

function marks(question: ScorableQuestion): number {
  return question.metadata.marks;
}

function objective(question: ScorableQuestion, correct: boolean): ScoredResponse {
  const availableMarks = marks(question);
  return {
    status: correct ? "correct" : "incorrect",
    correct,
    earnedMarks: correct ? availableMarks : 0,
    availableMarks,
    requiresManualMarking: false,
    manualReviewRequired: false,
  };
}

/**
 * An unanswered response never requires review, but a question whose
 * answer key is `manual` (essay-style) still needs a person to mark it if
 * it is ever attempted — that fact belongs to the question, not the empty
 * response, so it is preserved here via `requiresManualMarking`.
 */
function unanswered(question: ScorableQuestion): ScoredResponse {
  return {
    status: "unanswered",
    correct: false,
    earnedMarks: 0,
    availableMarks: marks(question),
    requiresManualMarking: question.answerKey.kind === "manual",
    manualReviewRequired: false,
  };
}

function expectKey<K extends AnswerKey["kind"]>(
  question: ScorableQuestion,
  kind: K,
): Extract<AnswerKey, { kind: K }> {
  if (question.answerKey.kind !== kind) {
    throw new Error(
      `Question '${question.id}' expected a '${kind}' answer key but received '${question.answerKey.kind}'.`,
    );
  }
  return question.answerKey as Extract<AnswerKey, { kind: K }>;
}

/* Objective scorers (one pure function per question type) */

export function scoreMultipleChoice(
  question: ScorableQuestion,
  answer: CandidateAnswer | undefined,
): ScoredResponse {
  if (isUnanswered(answer)) return unanswered(question);
  const key = expectKey(question, "single_option");
  return objective(question, typeof answer === "string" && answer === key.optionId);
}

export function scoreMultipleSelect(
  question: ScorableQuestion,
  answer: CandidateAnswer | undefined,
): ScoredResponse {
  if (isUnanswered(answer)) return unanswered(question);
  const key = expectKey(question, "multiple_options");
  return objective(
    question,
    isStringArray(answer) && arraysMatchAsSets(answer, key.optionIds),
  );
}

export function scoreNumberEntry(
  question: ScorableQuestion,
  answer: CandidateAnswer | undefined,
): ScoredResponse {
  if (isUnanswered(answer)) return unanswered(question);
  const key = expectKey(question, "number");
  const numeric =
    typeof answer === "number"
      ? answer
      : typeof answer === "string"
        ? Number(answer)
        : Number.NaN;
  return objective(
    question,
    Number.isFinite(numeric) && Math.abs(numeric - key.value) <= key.tolerance,
  );
}

export function scoreFillBlank(
  question: ScorableQuestion,
  answer: CandidateAnswer | undefined,
): ScoredResponse {
  if (isUnanswered(answer)) return unanswered(question);
  const key = expectKey(question, "fill_blank");
  if (!isStringRecord(answer)) return objective(question, false);

  const options = {
    caseSensitive: key.caseSensitive,
    trimWhitespace: key.trimWhitespace,
  };
  const correct = key.blanks.every((blank) => {
    const submitted = answer[blank.id];
    if (typeof submitted !== "string" || submitted.trim().length === 0) {
      return false;
    }
    const normalisedSubmission = normaliseText(submitted, options);
    return blank.acceptedAnswers
      .map((accepted) => normaliseText(accepted, options))
      .includes(normalisedSubmission);
  });
  return objective(question, correct);
}

export function scoreDropdown(
  question: ScorableQuestion,
  answer: CandidateAnswer | undefined,
): ScoredResponse {
  if (isUnanswered(answer)) return unanswered(question);
  const key = expectKey(question, "dropdown");
  if (!isStringRecord(answer)) return objective(question, false);
  const correct =
    Object.keys(answer).length === key.fields.length &&
    key.fields.every((field) => answer[field.id] === field.correctOptionId);
  return objective(question, correct);
}

export function scoreTrueFalse(
  question: ScorableQuestion,
  answer: CandidateAnswer | undefined,
): ScoredResponse {
  if (isUnanswered(answer)) return unanswered(question);
  const key = expectKey(question, "boolean");
  return objective(question, typeof answer === "boolean" && answer === key.value);
}

export function scoreMatching(
  question: ScorableQuestion,
  answer: CandidateAnswer | undefined,
): ScoredResponse {
  if (isUnanswered(answer)) return unanswered(question);
  const key = expectKey(question, "matching");
  const expected = Object.fromEntries(
    key.pairs.map((pair) => [pair.sourceId, pair.targetId]),
  );
  return objective(
    question,
    isStringRecord(answer) && recordsMatch(answer, expected),
  );
}

export function scoreOrdering(
  question: ScorableQuestion,
  answer: CandidateAnswer | undefined,
): ScoredResponse {
  if (isUnanswered(answer)) return unanswered(question);
  const key = expectKey(question, "ordering");
  return objective(
    question,
    isStringArray(answer) && arraysMatchInOrder(answer, key.optionIds),
  );
}

export function scoreShortAnswer(
  question: ScorableQuestion,
  answer: CandidateAnswer | undefined,
): ScoredResponse {
  if (question.answerKey.kind === "manual") return scoreEssay(question, answer);
  if (isUnanswered(answer)) return unanswered(question);
  const key = expectKey(question, "text");
  if (typeof answer !== "string") return objective(question, false);
  const options = {
    caseSensitive: key.caseSensitive,
    trimWhitespace: key.trimWhitespace,
  };
  const normalisedSubmission = normaliseText(answer, options);
  return objective(
    question,
    key.acceptableAnswers
      .map((accepted) => normaliseText(accepted, options))
      .includes(normalisedSubmission),
  );
}

export function scoreLabelDiagram(
  question: ScorableQuestion,
  answer: CandidateAnswer | undefined,
): ScoredResponse {
  if (isUnanswered(answer)) return unanswered(question);
  const key = expectKey(question, "matching");
  const expected = Object.fromEntries(
    key.pairs.map((pair) => [pair.sourceId, pair.targetId]),
  );
  return objective(
    question,
    isStringRecord(answer) && recordsMatch(answer, expected),
  );
}

export function scoreHotspot(
  question: ScorableQuestion,
  answer: CandidateAnswer | undefined,
): ScoredResponse {
  if (isUnanswered(answer)) return unanswered(question);
  const key = expectKey(question, "hotspot");
  return objective(
    question,
    isStringArray(answer) && arraysMatchAsSets(answer, key.regionIds),
  );
}

export function scoreDragDrop(
  question: ScorableQuestion,
  answer: CandidateAnswer | undefined,
): ScoredResponse {
  if (isUnanswered(answer)) return unanswered(question);
  const key = expectKey(question, "drag_drop");
  return objective(
    question,
    isStringRecord(answer) && recordsMatch(answer, key.placements),
  );
}

/**
 * Reading comprehension delegates to the scorer matching its configured
 * answer key rather than re-implementing option or text logic.
 */
export function scoreReadingComprehension(
  question: ScorableQuestion,
  answer: CandidateAnswer | undefined,
): ScoredResponse {
  switch (question.answerKey.kind) {
    case "single_option":
      return scoreMultipleChoice(question, answer);
    case "multiple_options":
      return scoreMultipleSelect(question, answer);
    case "boolean":
      return scoreTrueFalse(question, answer);
    case "text":
      return scoreShortAnswer(question, answer);
    default:
      return scoreEssay(question, answer);
  }
}

/**
 * Essays are never auto-marked. A blank essay is unanswered — there is
 * nothing for a person to review — while any non-blank response returns a
 * manual-review outcome so an assessor can award marks later.
 */
export function scoreEssay(
  question: ScorableQuestion,
  answer: CandidateAnswer | undefined,
): ScoredResponse {
  if (isUnanswered(answer)) return unanswered(question);
  return {
    status: "manual_review",
    correct: null,
    earnedMarks: null,
    availableMarks: marks(question),
    requiresManualMarking: true,
    manualReviewRequired: true,
  };
}

export function scoreHotText(
  question: ScorableQuestion,
  answer: CandidateAnswer | undefined,
): ScoredResponse {
  if (isUnanswered(answer)) return unanswered(question);
  const key = expectKey(question, "hot_text");
  return objective(
    question,
    isStringArray(answer) && arraysMatchAsSets(answer, key.regionIds),
  );
}

export function scoreMatrixChoice(
  question: ScorableQuestion,
  answer: CandidateAnswer | undefined,
): ScoredResponse {
  if (isUnanswered(answer)) return unanswered(question);
  const key = expectKey(question, "matrix");
  return objective(
    question,
    isStringArray(answer) && arraysMatchAsSets(answer, key.cellIds),
  );
}

export function scoreStructuredResponse(
  question: ScorableQuestion,
  answer: CandidateAnswer | undefined,
): ScoredResponse {
  if (isUnanswered(answer)) return unanswered(question);
  const key = expectKey(question, "structured");
  if (key.markingMode === "manual") {
    return {
      status: "manual_review",
      correct: null,
      earnedMarks: null,
      availableMarks: marks(question),
      requiresManualMarking: true,
      manualReviewRequired: true,
    };
  }

  if (typeof answer !== "object" || answer === null || Array.isArray(answer)) {
    return objective(question, false);
  }

  const submission = answer as Record<string, unknown>;
  let totalEarned = 0;
  let hasManual = false;
  let allAutomaticCorrect = true;

  for (const part of key.parts) {
    if (part.marking === "manual") {
      hasManual = true;
      continue;
    }
    const partAnswer = submission[part.id];
    if (part.responseKind === "number") {
      const isCorrect =
        typeof partAnswer === "number" &&
        Math.abs(partAnswer - part.value) <= (part.tolerance ?? 0);
      if (isCorrect) {
        totalEarned += part.marks;
      } else {
        allAutomaticCorrect = false;
      }
    } else if (part.responseKind === "short_text") {
      const isCorrect =
        typeof partAnswer === "string" &&
        part.acceptableAnswers.some((acceptable) =>
          part.caseSensitive
            ? straightenQuotes(partAnswer.trim()) === straightenQuotes(acceptable.trim())
            : straightenQuotes(partAnswer.trim()).toLowerCase() === straightenQuotes(acceptable.trim()).toLowerCase(),
        );
      if (isCorrect) {
        totalEarned += part.marks;
      } else {
        allAutomaticCorrect = false;
      }
    }
  }

  if (hasManual) {
    return {
      status: "manual_review",
      correct: null,
      earnedMarks: totalEarned,
      availableMarks: marks(question),
      requiresManualMarking: true,
      manualReviewRequired: true,
    };
  }

  return {
    status: allAutomaticCorrect ? "correct" : "incorrect",
    correct: allAutomaticCorrect,
    earnedMarks: totalEarned,
    availableMarks: marks(question),
    requiresManualMarking: false,
    manualReviewRequired: false,
  };
}

/* Dispatcher */

const scorersByType: Record<
  Question["type"],
  (question: ScorableQuestion, answer: CandidateAnswer | undefined) => ScoredResponse
> = {
  multiple_choice: scoreMultipleChoice,
  multiple_select: scoreMultipleSelect,
  number_entry: scoreNumberEntry,
  fill_blank: scoreFillBlank,
  dropdown: scoreDropdown,
  true_false: scoreTrueFalse,
  matching: scoreMatching,
  ordering: scoreOrdering,
  short_answer: scoreShortAnswer,
  reading_comprehension: scoreReadingComprehension,
  essay: scoreEssay,
  label_diagram: scoreLabelDiagram,
  hotspot: scoreHotspot,
  drag_drop: scoreDragDrop,
  hot_text: scoreHotText,
  matrix_choice: scoreMatrixChoice,
  structured_response: scoreStructuredResponse,
};

export function scoreResponse(
  question: ScorableQuestion,
  answer: CandidateAnswer | undefined,
): ScoredResponse {
  return scorersByType[question.type](question, answer);
}
