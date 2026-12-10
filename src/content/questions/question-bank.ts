import type { Question } from "@/schemas/question.schema";

import { validateQuestionBank } from "@/features/exam-engine/validation";

import { curatedQuestions } from "./curated";
import { grade3IcasDigitalTechnologies } from "./grade-3/icas-digital-technologies";
import { grade3IcasEnglish } from "./grade-3/icas-english";
import { grade3IcasMathematics } from "./grade-3/icas-mathematics";
import { grade3IcasNumeracy } from "./grade-3/icas-numeracy";
import { grade3IcasScience } from "./grade-3/icas-science";
import { grade3IcasSpelling } from "./grade-3/icas-spelling";
import { grade3NaplanLanguage } from "./grade-3/naplan-language";
import { grade3NaplanNumeracy } from "./grade-3/naplan-numeracy";
import { grade3NaplanReading } from "./grade-3/naplan-reading";
import { grade5IcasDigitalTechnologies } from "./grade-5/icas-digital-technologies";
import { grade5IcasEnglish } from "./grade-5/icas-english";
import { grade5IcasMathematics } from "./grade-5/icas-mathematics";
import { grade5IcasSpelling } from "./grade-5/icas-spelling";
import { grade5NaplanLanguage } from "./grade-5/naplan-language";
import { grade5NaplanNumeracy } from "./grade-5/naplan-numeracy";
import { grade5NaplanReading } from "./grade-5/naplan-reading";

/**
 * The validated production question bank. Every question is original
 * MindMosaic content with status "published" and origin "original_seed".
 * Showcase fixtures and test fixtures live separately and are never included.
 */
export const questionBank: readonly Question[] = Object.freeze(
  validateQuestionBank([
    ...grade3NaplanNumeracy,
    ...grade3NaplanReading,
    ...grade3NaplanLanguage,
    ...grade3IcasMathematics,
    ...grade3IcasEnglish,
    ...grade3IcasNumeracy,
    ...grade3IcasScience,
    ...grade3IcasDigitalTechnologies,
    ...grade3IcasSpelling,
    ...grade5NaplanNumeracy,
    ...grade5NaplanReading,
    ...grade5NaplanLanguage,
    ...grade5IcasMathematics,
    ...grade5IcasEnglish,
    ...grade5IcasDigitalTechnologies,
    ...grade5IcasSpelling,
    ...curatedQuestions,
  ]),
);

export function getQuestionById(questionId: string): Question | undefined {
  return questionBank.find((question) => question.id === questionId);
}

export function getQuestionsFor(
  yearLevel: Question["yearLevel"],
  examStyle: Question["examStyle"],
): readonly Question[] {
  return questionBank.filter(
    (question) =>
      question.yearLevel === yearLevel && question.examStyle === examStyle,
  );
}
