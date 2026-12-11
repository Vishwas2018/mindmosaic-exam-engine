import { z } from "zod";

import { questionSchema } from "@/schemas/question.schema";

import naplanY3ReadingB01 from "./naplan-y3-reading-b01.json";
import naplanY3LanguageB01 from "./naplan-y3-language-b01.json";
import naplanY5ReadingB01 from "./naplan-y5-reading-b01.json";
import naplanY5LanguageB01 from "./naplan-y5-language-b01.json";
import icasY5ReadingB01 from "./icas-y5-reading-b01.json";
import icasY5LanguageB01 from "./icas-y5-language-b01.json";
import icasY5ScienceB06 from "./icas-y5-science-b06.json";
import amcFinalSeven from "./amc-final-seven.json";

/**
 * Curated question batches promoted from content/manual-questions/_promoted. Content matches the
 * audited batch exactly; only `status` moved to "published". Being listed here does not make a
 * question visible to children: each one still needs a recorded approval (human, or owner-authorised: ADR-018).
 */
export const curatedQuestions = z
  .array(questionSchema)
  .parse([
    ...naplanY3ReadingB01.questions,
    ...naplanY3LanguageB01.questions,
    ...naplanY5ReadingB01.questions,
    ...naplanY5LanguageB01.questions,
    ...icasY5ReadingB01.questions,
    ...icasY5LanguageB01.questions,
    ...icasY5ScienceB06.questions,
    ...amcFinalSeven.questions,
  ]);
