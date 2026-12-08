# Proposal (not implemented): future tutoring capabilities for Vihaan's scholarship preparation

Status: **proposal for approval.** Nothing here is built. **No external AI processing is introduced,
enabled or contacted by the current work, and none will be added without the owner's written approval.**
Every item below that needs an AI model is marked, and each carries its own approval gate.

## 0. Principles that apply to all five items

- **Child privacy.** Vihaan is a child. Send nothing that identifies him (name, email, school, user id) to any
  outside service. Send only the text being assessed, with a random per-request id. No retention or training
  by the provider (a written no-training, no-retention term is a condition of approval). Writing samples
  stay in the existing database under the existing row-level security; a parent can export or erase them
  (the portal already has erasure for writing attempts).
- **AI safety.** Output is constrained to a schema (scores, quoted evidence, short advice) and passed through
  a validator before display. The student sees no free-form chat in item 2 until the safeguards in section 2
  exist. Prompts are fixed server-side; the child's text is treated as data, never as instructions.
- **Assessment accuracy.** An AI mark is shown as a *draft estimate* beside the tutor's rubric until it has
  been checked against marked samples. We publish the measured agreement before it is trusted (section 1).
- **Cost.** Estimates below use current published list prices at the order of magnitude only; the real cost
  is fixed by a per-day spend cap that fails closed to the existing non-AI behaviour.

## 1. Automated rubric-based writing assessment (needs an AI model)

**Today:** the portal gives honest editing checks (length, paragraphs, openers, punctuation) and a self-rating.
Marks come from the tutor.

**Proposal:** score each piece against the tutor's *own* rubrics (the five-criterion persuasive rubric and the
four-criterion exercise rubric already stored with his history), returning, per criterion: a score, a quoted
sentence as evidence, and one concrete fix. Compare to the tutor's marks as they arrive.

- **Accuracy gate:** before showing any AI mark as more than an estimate, run it on the pieces the tutor has
  already marked (Days 1 and 3 give three; the owner supplies more) and report, per criterion, how often it
  lands within one mark. Proposed threshold: within ±1 on at least 80% of criteria across at least 20 pieces.
  Below that, show only the evidence and fixes, not a number.
- **Privacy:** send the essay text and the rubric only.
- **Cost:** about 600 input and 400 output tokens per piece. At a few cents per thousand pieces for a small
  model, daily use by one child is cents per month. Cap: 5 assessments per day.
- **Approval needed:** provider choice, no-training/no-retention terms, and the accuracy threshold.

## 2. Interactive AI tutoring and follow-up questions (needs an AI model)

**Proposal:** after a wrong answer, let him ask "why?" and get a short explanation grounded in the question's
own verified explanation and worked solution (retrieval, not invention). Phase 1 is closed: three fixed
follow-ups ("explain step 2", "show a similar example", "why is my answer wrong?"), answered from the verified
text. Phase 2 (free typing) only after the safety work below.

- **Safety work before free typing:** an input filter (length, no links, no personal details), an output
  schema, a refusal path for off-topic or unsafe text, a hard turn limit (6 per question), no memory between
  days, and a parent-visible log of every exchange.
- **Accuracy risk:** a model can state a wrong step confidently. Mitigation: it may only restate or rephrase
  the verified solution; any numeric claim is re-checked by the existing `check:answers` logic.
- **Cost:** about $0.002 to $0.01 per exchange; 30 exchanges a day is under $0.30. Cap by day.
- **Approval needed:** provider, the safety design, and whether parents want the log.

## 3. Dynamic concept explanations (needs an AI model, or can start without one)

**Without AI (recommended first):** grow the hand-reviewed lesson library, which is how the portal now covers
ratios, averages, multi-step, conditionals and the five writing skills. This is cheap, exact and reviewable.

**With AI:** generate a *second* explanation of a concept in different words or with a different worked
example when the first did not land. Every generated worked example must pass a deterministic check (the
arithmetic is recomputed by code, not trusted) and be marked "AI-generated, not reviewed" until a human
approves it into the bank (the existing human-approval gate for questions applies).
- **Cost:** about $0.005 per explanation; negligible. **Approval needed:** provider and the review workflow.

## 4. Parent-facing learning history management (no AI needed)

**Today:** history is a JSON file changed through a pull request.
**Proposal:** a parent page to add or correct a day: scores per subject or mixed, the tutor's rubric
(criteria with scores and maxima), weaknesses and notes, with the same validation as the importer (totals must
add up, no score above its maximum, a pending day cannot hold results). Stored in the database under row-level
security (parent can write only for the linked child), with an audit trail of who changed what.
- **Privacy:** parent-only visibility; erasable with the child's data.
- **Cost:** none beyond development (about 3 to 4 days). **Approval needed:** a migration.
- Recommended **first** among the five: it removes the pull request step for Day 2's missing results.

## 5. Unseen scholarship mock examinations (mostly no AI)

**Constraint:** the bank has 499 published questions; mock papers must be unseen, and each question needs
human approval (`approvedBy`).
**Proposal:** a protected reserve of questions never used in daily practice (the portal already reserves
mock-exam ids), grown by authoring and approval batches rather than by generation. Optionally, an AI model
*drafts* candidate questions; each draft is verified by the existing `check:answers` independent solver and
needs a human reviewer before it can be published. Nothing AI-written is shown to Vihaan unreviewed.
- **Accuracy:** the independent-answer check plus a human review are the gate.
- **Cost:** reviewing about 5 minutes per question dominates; model cost is cents per batch.
- **Approval needed:** whether drafting by AI is allowed at all, and the reviewer.

## 6. Suggested order

1. Parent-facing history management (no AI, unblocks Day 2).
2. More hand-reviewed lessons and a reserved mock pool (no AI).
3. AI writing assessment, **only after** the accuracy gate is agreed.
4. Closed follow-up tutoring, then free typing.
5. AI-drafted questions, only with human review.

## 7. What the owner must decide

Provider and region; the retention and no-training terms; monthly spend ceiling; the accuracy threshold in
section 1; whether a parent log is required for item 2; and who reviews generated content.
