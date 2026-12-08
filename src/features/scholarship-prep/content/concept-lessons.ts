export interface VihaanConceptLesson {
  readonly id: string;
  readonly subject: "numeracy" | "numerical_reasoning" | "verbal_reasoning" | "reading" | "writing";
  readonly subjectLabel: string;
  readonly skillId?: string;
  readonly tagFilter?: string;
  /** Words in a reported weakness that this lesson teaches (matched against the tutoring's own wording). */
  readonly topicKeys?: readonly string[];
  readonly title: string;
  readonly durationMinutes: number;
  readonly summary: string;
  readonly workedExample: {
    readonly problem: string;
    readonly steps: readonly string[];
    readonly answer: string;
  };
  readonly commonTrap: string;
}

export const VIHAAN_CONCEPT_LESSONS: readonly VihaanConceptLesson[] = [
  // Mathematics (3)
  {
    id: "lesson-math-fractions-remainder",
    subject: "numeracy",
    subjectLabel: "Mathematics",
    skillId: "scholarship.maths-fractions-decimals",
    topicKeys: ["fraction", "remainder"],
    title: "Multi-step fractions of a remainder & working backwards",
    durationMinutes: 15,
    summary:
      "When a problem takes a fraction of the original amount and then a fraction of what remains, update the remaining quantity after each step — never add both fractions together against the starting total.",
    workedExample: {
      problem:
        "A library box holds 90 books. One third are borrowed on Monday, then two fifths of the remainder on Tuesday. How many remain?",
      steps: [
        "After Monday, 1 − 1/3 = 2/3 of 90 = 60 books remain.",
        "On Tuesday, 2/5 of 60 = 24 books are borrowed.",
        "Subtract 24 from 60 to leave 36 books.",
      ],
      answer: "36 books",
    },
    commonTrap: "Distractors commonly compute 1/3 + 2/5 of 90 against the whole instead of the remainder.",
  },
  {
    id: "lesson-math-ratios-differences",
    subject: "numeracy",
    subjectLabel: "Mathematics",
    skillId: "scholarship.maths-ratios-rates",
    topicKeys: ["ratio"],
    title: "Scaling ratios from part differences and total parts",
    durationMinutes: 15,
    summary:
      "Find the value of one ratio part first by equating the stated difference (or total) to the corresponding number of ratio parts.",
    workedExample: {
      problem:
        "Juniors and seniors are in the ratio 4:7. There are 18 more seniors than juniors. How many students are there in total?",
      steps: [
        "Difference in parts: 7 − 4 = 3 parts represent 18 students.",
        "1 part = 18 ÷ 3 = 6 students.",
        "Total parts = 4 + 7 = 11 parts, so total students = 11 × 6 = 66.",
      ],
      answer: "66 students",
    },
    commonTrap: "Computing only the larger group (7 × 6 = 42) or dividing 18 by 7 instead of (7 − 4).",
  },
  {
    id: "lesson-math-algebra-percentages",
    subject: "numeracy",
    subjectLabel: "Mathematics",
    skillId: "scholarship.maths-percentages",
    topicKeys: ["percent", "discount"],
    title: "Sequential percentage discounts, mark-ups & non-discounted fees",
    durationMinutes: 15,
    summary:
      "Apply percentage changes one at a time on the updated base, and keep fixed flat fees (such as shipping or booking charges) outside percentage reductions unless stated otherwise.",
    workedExample: {
      problem:
        "A jacket priced at $80 is discounted by 25%, then a $7 flat delivery fee is added. What is the total cost?",
      steps: [
        "25% of $80 is $20, so the discounted price is $80 − $20 = $60.",
        "Delivery is not discounted, so add $7 to obtain $67.",
      ],
      answer: "$67",
    },
    commonTrap: "Taking 25% off ($80 + $7) together, or reporting only the $20 discount instead of final cost.",
  },

  // Numerical Reasoning (3)
  {
    id: "lesson-nr-differences",
    subject: "numerical_reasoning",
    subjectLabel: "Numerical Reasoning",
    skillId: "scholarship.nr-number-series",
    topicKeys: ["series", "sequence", "difference"],
    title: "Second-order differences & alternating number series",
    durationMinutes: 15,
    summary:
      "Always write first differences between consecutive terms. If first differences change steadily, take second differences; if signs or magnitudes jump erratically, split odd and even positions.",
    workedExample: {
      problem: "Find the next term in the sequence: 4, 7, 13, 22, 34, ?",
      steps: [
        "First differences: +3, +6, +9, +12.",
        "Differences increase by +3 each step, so the next difference is +15.",
        "Next term = 34 + 15 = 49.",
      ],
      answer: "49",
    },
    commonTrap: "Assuming a constant difference (+12) without checking the trend across differences.",
  },
  {
    id: "lesson-nr-matrices",
    subject: "numerical_reasoning",
    subjectLabel: "Numerical Reasoning",
    skillId: "scholarship.nr-number-matrices",
    topicKeys: ["matri"],
    title: "Discovering row/column rules in 3-entry grids & matrices",
    durationMinutes: 15,
    summary:
      "Test linear combinations and product-plus-offset rules across at least two complete rows or columns before applying the confirmed rule to the missing cell.",
    workedExample: {
      problem: "Each row follows the same rule: (3, 5, 17), (4, 6, 26), (5, 8, ?). Find ?.",
      steps: [
        "Check Row 1: 3 × 5 + 2 = 17.",
        "Verify Row 2: 4 × 6 + 2 = 26 (consistent across both given rows).",
        "Apply to Row 3: 5 × 8 + 2 = 42.",
      ],
      answer: "42",
    },
    commonTrap: "Picking a rule that matches Row 1 by coincidence (e.g. a + 3b − 1 = 17) without checking Row 2.",
  },
  {
    id: "lesson-nr-deduction",
    subject: "numerical_reasoning",
    subjectLabel: "Numerical Reasoning",
    skillId: "scholarship.nr-logic-deduction-numbers",
    topicKeys: ["deduction"],
    title: "Eliminating unknowns in balance & digit puzzles",
    durationMinutes: 15,
    summary:
      "Represent equal items with a variable or cancel identical items from both sides of a balance equation to isolate one unknown cleanly.",
    workedExample: {
      problem:
        "Two identical parcels plus 5 kg weigh the same as 19 kg. What is the mass of one parcel?",
      steps: [
        "Remove 5 kg from both sides: two parcels = 19 − 5 = 14 kg.",
        "Divide by 2: one parcel = 7 kg.",
      ],
      answer: "7 kg",
    },
    commonTrap: "Dividing 19 − 5 without dividing by 2 when two identical objects are weighed together.",
  },

  // Verbal Reasoning (3)
  {
    id: "lesson-vr-analogies",
    subject: "verbal_reasoning",
    subjectLabel: "Verbal Reasoning",
    skillId: "scholarship.vr-analogies",
    topicKeys: ["analog"],
    title: "Precision bridge sentences for word analogies",
    durationMinutes: 15,
    summary:
      "Formulate a tight sentence relating the first pair (A -> B: part-to-whole, tool-to-material, cause-to-effect, or degree) and test direction strictly on the second pair.",
    workedExample: {
      problem: "Sieve is to flour as filter is to ____ (liquid / bucket / paper / funnel).",
      steps: [
        "Bridge sentence: 'A sieve separates unwanted pieces from flour.'",
        "Test same role and direction: 'A filter separates unwanted particles from liquid.'",
      ],
      answer: "liquid",
    },
    commonTrap: "Reversed direction or functional materials (e.g. 'paper') that are part of a filter rather than what is purified.",
  },
  {
    id: "lesson-vr-logic",
    subject: "verbal_reasoning",
    subjectLabel: "Verbal Reasoning",
    skillId: "scholarship.vr-sentence-logic",
    topicKeys: ["deduction", "logic"],
    title: "Conditional rules, contrapositives & avoiding invalid reversals",
    durationMinutes: 15,
    summary:
      "From 'If P then Q' (All Ps are Q), only P -> Q and its contrapositive 'not Q -> not P' follow with certainty. Never assume 'Q -> P' (affirming the consequent).",
    workedExample: {
      problem:
        "Every choir member brings a blue folder. No one with a blue folder leaves it in the courtyard. Maya is in the choir. What must be true?",
      steps: [
        "Maya is in the choir -> Maya brings a blue folder.",
        "Nobody with a blue folder leaves it in the courtyard -> Maya does not leave her folder in the courtyard.",
      ],
      answer: "Maya does not leave her folder in the courtyard.",
    },
    commonTrap: "Distractors claim 'If someone has a blue folder, they are in the choir' — an invalid converse.",
  },
  {
    id: "lesson-vr-vocabulary",
    subject: "verbal_reasoning",
    subjectLabel: "Verbal Reasoning",
    skillId: "scholarship.vr-synonyms-antonyms",
    topicKeys: ["vocab", "synonym", "antonym"],
    title: "Contrast clues and register in context vocabulary",
    durationMinutes: 15,
    summary:
      "Read contrast conjunctions (although, rather than, despite, whereas) to pin exact meaning and tone before testing each choice back into the sentence.",
    workedExample: {
      problem:
        "In 'Although surprised, Priya offered a measured response rather than an outburst', what does 'measured' mean?",
      steps: [
        "Notice contrast signal 'rather than an outburst'.",
        "'Calm and restrained' contrasts directly with 'outburst', whereas 'tall' or 'counted' misreads register.",
      ],
      answer: "calm / controlled",
    },
    commonTrap: "Choosing the most common physical definition ('measured with a ruler') instead of contextual fit.",
  },

  // Reading Comprehension (3)
  {
    id: "lesson-rc-inference",
    subject: "reading",
    subjectLabel: "Reading Comprehension",
    skillId: "scholarship.rc-factual-inference",
    topicKeys: ["inference"],
    title: "Text-grounded inference without over-reaching",
    durationMinutes: 15,
    summary:
      "An inference must combine at least two stated clues without contradicting details or importing unstated absolutes ('always', 'never', 'only').",
    workedExample: {
      problem:
        "A character pockets her phone mid-text when her grandmother begins telling a familiar story. What does this action suggest?",
      steps: [
        "Pocketing the phone ends a distraction deliberately.",
        "Connecting this to her grandmother speaking shows quiet attentiveness despite hearing the story before.",
      ],
      answer: "She chooses to give her grandmother full attention.",
    },
    commonTrap: "Extreme options using 'bored forever' or unsupported claims outside the paragraph.",
  },
  {
    id: "lesson-rc-craft",
    subject: "reading",
    subjectLabel: "Reading Comprehension",
    skillId: "scholarship.rc-authorial-craft",
    topicKeys: ["craft", "purpose"],
    title: "Why a writer includes a contrasting action or detail",
    durationMinutes: 15,
    summary:
      "Ask what function a seemingly small action plays in the narrative arc: does it foreshadow a lesson, reveal patience, or test an assumption?",
    workedExample: {
      problem:
        "Why does a passage mention a volunteer putting unused glue back on the shelf after tightening one loose screw?",
      steps: [
        "Earlier, the narrator had expected glue would be needed.",
        "Returning it unused highlights that careful inspection beats rushing into an unnecessary fix.",
      ],
      answer: "To emphasise inspecting a problem before choosing a tool.",
    },
    commonTrap: "Distractors confuse a symbolic detail with an unrelated plot claim elsewhere in the scene.",
  },
  {
    id: "lesson-rc-argument",
    subject: "reading",
    subjectLabel: "Reading Comprehension",
    skillId: "scholarship.rc-argument-evaluation",
    topicKeys: ["argument", "evidence"],
    title: "Distinguishing evidence, opinion & counter-arguments",
    durationMinutes: 15,
    summary:
      "Separate measurable observations from persuasive claims, and identify when a speaker concedes a fair point only to qualify it.",
    workedExample: {
      problem:
        "Notice states: 'The garden stays locked on Mondays for soil rest; weekend access remains open.' How does the writer support Monday closure?",
      steps: [
        "Identify purpose: soil recovery on Mondays.",
        "Notice limitation/safeguard: weekend access stays open so visitors are still accommodated.",
      ],
      answer: "By pairing a clear conservation reason with preserved weekend access.",
    },
    commonTrap: "Treating a balanced concession as total opposition to visitors.",
  },

  // Written Expression (3)
  {
    id: "lesson-writing-narrative",
    subject: "writing",
    subjectLabel: "Written Expression",
    tagFilter: "narrative",
    title: "Narrative focus: turning point, tension & meaningful ending",
    durationMinutes: 15,
    summary:
      "Spend 3 minutes planning one clear obstacle and decision, 9–10 minutes showing character response through concrete verbs and dialogue, and 2–3 minutes editing punctuation and Australian spelling.",
    workedExample: {
      problem: "Prompt: Write about a moment when a difficult choice changes an ordinary plan.",
      steps: [
        "Plan: setting + goal -> complication tempting a shortcut -> specific choice + consequence.",
        "Construct 4 clear paragraphs (opening hook, complication, turning point, resolution).",
        "Edit: check speech marks, comma splices, consistent tense, and 1–5 rubric criteria.",
      ],
      answer: "Parent marks independently on the 6 criteria (1–5 scale, total out of 30).",
    },
    commonTrap: "Rushing through three unrelated events instead of developing one turning point deeply.",
  },
  {
    id: "lesson-writing-persuasive",
    subject: "writing",
    subjectLabel: "Written Expression",
    tagFilter: "persuasive",
    title: "Persuasive structure: reasons, evidence & fair rebuttal",
    durationMinutes: 15,
    summary:
      "State a clear position, develop two distinct reasons with plausible concrete examples (never invented statistics), acknowledge a fair counter-point, and close with an actionable request.",
    workedExample: {
      problem:
        "Prompt: Recommend whether your school converts a spare room into a reading space or a project studio.",
      steps: [
        "Opening: state audience, clear recommendation, and purpose.",
        "Body 1 & 2: two separate benefits with concrete school-day examples.",
        "Rebuttal + Close: concede one genuine advantage of the alternative and offer a practical safeguard.",
      ],
      answer: "Parent marks independently on the 6 criteria (1–5 scale, total out of 30).",
    },
    commonTrap: "Repeating the same point in two paragraphs or dismissing the opposing view unfairly.",
  },
  {
    id: "lesson-writing-craft",
    subject: "writing",
    subjectLabel: "Written Expression",
    tagFilter: "descriptive",
    title: "Descriptive & expository precision: viewpoint, structure & editing",
    durationMinutes: 15,
    summary:
      "Control sentence variety (short punchy sentences alongside complex clauses), anchor descriptions to a consistent sensory viewpoint, and use exact punctuation intentionally.",
    workedExample: {
      problem: "Prompt: Describe a quiet morning schoolyard just before the first bus arrives.",
      steps: [
        "Choose a fixed vantage point (e.g. beside the verandah bench).",
        "Layer sound, light, temperature, and texture details before introducing the arriving bus.",
        "Edit spelling, apostrophes, and paragraph transitions.",
      ],
      answer: "Parent marks independently on the 6 criteria (1–5 scale, total out of 30).",
    },
    commonTrap: "Listing disconnected adjectives instead of building a unified atmosphere or sequence.",
  },

  // Added for the daily sessions: topics reported as weak and lessons for skills that had none.
  {
    "id": "lesson-math-averages",
    "subject": "numeracy",
    "subjectLabel": "Mathematics",
    "topicKeys": [
      "average",
      "mean"
    ],
    "title": "Averages: finding a missing value from the total",
    "durationMinutes": 15,
    "summary": "The average (mean) is the total divided by how many values there are. To find a missing value, work in totals: total = average × number of values.",
    "workedExample": {
      "problem": "The mean of five test scores is 14. Four of the scores are 12, 15, 11 and 16. What is the fifth score?",
      "steps": [
        "Total of all five scores = 14 × 5 = 70.",
        "Total of the four known scores = 12 + 15 + 11 + 16 = 54.",
        "Fifth score = 70 − 54 = 16."
      ],
      "answer": "16"
    },
    "commonTrap": "Averaging the four known scores, or subtracting the mean (14) from 70 instead of subtracting the known total (54)."
  },
  {
    "id": "lesson-math-multistep",
    "subject": "numeracy",
    "subjectLabel": "Mathematics",
    "topicKeys": [
      "multi-step",
      "multistep",
      "problem solving"
    ],
    "title": "Multi-step problems: one small step at a time",
    "durationMinutes": 15,
    "summary": "Write down what each step finds before doing it. Finish by checking that your last answer is the quantity the question asked for, not the total you found in the middle.",
    "workedExample": {
      "problem": "Mia buys 3 notebooks at $4 each and 2 pens at $1.50 each. She pays with a $20 note. How much change does she get?",
      "steps": [
        "Notebooks cost 3 × $4 = $12.",
        "Pens cost 2 × $1.50 = $3.",
        "Total cost = $12 + $3 = $15.",
        "Change = $20 − $15 = $5."
      ],
      "answer": "$5"
    },
    "commonTrap": "Stopping at the total cost ($15), or leaving out one of the items."
  },
  {
    "id": "lesson-math-geometry",
    "subject": "numeracy",
    "subjectLabel": "Mathematics",
    "skillId": "scholarship.maths-geometry",
    "topicKeys": [
      "perimeter",
      "area",
      "geometry"
    ],
    "title": "Perimeter and area: when the shape changes but the perimeter stays",
    "durationMinutes": 15,
    "summary": "Perimeter is the distance around a shape; area is the space inside. When a problem keeps one fixed, find it first, then use it to build the other shape.",
    "workedExample": {
      "problem": "A rectangle is 12 cm long and 5 cm wide. A square has the same perimeter. What is the area of the square?",
      "steps": [
        "Perimeter of the rectangle = 2 × (12 + 5) = 34 cm.",
        "The square has 4 equal sides, so each side = 34 ÷ 4 = 8.5 cm.",
        "Area of the square = 8.5 × 8.5 = 72.25 cm²."
      ],
      "answer": "72.25 cm²"
    },
    "commonTrap": "Using the rectangle's area (60 cm²) or dividing the perimeter by 2 instead of by 4."
  },
  {
    "id": "lesson-math-probability",
    "subject": "numeracy",
    "subjectLabel": "Mathematics",
    "skillId": "scholarship.maths-probability",
    "topicKeys": [
      "probab",
      "chance"
    ],
    "title": "Probability without replacement",
    "durationMinutes": 15,
    "summary": "When an item is not put back, the total and the number of favourable items both change for the second draw. Multiply the probability of each draw in order.",
    "workedExample": {
      "problem": "A bag has 4 red and 6 blue counters. One counter is taken out and not replaced, then a second is taken. What is the probability that both are red?",
      "steps": [
        "First draw: 4 red out of 10 counters, so 4/10.",
        "Second draw: 3 red are left out of 9 counters, so 3/9.",
        "Both red: 4/10 × 3/9 = 12/90 = 2/15."
      ],
      "answer": "2/15"
    },
    "commonTrap": "Using 4/10 for the second draw as well, as if the first counter had been put back."
  },
  {
    "id": "lesson-nr-arithmetic",
    "subject": "numerical_reasoning",
    "subjectLabel": "Numerical Reasoning",
    "skillId": "scholarship.nr-arithmetical-reasoning",
    "topicKeys": [
      "arithmetical",
      "operation",
      "rule"
    ],
    "title": "Finding the rule: test it on every row",
    "durationMinutes": 15,
    "summary": "A number rule must work for every pair you are given. Guess a rule from the first pair, then test it on the others before you use it.",
    "workedExample": {
      "problem": "3 becomes 11, 5 becomes 19 and 8 becomes 31. What does 10 become?",
      "steps": [
        "Try multiplying by 4 and subtracting 1 on the first pair: 3 × 4 − 1 = 11. It fits.",
        "Test the other pairs: 5 × 4 − 1 = 19 and 8 × 4 − 1 = 31. Both fit.",
        "Apply the rule: 10 × 4 − 1 = 39."
      ],
      "answer": "39"
    },
    "commonTrap": "Choosing a rule that fits only the first pair, such as adding 8 (3 + 8 = 11 but 5 + 8 = 13, not 19)."
  },
  {
    "id": "lesson-vr-conditional",
    "subject": "verbal_reasoning",
    "subjectLabel": "Verbal Reasoning",
    "skillId": "scholarship.vr-sentence-logic",
    "topicKeys": [
      "conditional",
      "revers",
      "converse",
      "if-then",
      "contrapositive"
    ],
    "title": "If–then statements: what follows, and what does not",
    "durationMinutes": 15,
    "summary": "'If A then B' does not mean 'If B then A': reversing a statement changes its meaning. What always follows is the contrapositive: 'if not B, then not A'.",
    "workedExample": {
      "problem": "All the swimmers in the club wear caps. Sam is not wearing a cap. What must be true?",
      "steps": [
        "Write it as if–then: if someone is a swimmer in the club, then they wear a cap.",
        "Sam does not wear a cap, so Sam breaks the 'then' part.",
        "If Sam were a swimmer in the club he would wear a cap, so he cannot be one."
      ],
      "answer": "Sam is not a swimmer in the club."
    },
    "commonTrap": "Reversing the statement ('everyone in a cap is a swimmer'), which is a different claim that the information does not support."
  },
  {
    "id": "lesson-vr-codes",
    "subject": "verbal_reasoning",
    "subjectLabel": "Verbal Reasoning",
    "skillId": "scholarship.vr-coded-words",
    "topicKeys": [
      "code",
      "letter series"
    ],
    "title": "Codes: find the pattern letter by letter",
    "durationMinutes": 15,
    "summary": "Work out how one letter changes (how many places, and in which direction), check it on every letter you are given, then apply it to the new word.",
    "workedExample": {
      "problem": "In a code, CAT is written as ECV. How is DOG written in the same code?",
      "steps": [
        "C → E, A → C and T → V: each letter moves 2 places forward in the alphabet.",
        "Check the direction on every letter: C, D, E (two places) fits; T, U, V (two places) fits.",
        "Apply it to DOG: D → F, O → Q, G → I."
      ],
      "answer": "FQI"
    },
    "commonTrap": "Checking only the first letter, or moving the letters backwards."
  },
  {
    "id": "lesson-rc-structure",
    "subject": "reading",
    "subjectLabel": "Reading Comprehension",
    "skillId": "scholarship.rc-text-structure",
    "topicKeys": [
      "structure",
      "main idea",
      "summary"
    ],
    "title": "How a passage is built",
    "durationMinutes": 15,
    "summary": "Ask what job each paragraph does: setting up a problem, giving a cause, giving an example, or offering a solution. The structure often shows the main idea.",
    "workedExample": {
      "problem": "A passage opens with a question about why bees are disappearing, gives three causes in separate paragraphs, then ends with what gardeners can do. What is its structure?",
      "steps": [
        "The opening question introduces a problem.",
        "Each middle paragraph gives one cause of that problem.",
        "The final paragraph moves to action: a solution."
      ],
      "answer": "Problem, causes, then solution."
    },
    "commonTrap": "Choosing the first sentence or one detail as the main idea instead of what the whole passage does."
  },
  {
    "id": "lesson-rc-figurative",
    "subject": "reading",
    "subjectLabel": "Reading Comprehension",
    "skillId": "scholarship.rc-figurative-language",
    "topicKeys": [
      "figurative",
      "metaphor",
      "simile"
    ],
    "title": "Figurative language: what the picture means",
    "durationMinutes": 15,
    "summary": "A metaphor says one thing is another to give a feeling. Ask what the two things have in common, then say it in plain words.",
    "workedExample": {
      "problem": "'The classroom was a beehive before the bell.' What does the metaphor suggest?",
      "steps": [
        "A beehive is busy, crowded and humming with noise.",
        "'Before the bell' places it just before the lesson begins.",
        "So the room was full of busy, noisy movement."
      ],
      "answer": "The classroom was busy and noisy."
    },
    "commonTrap": "Reading it literally (there were bees) or picking a calm meaning that does not fit the picture."
  },
  {
    "id": "lesson-writing-counterargument",
    "subject": "writing",
    "subjectLabel": "Written Expression",
    "tagFilter": "persuasive",
    "topicKeys": [
      "counterargument",
      "rebuttal",
      "underdeveloped argument"
    ],
    "title": "Counterarguments: answer the other side fairly",
    "durationMinutes": 15,
    "summary": "A counterargument is the best point the other side could make. Name it fairly ('Some people argue that…'), answer it with a reason ('However…'), then link back to your view so your argument looks stronger.",
    "workedExample": {
      "problem": "Prompt: Should school start later in the morning? Write a paragraph that answers the other side.",
      "steps": [
        "Give your position and reason: later starts give students more sleep.",
        "Name the other side fairly: 'Some people argue that a later start would leave too little time for sport.'",
        "Answer it: 'However, practice could move to lunchtime, and rested students would play better.'",
        "Link back: 'So a later start helps learning without losing sport.'"
      ],
      "answer": "A fair counterargument, a reasoned reply and a link back to your view."
    },
    "commonTrap": "Ignoring the other side, dismissing it ('that is silly'), or naming it and never answering it."
  },
  {
    "id": "lesson-writing-formal-register",
    "subject": "writing",
    "subjectLabel": "Written Expression",
    "tagFilter": "persuasive",
    "topicKeys": [
      "informal",
      "formal",
      "tone"
    ],
    "title": "Formal language: sound like a writer, not a text message",
    "durationMinutes": 15,
    "summary": "Persuasive writing uses formal words: no contractions or slang, exact vocabulary in place of 'a lot', 'bad' or 'kids', and a firm, polite tone.",
    "workedExample": {
      "problem": "Rewrite in formal language: 'Kids don't get enough sleep, which is really bad for them.'",
      "steps": [
        "Replace the informal noun: 'Kids' → 'Students'.",
        "Remove the contraction: 'don't get' → 'do not receive'.",
        "Replace the vague words: 'really bad for them' → 'harmful to their learning'."
      ],
      "answer": "Students do not receive enough sleep, which is harmful to their learning."
    },
    "commonTrap": "Using long words you are not sure of, which makes the sentence stiff or wrong rather than formal."
  },
  {
    "id": "lesson-writing-sentences",
    "subject": "writing",
    "subjectLabel": "Written Expression",
    "tagFilter": "persuasive",
    "topicKeys": [
      "sentence construction",
      "repetitive",
      "opening"
    ],
    "title": "Sentence construction: vary the opening and join ideas",
    "durationMinutes": 15,
    "summary": "Every sentence needs a subject and a verb. Vary how sentences start (a reason, a time, an -ing word), and join short ideas with because, although or while so the reasoning is clear.",
    "workedExample": {
      "problem": "Fix the repeated openings: 'Schools should start later. Schools help students learn. Schools need to listen. Schools can change.'",
      "steps": [
        "Keep a clear first sentence: 'Schools should start later.'",
        "Join the reason with a connective: 'Because tired students struggle to concentrate, early starts reduce learning.'",
        "Start the call to action differently: 'Therefore, schools should listen to the evidence and change.'"
      ],
      "answer": "Three sentences that start differently and carry linked reasons."
    },
    "commonTrap": "Joining everything with 'and' into one long sentence, or still starting each sentence with the same word."
  },
  {
    "id": "lesson-writing-paragraphs",
    "subject": "writing",
    "subjectLabel": "Written Expression",
    "tagFilter": "persuasive",
    "topicKeys": [
      "paragraph",
      "organisation",
      "structure"
    ],
    "title": "Paragraphs: one idea, then link back",
    "durationMinutes": 15,
    "summary": "Give each idea its own paragraph: make a point, support it with an example, explain it, then link back to your view (PEEL). Start a new paragraph for each new reason.",
    "workedExample": {
      "problem": "Organise a persuasive piece with two reasons and a counterargument.",
      "steps": [
        "Paragraph 1: introduce the topic and state your position.",
        "Paragraphs 2 and 3: one reason each, with a point, an example, an explanation and a link back.",
        "Paragraph 4: the counterargument and your reply.",
        "Paragraph 5: a conclusion that restates your view."
      ],
      "answer": "Five paragraphs, each with one job."
    },
    "commonTrap": "Packing all the reasons into one block, or ending a paragraph without linking back to your view."
  },
  {
    "id": "lesson-writing-punctuation",
    "subject": "writing",
    "subjectLabel": "Written Expression",
    "tagFilter": "persuasive",
    "topicKeys": [
      "punctuation",
      "grammar",
      "comma",
      "apostrophe"
    ],
    "title": "Punctuation check: capitals, commas and apostrophes",
    "durationMinutes": 15,
    "summary": "Check in this order: capital letters and full stops, commas after openers such as 'However,' and in lists, then apostrophes (it's = it is; its = belonging to it).",
    "workedExample": {
      "problem": "Correct: 'however many students feel tired by lunchtime its a real problem'",
      "steps": [
        "Start with a capital and put a comma after the opener: 'However, many students…'",
        "Split the run-on with a full stop: '…tired by lunchtime.'",
        "Capitalise the new sentence and add the apostrophe for 'it is': 'It's a real problem.'"
      ],
      "answer": "However, many students feel tired by lunchtime. It's a real problem."
    },
    "commonTrap": "Writing 'its' when you mean 'it is', or joining two sentences with only a comma."
  },
];
