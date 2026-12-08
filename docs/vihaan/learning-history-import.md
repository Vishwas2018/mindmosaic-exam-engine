# Vihaan: importing learning history from earlier tutoring

Vihaan completed Days 1–3 of his scholarship preparation through ChatGPT tutoring before MindMosaic's
daily learning sessions existed. The daily session continues from that history: Day 4 follows Day 3, and
any results recorded here shape revision, the concept lesson chosen and the starting difficulty.

The history lives in
[`src/features/scholarship-prep/content/vihaan-learning-history.json`](../../src/features/scholarship-prep/content/vihaan-learning-history.json).
It is validated on every read (`learningHistorySchema` in `src/features/scholarship-prep/lib/learning-history.ts`)
and by `src/tests/features/scholarship-prep/daily-session.test.ts`. A malformed file is ignored, never
guessed at.

## Rule: record only what was actually reported

- A day with no reported results stays `"status": "completed_results_pending"` with empty `scores`,
  `strengths`, `weaknesses` and `"writing": null`. It counts as a completed day and changes nothing else.
- Change a day to `"status": "recorded"` only when its results come from the tutoring itself (the ChatGPT
  transcript or its own end-of-session summary). Never estimate, average or fill in a score.
- The schema refuses a pending day that carries results, a score above its total, and duplicate days.

## Current state (9 December 2026)

Days 1, 2 and 3 are recorded as completed with results pending. Day 4 is therefore the first MindMosaic
session, on Reading Comprehension plus narrative writing, starting guided practice at the middle level
and adjusting as he answers.

## Format of a recorded day

```json
{
  "day": 2,
  "date": "2026-12-07",
  "source": "chatgpt",
  "status": "recorded",
  "subjectsCovered": ["numerical_reasoning", "writing"],
  "scores": [
    { "subject": "numerical_reasoning", "skill": "scholarship.nr-number-series", "correct": 7, "total": 10 }
  ],
  "strengths": [{ "subject": "numerical_reasoning", "skill": "scholarship.nr-number-series" }],
  "weaknesses": [
    { "subject": "numerical_reasoning", "skill": "scholarship.nr-number-matrices", "note": "Missed row-and-column rules" }
  ],
  "writing": {
    "genre": "persuasive",
    "rubricScores": { "punctuation": 3, "creativity": 4, "construction": 3, "grammar": 3, "spelling": 4, "relevance": 4 },
    "feedback": "Strong opening; second reason repeated the first."
  },
  "notes": "Optional free text."
}
```

- `subject`: one of `numeracy` (Mathematics), `numerical_reasoning`, `verbal_reasoning`, `reading`, `writing`.
- `skill` (optional, but makes personalisation precise): one of the bank's skill ids:
  - Mathematics: `scholarship.maths-algebra`, `scholarship.maths-directed-numbers`,
    `scholarship.maths-fractions-decimals`, `scholarship.maths-geometry`, `scholarship.maths-percentages`,
    `scholarship.maths-probability`, `scholarship.maths-ratios-rates`
  - Numerical Reasoning: `scholarship.nr-arithmetical-reasoning`, `scholarship.nr-logic-deduction-numbers`,
    `scholarship.nr-number-matrices`, `scholarship.nr-number-series`
  - Verbal Reasoning: `scholarship.vr-analogies`, `scholarship.vr-classification`, `scholarship.vr-coded-words`,
    `scholarship.vr-letter-series`, `scholarship.vr-sentence-logic`, `scholarship.vr-synonyms-antonyms`,
    `scholarship.vr-word-relationships`
  - Reading: `scholarship.rc-argument-evaluation`, `scholarship.rc-authorial-craft`, `scholarship.rc-cause-effect`,
    `scholarship.rc-character-inference`, `scholarship.rc-factual-inference`, `scholarship.rc-factual-retrieval`,
    `scholarship.rc-figurative-language`, `scholarship.rc-main-idea`, `scholarship.rc-text-structure`,
    `scholarship.rc-tone-analysis`, `scholarship.rc-vocabulary-context`
- `rubricScores`: only if the writing was actually marked 1–5 on these six criteria.
- `date`: `null` if not known.

## Getting the data from ChatGPT

Open the ChatGPT conversation(s) for Days 1–3 and paste this prompt into each:

> For each day of tutoring in this conversation, list ONLY results that actually happened in this
> conversation. Do not estimate or invent anything; write "not recorded" where something was not
> measured. For each day give: the day number and date; the subjects covered (Mathematics, Numerical
> Reasoning, Verbal Reasoning, Reading Comprehension, Written Expression); for each practice set or quiz,
> the subject, the topic, the number correct and the number of questions; the specific topics he found
> difficult (with the kind of mistake); the topics he did well on; and for any writing task, its type
> (narrative, persuasive, descriptive or expository), any marks given for punctuation, creativity,
> structure, grammar, spelling and relevance (each out of 5), and the main feedback given.

Then map the answer onto the format above (one entry per day), change that day's status to `recorded`,
and run `npx vitest run src/tests/features/scholarship-prep/daily-session.test.ts` to validate it. The
change ships like any other content change: a PR into `dev`.
