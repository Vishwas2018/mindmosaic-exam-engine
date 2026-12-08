# Vihaan: importing learning history from earlier tutoring

Vihaan completed Days 1–3 of his scholarship preparation through ChatGPT tutoring before MindMosaic's
daily learning sessions existed. The daily session continues from that history: Day 4 follows Day 3, and
any results recorded here shape revision, the concept lesson chosen and the starting difficulty.

The history lives in
[`src/features/scholarship-prep/content/vihaan-learning-history.json`](../../src/features/scholarship-prep/content/vihaan-learning-history.json).
It is validated on every read (`learningHistorySchema` in `src/features/scholarship-prep/lib/learning-history.ts`)
and by `src/tests/features/scholarship-prep/daily-session.test.ts`. A malformed file is ignored, never
guessed at.

## Rules: record only what was actually reported

- A day with no reported results stays `"status": "completed_results_pending"` with empty `scores`,
  `strengths`, `weaknesses` and `"writing": []`. It counts as a completed day and changes nothing else.
- Change a day to `"status": "recorded"` only when its results come from the tutoring itself (the ChatGPT
  transcript or its own end-of-session summary). Never estimate, average or fill in a score.
- A score reported for several subjects together is stored with `"subject": "mixed"` and is **never split**
  across subjects. It still counts towards his overall accuracy.
- Writing keeps **the tutor's own rubric**: its name, each criterion with its own score and maximum, and the
  total. The portal never converts these to its own six-criterion rubric (that one is used only for his
  self-check after writing). The schema refuses a total that does not equal the sum of the criteria and any
  criterion above its maximum.
- The schema also refuses a pending day that carries results, a score above its total, and duplicate days
  (a day may have a `"main"` and an `"evening"` sitting, set with `"part"`).

## Current state (9 December 2026)

| Day | Status | What is recorded |
|---|---|---|
| 1 (6 Dec) | recorded | Maths 2/2, Numerical Reasoning 2/2, Verbal Reasoning 1/2, Reading 2/2. Weak: logical deduction and reversing logical relationships. Persuasive writing 12/25 (five-criterion rubric, each out of 5). |
| 2 (7 Dec) | **results pending** | Nothing: the results were not available and nothing is invented. |
| 3 main (8 Dec) | recorded | 14/14 valid questions (one invalid question excluded), mixed subjects, not split. Persuasive writing 14/25. |
| 3 evening (8 Dec) | recorded | 7/12, mixed subjects. Weak: ratios, averages, multi-step problems, logical deduction, conditional reasoning. Writing exercises 9/20 (four-criterion rubric). |

Day 4 is the first MindMosaic session. Its focus follows these weaknesses rather than the fixed rotation.

## Format of a recorded day

```json
{
  "day": 1,
  "part": "main",
  "date": "2026-12-06",
  "source": "chatgpt",
  "status": "recorded",
  "scores": [
    { "subject": "verbal_reasoning", "correct": 1, "total": 2 },
    { "subject": "mixed", "correct": 14, "total": 14, "note": "One invalid question excluded." }
  ],
  "strengths": [{ "subject": "reading", "topic": "main idea" }],
  "weaknesses": [{ "subject": "verbal_reasoning", "topic": "logical deduction", "skill": "scholarship.vr-sentence-logic" }],
  "writing": [
    {
      "genre": "persuasive",
      "rubric": {
        "name": "Persuasive writing: five criteria, each out of 5",
        "criteria": [
          { "id": "ideas", "label": "Ideas", "score": 3, "max": 5 },
          { "id": "organisation", "label": "Organisation", "score": 2, "max": 5 }
        ]
      },
      "total": 5,
      "max": 10,
      "weaknesses": ["Informal language", "Paragraph structure"],
      "feedback": "Optional tutor comment."
    }
  ],
  "notes": "Optional free text."
}
```

- `subject`: `numeracy`, `numerical_reasoning`, `verbal_reasoning`, `reading`, `writing`, or `mixed` (scores only).
- `topic`: the tutor's words. The planner matches them to bank questions by skill when `skill` is given, else by
  topic keywords (ratios, averages, multi-step and so on).
- `skill` (optional, makes personalisation precise): one of the bank's skill ids:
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
- `date`: `null` if not known.

## Getting the data from ChatGPT

Open the ChatGPT conversation(s) for Days 1–3 and paste this prompt into each:

> For each day of tutoring in this conversation, list ONLY results that actually happened in this
> conversation. Do not estimate or invent anything; write "not recorded" where something was not
> measured. For each day give: the day number and date; the subjects covered (Mathematics, Numerical
> Reasoning, Verbal Reasoning, Reading Comprehension, Written Expression); for each practice set or quiz,
> the subject, the topic, the number correct and the number of questions; the specific topics he found
> difficult (with the kind of mistake); the topics he did well on; and for any writing task, its type
> (narrative, persuasive, descriptive or expository), the exact marking rubric you used (its name, every
> criterion with its score and maximum, and the total), the writing weaknesses, and the main feedback given.

Then map the answer onto the format above (one entry per day), change that day's status to `recorded`,
and run `npx vitest run src/tests/features/scholarship-prep/daily-session.test.ts` to validate it. The
change ships like any other content change: a PR into `dev`.
