/**
 * Vihaan's guided 60-minute daily learning session: pure planning, adaptive-difficulty and feedback
 * logic. The page builds a plan from the verified bank, his recorded outcomes and the learning history he
 * brought from earlier tutoring; the client runs it one step at a time. No answer data is needed here:
 * questions are selected on metadata only, so the same functions run on answer-free candidate questions.
 */
import { VIHAAN_CONCEPT_LESSONS, type VihaanConceptLesson } from "../content/concept-lessons";
import type { DailySubject, HistorySignals } from "./learning-history";
import type { PracticeSelectable, RecordedOutcome } from "./practice";
import { isReservedMockExamQuestion } from "./practice";

export const SCHOLARSHIP_TARGET = {
  school: "Huntingtower School",
  award: "Year 7 Academic Scholarship (2028 entry)",
  exam: "Edutest scholarship examination",
  examDate: "2027-02-13",
} as const;

/** Sessions are dated in Melbourne time, where the student and the school are. */
export const DAILY_TIME_ZONE = "Australia/Melbourne";
export const SESSIONS_PER_WEEK = 6;

export const SUBJECT_LABELS: Readonly<Record<DailySubject, string>> = {
  numeracy: "Mathematics",
  numerical_reasoning: "Numerical Reasoning",
  verbal_reasoning: "Verbal Reasoning",
  reading: "Reading Comprehension",
  writing: "Written Expression",
};

export type Difficulty = "easy" | "medium" | "challenging";
const LEVELS: readonly Difficulty[] = ["easy", "medium", "challenging"];

export type WritingGenre = "narrative" | "persuasive" | "descriptive" | "expository";

export type DailyStepKind =
  | "welcome"
  | "revision"
  | "lesson"
  | "guided"
  | "timed"
  | "writing_lesson"
  | "writing"
  | "summary";

/** Steps that save an attempt to progress; recorded on the server with the day they belong to. */
export const DAILY_RECORDED_STEPS = ["revision", "guided", "timed", "writing"] as const;
export type DailyRecordedStep = (typeof DAILY_RECORDED_STEPS)[number];

/**
 * Minutes per step: 60 in all. Writing (mini-lesson, planning, timed writing and editing) is 20 of the
 * 60, about a third, while the writing foundation is built.
 */
export const DAILY_STEP_MINUTES: Readonly<Record<DailyStepKind, number>> = {
  welcome: 2,
  revision: 7,
  lesson: 8,
  guided: 12,
  timed: 9,
  writing_lesson: 2,
  writing: 18,
  summary: 2,
};
export const WRITING_PLAN_MINUTES = 3;
export const WRITING_WRITE_MINUTES = 15;

/** Six-day rotation of the main subject. Day 6 of each week revisits the weakest subject. */
const FOCUS_ROTATION: readonly (DailySubject | "weakest")[] = [
  "numeracy",
  "numerical_reasoning",
  "verbal_reasoning",
  "reading",
  "numeracy",
  "weakest",
];
const GENRE_ROTATION: readonly WritingGenre[] = [
  "narrative",
  "persuasive",
  "descriptive",
  "narrative",
  "persuasive",
  "expository",
];
const OBJECTIVE_SUBJECTS: readonly DailySubject[] = [
  "numeracy",
  "numerical_reasoning",
  "verbal_reasoning",
  "reading",
];

export function cycleDayOf(day: number): number {
  return ((day - 1) % SESSIONS_PER_WEEK) + 1;
}
export function weekOf(day: number): number {
  return Math.floor((day - 1) / SESSIONS_PER_WEEK) + 1;
}

/** The calendar date (YYYY-MM-DD) in the given time zone. */
export function localDateIn(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function daysBetween(fromIsoDate: string, toIsoDate: string): number {
  const from = Date.UTC(...isoParts(fromIsoDate));
  const to = Date.UTC(...isoParts(toIsoDate));
  return Math.round((to - from) / 86_400_000);
}
function isoParts(iso: string): [number, number, number] {
  const [y, m, d] = iso.split("-").map(Number);
  return [y!, m! - 1, d!];
}

export interface PortalDailyRecord {
  readonly day: number;
  readonly date: string;
  readonly step: DailyRecordedStep;
}

/**
 * Which day today's session is. Today continues a day already started today; otherwise it is the day
 * after the last one completed, here or in earlier tutoring. Days are counted by sessions done, not by
 * calendar, so a rest day never skips a session.
 */
export function resolveDailyDay(input: {
  readonly historyLastDay: number;
  readonly portalRecords: readonly PortalDailyRecord[];
  readonly today: string;
}): { readonly day: number; readonly continuing: boolean; readonly stepsDoneToday: readonly DailyRecordedStep[] } {
  const todays = input.portalRecords.filter((r) => r.date === input.today);
  if (todays.length > 0) {
    const day = Math.max(...todays.map((r) => r.day));
    return {
      day,
      continuing: true,
      stepsDoneToday: [...new Set(todays.filter((r) => r.day === day).map((r) => r.step))],
    };
  }
  const earlier = input.portalRecords.filter((r) => r.date < input.today).map((r) => r.day);
  return {
    day: Math.max(input.historyLastDay, ...earlier, 0) + 1,
    continuing: false,
    stepsDoneToday: [],
  };
}

/** Deterministic PRNG so a plan rebuilt for the same student and date picks the same questions. */
export function seededRandom(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i += 1) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

function difficultyOf(q: PracticeSelectable): Difficulty {
  const d = q.metadata.difficulty;
  return d === "easy" || d === "challenging" ? d : "medium";
}

export interface SubjectStanding {
  readonly subject: DailySubject;
  readonly correct: number;
  readonly total: number;
  /** null when there is no evidence yet. */
  readonly accuracy: number | null;
}

/** Accuracy per subject from portal outcomes plus results reported by earlier tutoring. */
export function subjectStandings(
  outcomes: readonly RecordedOutcome[],
  history: HistorySignals,
): readonly SubjectStanding[] {
  return OBJECTIVE_SUBJECTS.map((subject) => {
    let correct = history.subjectAccuracy[subject]?.correct ?? 0;
    let total = history.subjectAccuracy[subject]?.total ?? 0;
    for (const o of outcomes) {
      if (o.subject !== subject || (o.status !== "correct" && o.status !== "incorrect")) continue;
      total += 1;
      if (o.status === "correct") correct += 1;
    }
    return { subject, correct, total, accuracy: total > 0 ? Math.round((100 * correct) / total) : null };
  });
}

export function startingLevel(accuracy: number | null): Difficulty {
  if (accuracy === null) return "medium";
  if (accuracy < 60) return "easy";
  if (accuracy > 80) return "challenging";
  return "medium";
}

/** One step up after two correct in a row, one step down after a mistake. */
export function nextLevel(level: Difficulty, recentCorrect: readonly boolean[]): Difficulty {
  const index = LEVELS.indexOf(level);
  const last = recentCorrect[recentCorrect.length - 1];
  if (last === false) return LEVELS[Math.max(0, index - 1)]!;
  if (recentCorrect.length >= 2 && recentCorrect.slice(-2).every(Boolean)) {
    return LEVELS[Math.min(LEVELS.length - 1, index + 1)]!;
  }
  return level;
}

/** The next unanswered pool question at the wanted level, else the nearest level available. */
export function pickNextGuided<Q extends PracticeSelectable>(
  pool: readonly Q[],
  usedIds: ReadonlySet<string>,
  level: Difficulty,
): Q | null {
  const remaining = pool.filter((q) => !usedIds.has(q.id));
  const wanted = LEVELS.indexOf(level);
  const byDistance = [...LEVELS].sort(
    (a, b) => Math.abs(LEVELS.indexOf(a) - wanted) - Math.abs(LEVELS.indexOf(b) - wanted) || LEVELS.indexOf(b) - LEVELS.indexOf(a),
  );
  for (const candidateLevel of byDistance) {
    const hit = remaining.find((q) => difficultyOf(q) === candidateLevel);
    if (hit) return hit;
  }
  return null;
}

/** Timed-check mix, harder when guided practice went well. */
export function pickTimedQuestions<Q extends PracticeSelectable>(
  pool: readonly Q[],
  count: number,
  guidedAccuracy: number | null,
): Q[] {
  const mix: Record<Difficulty, number> =
    guidedAccuracy === null || (guidedAccuracy >= 50 && guidedAccuracy < 80)
      ? { easy: 2, medium: 4, challenging: 2 }
      : guidedAccuracy >= 80
        ? { easy: 0, medium: 3, challenging: 5 }
        : { easy: 4, medium: 4, challenging: 0 };
  const picked: Q[] = [];
  const scale = count / 8;
  for (const level of LEVELS) {
    const want = Math.round(mix[level] * scale);
    picked.push(...pool.filter((q) => difficultyOf(q) === level && !picked.includes(q)).slice(0, want));
  }
  for (const q of pool) {
    if (picked.length >= count) break;
    if (!picked.includes(q)) picked.push(q);
  }
  // Easier first, as in the examination's warm-up order.
  return picked
    .slice(0, count)
    .sort((a, b) => LEVELS.indexOf(difficultyOf(a)) - LEVELS.indexOf(difficultyOf(b)));
}

function writingGenreOf(topic: string): WritingGenre | null {
  const t = topic.toLowerCase();
  if (t.includes("narrative") || t.includes("creative")) return "narrative";
  if (t.includes("persuasive")) return "persuasive";
  if (t.includes("descriptive")) return "descriptive";
  if (t.includes("expository") || t.includes("informative")) return "expository";
  return null;
}

function writingLessonFor(genre: WritingGenre): VihaanConceptLesson {
  const id =
    genre === "narrative"
      ? "lesson-writing-narrative"
      : genre === "persuasive"
        ? "lesson-writing-persuasive"
        : "lesson-writing-craft";
  return VIHAAN_CONCEPT_LESSONS.find((l) => l.id === id)!;
}

export interface DailyStepOutline {
  readonly kind: DailyStepKind;
  readonly title: string;
  readonly minutes: number;
}

export interface DailyPlan {
  readonly version: 1;
  readonly date: string;
  readonly day: number;
  readonly week: number;
  readonly cycleDay: number;
  readonly daysToExam: number;
  readonly focusSubject: DailySubject;
  readonly focusLabel: string;
  readonly objectives: readonly string[];
  readonly personalisationNotes: readonly string[];
  readonly lessonId: string;
  readonly revision: { readonly questionIds: readonly string[]; readonly source: "mistakes" | "earlier_weaknesses" | "warm_up" | "mixed" };
  readonly guided: { readonly poolIds: readonly string[]; readonly count: number; readonly startLevel: Difficulty };
  readonly timed: { readonly poolIds: readonly string[]; readonly count: number; readonly minutes: number };
  readonly writing: {
    readonly genre: WritingGenre;
    readonly lessonId: string;
    readonly promptId: string | null;
    readonly planMinutes: number;
    readonly writeMinutes: number;
  };
  readonly steps: readonly DailyStepOutline[];
}

export function buildDailyPlan<Q extends PracticeSelectable>(input: {
  readonly bank: readonly Q[];
  readonly outcomes: readonly RecordedOutcome[];
  readonly history: HistorySignals;
  readonly day: number;
  readonly date: string;
  readonly seed: string;
}): DailyPlan {
  const { bank, outcomes, history, day, date } = input;
  const random = seededRandom(`${input.seed}:${date}:${day}`);
  const week = weekOf(day);
  const cycleDay = cycleDayOf(day);
  const standings = subjectStandings(outcomes, history);
  const usable = bank.filter(
    (q) => q.status === "published" && q.id.startsWith("vihaan-") && !isReservedMockExamQuestion(q.id),
  );
  const byId = new Map(usable.map((q) => [q.id, q]));

  const withEvidence = standings.filter((s) => s.accuracy !== null);
  const weakest = withEvidence.length
    ? [...withEvidence].sort((a, b) => a.accuracy! - b.accuracy!)[0]!.subject
    : "numeracy";
  const rotation = FOCUS_ROTATION[cycleDay - 1]!;
  const focusSubject: DailySubject = rotation === "weakest" ? weakest : rotation;
  const focusStanding = standings.find((s) => s.subject === focusSubject);
  const startLevel = startingLevel(focusStanding?.accuracy ?? null);

  // Latest status per question; a question last answered wrong is a mistake still to fix.
  const lastStatus = new Map<string, RecordedOutcome>();
  for (const o of [...outcomes].sort((a, b) => a.submittedAt.localeCompare(b.submittedAt))) {
    if (o.status === "unanswered") continue;
    lastStatus.set(o.questionId, o);
  }
  const attempted = new Set(lastStatus.keys());
  const mistakes = [...lastStatus.values()]
    .filter((o) => o.status === "incorrect" && byId.has(o.questionId) && o.subject !== "writing")
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));

  // Weak skills: from his own mistakes here first, then from what earlier tutoring reported.
  const weakSkills: string[] = [];
  for (const m of mistakes) {
    const skill = byId.get(m.questionId)?.metadata.skill;
    if (skill && !weakSkills.includes(skill)) weakSkills.push(skill);
  }
  for (const w of history.weaknesses) {
    if (w.skill && !weakSkills.includes(w.skill)) weakSkills.push(w.skill);
  }

  // Concept lesson: the focus subject's lesson for a known weak skill, else the next in rotation.
  const subjectLessons = VIHAAN_CONCEPT_LESSONS.filter((l) => l.subject === focusSubject);
  const lesson =
    subjectLessons.find((l) => l.skillId && weakSkills.includes(l.skillId)) ??
    subjectLessons[(week - 1 + (cycleDay === 5 ? 1 : 0)) % subjectLessons.length]!;

  // Revision warm-up: his latest mistakes, then earlier reported weaknesses, then a mixed warm-up.
  const revisionIds: string[] = mistakes.slice(0, 4).map((m) => m.questionId);
  let fromWeaknesses = 0;
  for (const w of history.weaknesses) {
    if (revisionIds.length >= 4) break;
    const match = shuffled(
      usable.filter(
        (q) =>
          q.metadata.subject === w.subject &&
          w.subject !== "writing" &&
          !attempted.has(q.id) &&
          !revisionIds.includes(q.id) &&
          difficultyOf(q) !== "challenging" &&
          ((w.skill && q.metadata.skill === w.skill) || (w.topic && q.metadata.topic === w.topic) || (!w.skill && !w.topic)),
      ),
      random,
    )[0];
    if (match) {
      revisionIds.push(match.id);
      fromWeaknesses += 1;
    }
  }
  const warmUpSubjects = OBJECTIVE_SUBJECTS.filter((s) => s !== focusSubject);
  let warmUps = 0;
  const warmUpOrder = shuffled(warmUpSubjects, random);
  for (const subject of [...warmUpOrder, ...warmUpOrder]) {
    if (revisionIds.length >= 4) break;
    const match = shuffled(
      usable.filter(
        (q) =>
          q.metadata.subject === subject &&
          !attempted.has(q.id) &&
          !revisionIds.includes(q.id) &&
          difficultyOf(q) === "medium",
      ),
      random,
    )[0];
    if (match) {
      revisionIds.push(match.id);
      warmUps += 1;
    }
  }
  const mistakeCount = Math.min(mistakes.length, 4);
  const revisionSource: DailyPlan["revision"]["source"] =
    mistakeCount === revisionIds.length
      ? "mistakes"
      : fromWeaknesses === revisionIds.length
        ? "earlier_weaknesses"
        : warmUps === revisionIds.length
          ? "warm_up"
          : "mixed";

  // Guided pool: unseen focus-subject questions, the lesson's skill first, spread across levels.
  const used = new Set(revisionIds);
  const subjectPool = usable.filter(
    (q) => q.metadata.subject === focusSubject && !attempted.has(q.id) && !used.has(q.id),
  );
  const lessonSkillFirst = [
    ...shuffled(subjectPool.filter((q) => lesson.skillId && q.metadata.skill === lesson.skillId), random),
    ...shuffled(subjectPool.filter((q) => !lesson.skillId || q.metadata.skill !== lesson.skillId), random),
  ];
  const guidedPool: Q[] = [];
  for (const level of LEVELS) {
    guidedPool.push(...lessonSkillFirst.filter((q) => difficultyOf(q) === level).slice(0, 6));
  }
  const guidedPoolOrdered = lessonSkillFirst.filter((q) => guidedPool.includes(q));
  guidedPoolOrdered.forEach((q) => used.add(q.id));
  const timedPool = shuffled(subjectPool.filter((q) => !used.has(q.id)), random).slice(0, 24);
  const timedCount = focusSubject === "reading" ? 6 : 8;

  // Writing: the genre in rotation, a prompt not written before, gentler prompts in the first weeks.
  const genre = GENRE_ROTATION[cycleDay - 1]!;
  const writtenBefore = new Set(
    outcomes.filter((o) => o.subject === "writing").map((o) => o.questionId),
  );
  const prompts = usable.filter(
    (q) => q.metadata.subject === "writing" && !writtenBefore.has(q.id),
  );
  const genrePrompts = prompts.filter((q) => writingGenreOf(q.metadata.topic) === genre);
  const preferredLevel: Difficulty = week <= 2 ? "medium" : "challenging";
  const prompt =
    shuffled(genrePrompts.filter((q) => difficultyOf(q) === preferredLevel), random)[0] ??
    shuffled(genrePrompts, random)[0] ??
    shuffled(prompts, random)[0] ??
    null;
  const writingLesson = writingLessonFor(genre);

  const focusLabel = SUBJECT_LABELS[focusSubject];
  const guidedCount = Math.min(6, guidedPoolOrdered.length);
  const timedAvailable = Math.min(timedCount, timedPool.length);

  const objectives = [
    revisionIds.length > 0
      ? revisionSource === "mistakes"
        ? `Fix ${revisionIds.length} question${revisionIds.length === 1 ? "" : "s"} you found tricky before`
        : mistakeCount > 0
          ? `Revisit ${revisionIds.length} questions, including ${mistakeCount} you found tricky before`
          : `Warm up with ${revisionIds.length} mixed questions`
      : null,
    `Learn: ${lesson.title}`,
    `Practise ${focusLabel} one question at a time, starting at ${startLevel} level`,
    timedAvailable > 0
      ? `Show what you can do alone: ${timedAvailable} timed questions in ${DAILY_STEP_MINUTES.timed} minutes`
      : null,
    `Write a ${genre} piece: plan for ${WRITING_PLAN_MINUTES} minutes, then write and edit for ${WRITING_WRITE_MINUTES}`,
  ].filter((o): o is string => o !== null);

  const notes: string[] = [];
  if (focusStanding?.accuracy === null || focusStanding?.accuracy === undefined) {
    notes.push(`No ${focusLabel} results recorded yet, so guided practice starts at ${startLevel} level and adjusts as you go.`);
  }
  if (focusStanding?.accuracy !== null && focusStanding?.accuracy !== undefined) {
    notes.push(
      `${focusLabel} so far: ${focusStanding.correct}/${focusStanding.total} correct (${focusStanding.accuracy}%).`,
    );
  }
  if (mistakeCount > 0) notes.push(`Revision uses ${mistakeCount} of your most recent mistakes.`);
  if (fromWeaknesses > 0) notes.push(`Revision includes ${fromWeaknesses} question(s) on weaknesses from earlier tutoring.`);

  const steps: DailyStepOutline[] = [
    { kind: "welcome", title: "Today's plan", minutes: DAILY_STEP_MINUTES.welcome },
    ...(revisionIds.length > 0
      ? [{ kind: "revision" as const, title: revisionSource === "mistakes" ? "Fix earlier mistakes" : "Warm-up review", minutes: DAILY_STEP_MINUTES.revision }]
      : []),
    { kind: "lesson", title: `Learn: ${lesson.title}`, minutes: DAILY_STEP_MINUTES.lesson },
    ...(guidedCount > 0
      ? [{ kind: "guided" as const, title: `Guided practice: ${focusLabel}`, minutes: DAILY_STEP_MINUTES.guided }]
      : []),
    ...(timedAvailable > 0
      ? [{ kind: "timed" as const, title: `Timed check: ${focusLabel}`, minutes: DAILY_STEP_MINUTES.timed }]
      : []),
    { kind: "writing_lesson", title: `Writing skill: ${writingLesson.title}`, minutes: DAILY_STEP_MINUTES.writing_lesson },
    ...(prompt ? [{ kind: "writing" as const, title: `Plan and write (${genre})`, minutes: DAILY_STEP_MINUTES.writing }] : []),
    { kind: "summary", title: "How today went and tomorrow's plan", minutes: DAILY_STEP_MINUTES.summary },
  ];

  return {
    version: 1,
    date,
    day,
    week,
    cycleDay,
    daysToExam: daysBetween(date, SCHOLARSHIP_TARGET.examDate),
    focusSubject,
    focusLabel,
    objectives,
    personalisationNotes: notes,
    lessonId: lesson.id,
    revision: { questionIds: revisionIds, source: revisionSource },
    guided: { poolIds: guidedPoolOrdered.map((q) => q.id), count: guidedCount, startLevel },
    timed: { poolIds: timedPool.map((q) => q.id), count: timedAvailable, minutes: DAILY_STEP_MINUTES.timed },
    writing: {
      genre,
      lessonId: writingLesson.id,
      promptId: prompt?.id ?? null,
      planMinutes: WRITING_PLAN_MINUTES,
      writeMinutes: WRITING_WRITE_MINUTES,
    },
    steps,
  };
}

const TOPIC_PREFIXES: Readonly<Record<string, string>> = { rc: "", nr: "", vr: "", maths: "" };

/** Bank topics such as "rc factual inference" read as "Factual inference". */
export function friendlyTopic(topic: string): string {
  const words = topic.trim().split(/\s+/);
  const rest = words.length > 1 && words[0]!.toLowerCase() in TOPIC_PREFIXES ? words.slice(1) : words;
  const text = rest.join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function focusForDay(day: number, weakest: DailySubject = "numeracy"): DailySubject {
  const rotation = FOCUS_ROTATION[cycleDayOf(day) - 1]!;
  return rotation === "weakest" ? weakest : rotation;
}

export const WRITING_PLAN_PROMPTS: Readonly<Record<WritingGenre, readonly { id: string; label: string; hint: string }[]>> = {
  narrative: [
    { id: "character", label: "Character and goal", hint: "Who is it about, and what do they want?" },
    { id: "problem", label: "Problem or temptation", hint: "What gets in the way?" },
    { id: "turning_point", label: "Turning point", hint: "The moment they choose. Show it with actions and dialogue." },
    { id: "ending", label: "Ending", hint: "What changes because of the choice?" },
  ],
  persuasive: [
    { id: "position", label: "My position", hint: "One clear sentence: what do you want the reader to agree with?" },
    { id: "reason_1", label: "Reason 1 and an example", hint: "A concrete example, not an invented statistic." },
    { id: "reason_2", label: "Reason 2 and an example", hint: "A different reason, not the first one again." },
    { id: "counter", label: "The other side, answered", hint: "Admit one fair point against you, then answer it." },
  ],
  descriptive: [
    { id: "viewpoint", label: "Where I am standing", hint: "One fixed viewpoint keeps the description steady." },
    { id: "senses", label: "Three senses", hint: "Sound, light, touch or smell. Specific, not just adjectives." },
    { id: "change", label: "What changes", hint: "Something arrives, moves or shifts to give the piece shape." },
    { id: "ending", label: "Final image", hint: "End on one clear picture." },
  ],
  expository: [
    { id: "main_idea", label: "Main idea", hint: "What should the reader understand by the end?" },
    { id: "point_1", label: "Point 1 and example", hint: "Explain, then give an example." },
    { id: "point_2", label: "Point 2 and example", hint: "A new point with its own example." },
    { id: "conclusion", label: "Conclusion", hint: "Sum up without repeating word for word." },
  ],
};

export interface WritingCheck {
  readonly id: string;
  readonly ok: boolean;
  readonly message: string;
}

export interface WritingAnalysis {
  readonly words: number;
  readonly paragraphs: number;
  readonly sentences: number;
  readonly averageSentenceLength: number;
  readonly checks: readonly WritingCheck[];
}

const OVERUSED = ["very", "really", "nice", "good", "bad", "said", "got", "things", "stuff", "suddenly"];

/**
 * Automatic checks a computer can make honestly: length, paragraphing, sentence shape, repetition and
 * basic punctuation. They are prompts for editing, not a mark; the rubric marking is done by a person.
 */
export function analyseWriting(text: string, genre: WritingGenre): WritingAnalysis {
  const trimmed = text.trim();
  const wordList = trimmed.match(/[A-Za-z][A-Za-z'’-]*/g) ?? [];
  const words = wordList.length;
  const paragraphs = trimmed ? trimmed.split(/\n\s*\n|\n(?=\s{2,}|\t)/).filter((p) => p.trim()).length : 0;
  const sentenceList = trimmed.split(/(?<=[.!?])\s+/).filter((s) => /[A-Za-z]/.test(s));
  const sentences = sentenceList.length;
  const lengths = sentenceList.map((s) => (s.match(/[A-Za-z][A-Za-z'’-]*/g) ?? []).length);
  const averageSentenceLength = sentences ? Math.round(lengths.reduce((a, b) => a + b, 0) / sentences) : 0;
  const longest = lengths.length ? Math.max(...lengths) : 0;
  const shortest = lengths.length ? Math.min(...lengths) : 0;

  const starters = new Map<string, number>();
  for (const s of sentenceList) {
    const first = s.trim().match(/^[^A-Za-z]*([A-Za-z']+)/)?.[1]?.toLowerCase();
    if (first) starters.set(first, (starters.get(first) ?? 0) + 1);
  }
  const repeatedStarters = [...starters.entries()].filter(([, n]) => n >= 3).map(([w]) => w);
  const counts = new Map<string, number>();
  for (const w of wordList) counts.set(w.toLowerCase(), (counts.get(w.toLowerCase()) ?? 0) + 1);
  const overused = OVERUSED.filter((w) => (counts.get(w) ?? 0) >= 3);
  const lowerStarts = sentenceList.filter((s) => /^[^A-Za-z]*[a-z]/.test(s.trim())).length;
  const lowercaseI = (trimmed.match(/\bi\b/g) ?? []).length;
  const hasDialogue = /["“”]/.test(trimmed);

  const checks: WritingCheck[] = [
    words >= 250
      ? { id: "length", ok: true, message: `${words} words: a full response for ${WRITING_WRITE_MINUTES} minutes.` }
      : {
          id: "length",
          ok: false,
          message: `${words} words. Aim for about 250–400 in ${WRITING_WRITE_MINUTES} minutes; plan quickly so more time goes on writing.`,
        },
    paragraphs >= 3
      ? { id: "paragraphs", ok: true, message: `${paragraphs} paragraphs: the structure is easy to follow.` }
      : {
          id: "paragraphs",
          ok: false,
          message: `${paragraphs} paragraph${paragraphs === 1 ? "" : "s"}. Use at least 3 (opening, middle, ending), with a blank line between them.`,
        },
    longest - shortest >= 8 && sentences >= 4
      ? { id: "variety", ok: true, message: "Good mix of short and long sentences." }
      : {
          id: "variety",
          ok: false,
          message: "Vary sentence length: add one short, punchy sentence and one longer sentence joined with because, although or when.",
        },
    longest > 40
      ? { id: "run_on", ok: false, message: `One sentence runs to ${longest} words. Split it so the reader can follow.` }
      : { id: "run_on", ok: true, message: "No run-on sentences." },
    repeatedStarters.length === 0
      ? { id: "starters", ok: true, message: "Sentence openings are varied." }
      : {
          id: "starters",
          ok: false,
          message: `Several sentences start with "${repeatedStarters.join('", "')}". Try starting with an action, a time or a place.`,
        },
    overused.length === 0
      ? { id: "vocabulary", ok: true, message: "No over-used everyday words." }
      : {
          id: "vocabulary",
          ok: false,
          message: `"${overused.join('", "')}" appear${overused.length === 1 ? "s" : ""} often. Swap some for more exact words.`,
        },
    lowerStarts === 0 && lowercaseI === 0
      ? { id: "capitals", ok: true, message: "Sentences start with capital letters." }
      : {
          id: "capitals",
          ok: false,
          message: `Check capital letters${lowercaseI ? ` (write "I", not "i")` : ""}${lowerStarts ? `: ${lowerStarts} sentence(s) start with a small letter` : ""}.`,
        },
  ];
  if (genre === "narrative") {
    checks.push(
      hasDialogue
        ? { id: "dialogue", ok: true, message: "Dialogue brings the characters to life. Check the speech marks and commas." }
        : { id: "dialogue", ok: false, message: "Try one or two lines of dialogue at the turning point to show the choice." },
    );
  }
  return { words, paragraphs, sentences, averageSentenceLength, checks };
}

export interface StepResult {
  readonly correct: number;
  readonly total: number;
  readonly missedTopics: readonly string[];
}

export interface DailyRecommendations {
  readonly headline: string;
  readonly strengths: readonly string[];
  readonly workOn: readonly string[];
  readonly tomorrow: { readonly day: number; readonly focusLabel: string; readonly note: string };
}

export function buildRecommendations(input: {
  readonly plan: DailyPlan;
  readonly revision: StepResult | null;
  readonly guided: StepResult | null;
  readonly timed: StepResult | null;
  readonly writingWords: number | null;
  readonly writingChecksToImprove: readonly string[];
  readonly weakestSubject?: DailySubject;
}): DailyRecommendations {
  const { plan, guided, timed, revision } = input;
  const pct = (r: StepResult | null) => (r && r.total > 0 ? Math.round((100 * r.correct) / r.total) : null);
  const g = pct(guided);
  const t = pct(timed);
  const strengths: string[] = [];
  const workOn: string[] = [];
  if (revision && revision.total > 0) {
    if (revision.correct === revision.total) strengths.push("Every revision question right this time: those mistakes are fixed.");
    else workOn.push(`${revision.total - revision.correct} revision question(s) still need another look.`);
  }
  if (g !== null) {
    if (g >= 80) strengths.push(`Guided ${plan.focusLabel}: ${guided!.correct}/${guided!.total}, ready for harder questions.`);
    else workOn.push(`Guided ${plan.focusLabel}: ${guided!.correct}/${guided!.total}. Re-read the worked solutions for the ones you missed.`);
  }
  if (t !== null) {
    if (t >= 75) strengths.push(`Timed check ${timed!.correct}/${timed!.total}: accurate under time pressure.`);
    else workOn.push(`Timed check ${timed!.correct}/${timed!.total}: slow down on the first read and check each option against the question.`);
  }
  const missed = [...new Set([...(guided?.missedTopics ?? []), ...(timed?.missedTopics ?? [])].map(friendlyTopic))];
  if (missed.length > 0) workOn.push(`Topics to revisit: ${missed.slice(0, 3).join(", ")}.`);
  if (input.writingWords !== null) {
    if (input.writingChecksToImprove.length === 0) strengths.push(`Writing: ${input.writingWords} words with clean structure.`);
    else workOn.push(`Writing: ${input.writingChecksToImprove.slice(0, 2).join(" ")}`);
  }
  const nextDay = plan.day + 1;
  const nextFocus = focusForDay(nextDay, input.weakestSubject);
  const headline =
    g !== null && t !== null && g >= 80 && t >= 75
      ? "Excellent work today."
      : g !== null || t !== null
        ? "Good effort today. Every mistake you corrected makes the exam easier."
        : "Session complete.";
  return {
    headline,
    strengths,
    workOn,
    tomorrow: {
      day: nextDay,
      focusLabel: SUBJECT_LABELS[nextFocus],
      note:
        missed.length > 0
          ? `Tomorrow starts by fixing today's mistakes on ${missed.slice(0, 2).join(" and ")}, then moves on to ${SUBJECT_LABELS[nextFocus]}.`
          : `Tomorrow focuses on ${SUBJECT_LABELS[nextFocus]}, with writing again.`,
    },
  };
}
