/**
 * Vihaan's guided 60-minute daily learning session: pure planning, adaptive-difficulty and feedback
 * logic. The page builds a plan from the verified bank, his recorded outcomes and the learning history he
 * brought from earlier tutoring; the client runs it one step at a time. No answer data is needed here:
 * questions are selected on metadata only, so the same functions run on answer-free candidate questions.
 */
import { z } from "zod";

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
  /** The recorded steps the day's plan contained (sent with every saved step). */
  readonly planned?: readonly DailyRecordedStep[];
  readonly lessonId?: string;
  /** The day's plan as it was when the step was saved: the same questions on any device. */
  readonly plan?: DailyPlan;
}

export interface ResolvedDay {
  readonly day: number;
  /** True when this day already has saved steps (today's, or an earlier unfinished one). */
  readonly continuing: boolean;
  /** True when every planned step of this day is saved: the session is finished, not just started. */
  readonly complete: boolean;
  /** The day started on an earlier date and is being finished now. */
  readonly resumedFromEarlier: boolean;
  readonly stepsDone: readonly DailyRecordedStep[];
  readonly storedPlan: DailyPlan | null;
  readonly lessonsTaught: readonly string[];
}

/**
 * Which day today's session is. A day only advances when it is COMPLETE: every step its plan contained
 * has been saved. Saving a single step does not move him on; an unfinished day, from today or an earlier
 * date, is picked up where it was left. Days are counted by sessions done, so a rest day never skips one.
 * Days finished in earlier tutoring count as complete.
 */
export function resolveDailyDay(input: {
  readonly historyLastDay: number;
  readonly portalRecords: readonly PortalDailyRecord[];
  readonly today: string;
}): ResolvedDay {
  const byDay = new Map<number, PortalDailyRecord[]>();
  for (const r of input.portalRecords) {
    if (r.day <= input.historyLastDay) continue;
    byDay.set(r.day, [...(byDay.get(r.day) ?? []), r]);
  }
  const summarise = (day: number) => {
    const records = byDay.get(day) ?? [];
    const steps = [...new Set(records.map((r) => r.step))];
    const planned = new Set(records.flatMap((r) => r.planned ?? []));
    // A day is complete only if its plan is known and every planned step is saved.
    const complete = planned.size > 0 && [...planned].every((p) => steps.includes(p));
    const withPlan = [...records].reverse().find((r) => r.plan);
    return {
      day,
      steps,
      complete,
      storedPlan: withPlan?.plan ?? null,
      lastDate: records.reduce((latest, r) => (r.date > latest ? r.date : latest), ""),
      lessons: [...new Set(records.flatMap((r) => (r.lessonId ? [r.lessonId] : [])))],
    };
  };
  const summaries = [...byDay.keys()].map(summarise);
  const lessonsTaught = [...new Set(summaries.flatMap((x) => x.lessons))];
  const touchedToday = summaries.filter((x) => x.lastDate === input.today).sort((a, b) => b.day - a.day)[0];
  const unfinished = summaries.filter((x) => !x.complete).sort((a, b) => b.day - a.day)[0];
  const chosen = touchedToday ?? unfinished;
  if (chosen) {
    return {
      day: chosen.day,
      continuing: true,
      complete: chosen.complete,
      resumedFromEarlier: !touchedToday && chosen.lastDate < input.today,
      stepsDone: chosen.steps,
      storedPlan: chosen.storedPlan,
      lessonsTaught,
    };
  }
  const lastComplete = Math.max(input.historyLastDay, ...summaries.map((x) => x.day), 0);
  return {
    day: lastComplete + 1,
    continuing: false,
    complete: false,
    resumedFromEarlier: false,
    stepsDone: [],
    storedPlan: null,
    lessonsTaught,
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
  /** Why today's subject was chosen, in plain language. */
  readonly focusReason: string;
  readonly objectives: readonly string[];
  readonly personalisationNotes: readonly string[];
  readonly lessonId: string;
  readonly revision: {
    readonly questionIds: readonly string[];
    readonly source: "mistakes" | "earlier_weaknesses" | "warm_up" | "mixed";
    /** Why each revision question was chosen, shown beside it. */
    readonly reasons: Readonly<Record<string, string>>;
  };
  readonly guided: { readonly poolIds: readonly string[]; readonly count: number; readonly startLevel: Difficulty };
  readonly timed: { readonly poolIds: readonly string[]; readonly count: number; readonly minutes: number };
  readonly writing: {
    readonly genre: WritingGenre;
    readonly lessonId: string;
    readonly promptId: string | null;
    readonly planMinutes: number;
    readonly writeMinutes: number;
    /** Writing weaknesses from earlier marking that today's task works on. */
    readonly focusThemes: readonly string[];
    /** His most recent marks in this genre, in the rubric they were marked with. */
    readonly lastMarks: string | null;
  };
  /** How much of the bank is left unseen, and how many of today's questions are repeats. */
  readonly bank: { readonly recycled: number; readonly unseenBySubject: Readonly<Partial<Record<DailySubject, number>>> };
  readonly tomorrow: { readonly day: number; readonly focusSubject: DailySubject; readonly focusLabel: string; readonly reason: string };
  /** The recorded steps this day contains: it is complete once every one of them is saved. */
  readonly planned: readonly DailyRecordedStep[];
  readonly steps: readonly DailyStepOutline[];
}

const planStepSchema = z.object({
  kind: z.enum(["welcome", "revision", "lesson", "guided", "timed", "writing_lesson", "writing", "summary"]),
  title: z.string().max(300),
  minutes: z.number().int().min(0).max(120),
});
const idList = z.array(z.string().min(1).max(120)).max(200);
/** Validates a plan read back from a saved step (never trusted blindly: it came from the browser). */
export const dailyPlanSchema = z.object({
  version: z.literal(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  day: z.number().int().min(1).max(999),
  week: z.number().int().min(1),
  cycleDay: z.number().int().min(1).max(SESSIONS_PER_WEEK),
  daysToExam: z.number().int(),
  focusSubject: z.enum(["numeracy", "numerical_reasoning", "verbal_reasoning", "reading", "writing"]),
  focusLabel: z.string().max(100),
  focusReason: z.string().max(600),
  objectives: z.array(z.string().max(400)).max(10),
  personalisationNotes: z.array(z.string().max(600)).max(10),
  lessonId: z.string().max(120),
  revision: z.object({
    questionIds: idList,
    source: z.enum(["mistakes", "earlier_weaknesses", "warm_up", "mixed"]),
    reasons: z.record(z.string(), z.string().max(200)),
  }),
  guided: z.object({ poolIds: idList, count: z.number().int().min(0).max(30), startLevel: z.enum(["easy", "medium", "challenging"]) }),
  timed: z.object({ poolIds: idList, count: z.number().int().min(0).max(30), minutes: z.number().int().min(1).max(60) }),
  writing: z.object({
    genre: z.enum(["narrative", "persuasive", "descriptive", "expository"]),
    lessonId: z.string().max(120),
    promptId: z.string().max(120).nullable(),
    planMinutes: z.number().int().min(1).max(30),
    writeMinutes: z.number().int().min(1).max(60),
    focusThemes: z.array(z.string().max(200)).max(10),
    lastMarks: z.string().max(400).nullable(),
  }),
  bank: z.object({
    recycled: z.number().int().min(0),
    unseenBySubject: z.record(z.string(), z.number().int().min(0)),
  }),
  tomorrow: z.object({
    day: z.number().int().min(2),
    focusSubject: z.enum(["numeracy", "numerical_reasoning", "verbal_reasoning", "reading", "writing"]),
    focusLabel: z.string().max(100),
    reason: z.string().max(600),
  }),
  planned: z.array(z.enum(DAILY_RECORDED_STEPS)).max(4),
  steps: z.array(planStepSchema).max(12),
});

/** One reported or observed weakness, weighted by how recent and how repeated it is. */
export interface WeaknessItem {
  readonly subject: DailySubject;
  readonly skill?: string;
  /** The topic in the words the tutoring (or the bank) used. */
  readonly topic?: string;
  readonly weight: number;
  readonly source: "history" | "portal";
}

/** Keywords that find bank questions for a reported topic that has no bank skill of its own. */
const TOPIC_KEYWORDS: Readonly<Record<string, readonly string[]>> = {
  averages: ["average", "mean"],
  ratios: ["ratio"],
};

function normTopic(t: string | undefined): string {
  return (t ?? "").trim().toLowerCase();
}

/**
 * Everything known to be hard for him: weaknesses reported by earlier tutoring (the latest day counts
 * double; one reported in more than one sitting gets extra weight) and questions he last answered wrong
 * here. The plan prioritises these over the fixed weekly rotation.
 */
export function collectWeaknesses(
  history: HistorySignals,
  outcomes: readonly RecordedOutcome[],
  metaById: ReadonlyMap<string, PracticeSelectable>,
): WeaknessItem[] {
  const items: WeaknessItem[] = [];
  const seenCount = new Map<string, number>();
  for (const w of history.weaknesses) {
    const key = `${w.subject}|${normTopic(w.topic) || w.skill || ""}`;
    const n = seenCount.get(key) ?? 0;
    seenCount.set(key, n + 1);
    const recency = w.day >= history.lastCompletedDay ? 2 : 1;
    items.push({ subject: w.subject, skill: w.skill, topic: w.topic, weight: recency + (n > 0 ? 1 : 0), source: "history" });
  }
  const last = new Map<string, RecordedOutcome>();
  for (const o of [...outcomes].sort((a, b) => a.submittedAt.localeCompare(b.submittedAt))) {
    if (o.status !== "unanswered") last.set(o.questionId, o);
  }
  for (const o of last.values()) {
    const q = metaById.get(o.questionId);
    if (o.status !== "incorrect" || !q || o.subject === "writing") continue;
    items.push({
      subject: o.subject as DailySubject,
      skill: q.metadata.skill,
      topic: q.metadata.topic,
      weight: 1.5,
      source: "portal",
    });
  }
  return items;
}

export function chooseFocus(input: {
  readonly weaknesses: readonly WeaknessItem[];
  readonly standings: readonly SubjectStanding[];
  readonly rotationDefault: DailySubject;
  readonly previousFocus?: DailySubject;
}): { readonly subject: DailySubject; readonly reason: string } {
  const weights = new Map<DailySubject, number>(OBJECTIVE_SUBJECTS.map((s) => [s, 0]));
  for (const w of input.weaknesses) weights.set(w.subject, (weights.get(w.subject) ?? 0) + w.weight);
  for (const st of input.standings) {
    if (st.accuracy !== null && st.total >= 4) {
      weights.set(st.subject, (weights.get(st.subject) ?? 0) + (100 - st.accuracy) / 50);
    }
  }
  const ranked = [...OBJECTIVE_SUBJECTS].sort(
    (a, b) =>
      (weights.get(b) ?? 0) - (weights.get(a) ?? 0) ||
      Number(b === input.rotationDefault) - Number(a === input.rotationDefault),
  );
  const top = ranked[0]!;
  if ((weights.get(top) ?? 0) <= 0) {
    return { subject: input.rotationDefault, reason: `Next in your weekly rotation: ${SUBJECT_LABELS[input.rotationDefault]}.` };
  }
  let subject = top;
  const second = ranked[1]!;
  // Variety: not the same subject two sessions running unless it is clearly the biggest gap.
  if (input.previousFocus === top && (weights.get(second) ?? 0) >= 0.6 * (weights.get(top) ?? 0)) subject = second;
  const topics = [
    ...new Set(
      input.weaknesses
        .filter((w) => w.subject === subject && w.topic)
        .sort((a, b) => b.weight - a.weight)
        .map((w) => normTopic(w.topic)),
    ),
  ].slice(0, 3);
  return {
    subject,
    reason:
      topics.length > 0
        ? `${SUBJECT_LABELS[subject]}: ${topics.join(", ")} ${topics.length === 1 ? "is" : "are"} still on your list from recent sessions.`
        : `${SUBJECT_LABELS[subject]} has the lowest results so far.`,
  };
}

const THEME_KEYS: Readonly<Record<string, readonly string[]>> = {
  "lesson-writing-counterargument": ["counterargument", "counter-argument", "underdeveloped argument", "rebuttal"],
  "lesson-writing-formal-register": ["informal", "formal", "tone"],
  "lesson-writing-sentences": ["sentence construction", "repetitive", "sentence opening", "run-on"],
  "lesson-writing-paragraphs": ["paragraph", "organisation", "structure"],
  "lesson-writing-punctuation": ["punctuation", "grammar"],
};

function themeWeights(history: HistorySignals): Map<string, number> {
  const weights = new Map<string, number>();
  for (const w of history.writing) {
    const recency = w.day >= history.lastCompletedDay ? 2 : 1;
    for (const theme of w.weaknesses) {
      const t = normTopic(theme);
      weights.set(t, (weights.get(t) ?? 0) + recency);
    }
  }
  return weights;
}

function writingLessonFor(
  history: HistorySignals,
  genre: WritingGenre,
  lessons: readonly VihaanConceptLesson[],
  taught: ReadonlySet<string>,
): { lesson: VihaanConceptLesson; themes: string[] } {
  const weights = themeWeights(history);
  const writingLessons = lessons.filter((l) => l.subject === "writing");
  const scored = writingLessons.map((lesson) => {
    const keys = THEME_KEYS[lesson.id] ?? [];
    let score = 0;
    const themes: string[] = [];
    for (const [theme, w] of weights) {
      if (keys.some((k) => theme.includes(k))) {
        score += w;
        themes.push(theme);
      }
    }
    // Counterarguments only make sense in persuasive writing; the genre lessons are the safe default.
    if (lesson.id === "lesson-writing-counterargument" && genre !== "persuasive") score = 0;
    return { lesson, score: taught.has(lesson.id) ? score * 0.35 : score, themes };
  });
  const best = [...scored].sort((a, b) => b.score - a.score)[0];
  if (best && best.score > 0) return { lesson: best.lesson, themes: best.themes };
  const fallbackId =
    genre === "narrative" ? "lesson-writing-narrative" : genre === "persuasive" ? "lesson-writing-persuasive" : "lesson-writing-craft";
  return { lesson: writingLessons.find((l) => l.id === fallbackId) ?? writingLessons[0]!, themes: [] };
}

function describeLastMarks(history: HistorySignals, genre: WritingGenre): string | null {
  const marked = history.writing.filter((w) => w.genre === genre);
  const last = marked[marked.length - 1];
  if (!last) return null;
  const lowest = [...last.rubric.criteria].sort((a, b) => a.score / a.max - b.score / b.max)[0]!;
  return `Last ${genre} piece (Day ${last.day}): ${last.total}/${last.max}. Lowest: ${lowest.label} ${lowest.score}/${lowest.max}.`;
}

/** Genre for today's writing: the genre marked lowest so far, unless it was just written. */
function chooseGenre(history: HistorySignals, cycleDay: number, previous?: WritingGenre): WritingGenre {
  const byGenre = new Map<WritingGenre, number[]>();
  for (const w of history.writing) {
    if (!w.genre) continue;
    byGenre.set(w.genre, [...(byGenre.get(w.genre) ?? []), w.total / w.max]);
  }
  const weakest = [...byGenre.entries()]
    .map(([g, scores]) => [g, scores.reduce((a, b) => a + b, 0) / scores.length] as const)
    .sort((a, b) => a[1] - b[1])[0];
  const fallback = GENRE_ROTATION[cycleDay - 1]!;
  const wanted = weakest && weakest[1] < 0.7 ? weakest[0] : fallback;
  if (wanted !== previous) return wanted;
  return GENRE_ROTATION.find((g) => g !== previous) ?? wanted;
}

export function buildDailyPlan<Q extends PracticeSelectable & { readonly prompt?: string }>(input: {
  readonly bank: readonly Q[];
  readonly outcomes: readonly RecordedOutcome[];
  readonly history: HistorySignals;
  readonly day: number;
  readonly date: string;
  readonly seed: string;
  readonly lessons?: readonly VihaanConceptLesson[];
  /** Lesson ids taught on earlier days, so the same lesson is not repeated while others fit. */
  readonly lessonsTaught?: readonly string[];
  readonly previousFocus?: DailySubject;
  readonly previousWritingGenre?: WritingGenre;
}): DailyPlan {
  const { bank, outcomes, history, day, date } = input;
  const lessons = input.lessons ?? VIHAAN_CONCEPT_LESSONS;
  const taught = new Set(input.lessonsTaught ?? []);
  const random = seededRandom(`${input.seed}:${date}:${day}`);
  const week = weekOf(day);
  const cycleDay = cycleDayOf(day);
  const standings = subjectStandings(outcomes, history);
  const usable = bank.filter(
    (q) => q.status === "published" && q.id.startsWith("vihaan-") && !isReservedMockExamQuestion(q.id),
  );
  const byId = new Map(usable.map((q) => [q.id, q]));

  // What he has already seen, and how he did the last time.
  const lastOutcome = new Map<string, RecordedOutcome>();
  for (const o of [...outcomes].sort((a, b) => a.submittedAt.localeCompare(b.submittedAt))) {
    if (o.status !== "unanswered") lastOutcome.set(o.questionId, o);
  }
  /** 0 = never seen, 1 = last answered wrong, 2 = last answered right. Lower is served first. */
  const tierOf = (q: Q) => {
    const o = lastOutcome.get(q.id);
    return !o ? 0 : o.status === "incorrect" ? 1 : 2;
  };
  const seenAt = (q: Q) => lastOutcome.get(q.id)?.submittedAt ?? "";
  /** Never-seen first (shuffled), then repeats: ones he got wrong, then the longest ago. */
  const serveOrder = (qs: readonly Q[], preferred?: (q: Q) => boolean): Q[] =>
    shuffled(qs, random).sort(
      (a, b) =>
        tierOf(a) - tierOf(b) ||
        Number(preferred?.(b) ?? false) - Number(preferred?.(a) ?? false) ||
        (tierOf(a) > 0 ? seenAt(a).localeCompare(seenAt(b)) : 0),
    );

  const weaknesses = collectWeaknesses(history, outcomes, byId);
  const rotationRaw = FOCUS_ROTATION[cycleDay - 1]!;
  const weakestByAccuracy = [...standings].filter((s) => s.accuracy !== null).sort((a, b) => a.accuracy! - b.accuracy!)[0]?.subject;
  const rotationDefault: DailySubject = rotationRaw === "weakest" ? (weakestByAccuracy ?? "numeracy") : rotationRaw;
  const focus = chooseFocus({ weaknesses, standings, rotationDefault, previousFocus: input.previousFocus });
  const focusSubject = focus.subject;
  const focusLabel = SUBJECT_LABELS[focusSubject];
  const focusStanding = standings.find((s) => s.subject === focusSubject);
  const startLevel = startingLevel(focusStanding?.accuracy ?? null);

  const questionsSeen = new Set(lastOutcome.keys());
  const mistakes = [...lastOutcome.values()]
    .filter((o) => o.status === "incorrect" && byId.has(o.questionId) && o.subject !== "writing")
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));

  // Concept lesson: matched to his weaknesses in this subject; one not taught recently where possible.
  const subjectLessons = lessons.filter((l) => l.subject === focusSubject);
  const focusWeaknesses = weaknesses.filter((w) => w.subject === focusSubject);
  const lessonScore = (l: VihaanConceptLesson) => {
    let score = 0;
    for (const w of focusWeaknesses) {
      if (w.skill && l.skillId === w.skill) score += w.weight * 0.5;
      const t = normTopic(w.topic);
      if (t && (l.topicKeys ?? []).some((k) => t.includes(k) || k.includes(t))) score += w.weight;
    }
    return score - (taught.has(l.id) ? 1.5 : 0);
  };
  const lesson =
    [...subjectLessons].sort((a, b) => lessonScore(b) - lessonScore(a))[0] ??
    subjectLessons[(week - 1) % Math.max(1, subjectLessons.length)]!;

  // Revision warm-up (4 questions): a couple of his latest mistakes, then each reported weakness outside
  // today's subject in turn, then any remaining mistakes, then a mixed warm-up.
  const used = new Set<string>();
  const revisionIds: string[] = [];
  const reasons: Record<string, string> = {};
  const add = (q: Q | undefined, reason: string, kind: "mistake" | "weakness" | "warm_up") => {
    if (!q || used.has(q.id) || revisionIds.length >= 4) return false;
    used.add(q.id);
    revisionIds.push(q.id);
    reasons[q.id] = reason;
    counts[kind] += 1;
    return true;
  };
  const counts = { mistake: 0, weakness: 0, warm_up: 0 };
  const label = (t: string | undefined, fallback: string) => (t ? friendlyTopic(t) : fallback);
  for (const m of mistakes.slice(0, 2)) add(byId.get(m.questionId), `You missed this before: ${label(m.topic, "review")}`, "mistake");

  const distinctWeak = [...new Map(
    weaknesses
      .filter((w) => w.subject !== focusSubject && w.subject !== "writing" && w.source === "history")
      .sort((a, b) => b.weight - a.weight)
      .map((w) => [`${w.subject}|${normTopic(w.topic) || w.skill}`, w] as const),
  ).values()];
  for (const w of distinctWeak) {
    if (revisionIds.length >= 4) break;
    const keywords = TOPIC_KEYWORDS[normTopic(w.topic)] ?? [];
    const inSubject = usable.filter(
      (q) => q.metadata.subject === w.subject && !used.has(q.id) && difficultyOf(q) !== "challenging",
    );
    const matched = inSubject.filter(
      (q) =>
        (w.skill && q.metadata.skill === w.skill) ||
        (keywords.length > 0 && keywords.some((k) => (q.prompt ?? "").toLowerCase().includes(k))),
    );
    const pick = serveOrder(matched.length > 0 ? matched : inSubject.filter((q) => difficultyOf(q) === "medium"))[0];
    add(pick, `Reported as hard: ${label(w.topic, SUBJECT_LABELS[w.subject])}`, "weakness");
  }
  for (const m of mistakes.slice(2)) add(byId.get(m.questionId), `You missed this before: ${label(m.topic, "review")}`, "mistake");
  const warmOrder = shuffled(OBJECTIVE_SUBJECTS.filter((s) => s !== focusSubject), random);
  for (const subject of [...warmOrder, ...warmOrder]) {
    if (revisionIds.length >= 4) break;
    const pick = serveOrder(usable.filter((q) => q.metadata.subject === subject && !used.has(q.id) && difficultyOf(q) === "medium"))[0];
    add(pick, `Warm-up: ${SUBJECT_LABELS[subject]}`, "warm_up");
  }
  const revisionSource: DailyPlan["revision"]["source"] =
    revisionIds.length === 0
      ? "warm_up"
      : counts.mistake === revisionIds.length
        ? "mistakes"
        : counts.weakness === revisionIds.length
          ? "earlier_weaknesses"
          : counts.warm_up === revisionIds.length
            ? "warm_up"
            : "mixed";

  // Guided and timed pools: never-seen questions first. When a subject runs out, repeats come back in
  // the order he most needs them (wrong before right, longest ago first), so the session never stalls.
  const subjectPool = usable.filter((q) => q.metadata.subject === focusSubject && !used.has(q.id));
  const lessonSkill = lesson.skillId;
  const ordered = serveOrder(subjectPool, (q) => Boolean(lessonSkill) && q.metadata.skill === lessonSkill);
  const guidedPool: Q[] = [];
  for (const level of LEVELS) guidedPool.push(...ordered.filter((q) => difficultyOf(q) === level).slice(0, 6));
  const guidedOrdered = ordered.filter((q) => guidedPool.includes(q));
  guidedOrdered.forEach((q) => used.add(q.id));
  const timedPool = ordered.filter((q) => !used.has(q.id)).slice(0, 24);
  const timedCount = focusSubject === "reading" ? 6 : 8;

  const guidedCount = Math.min(6, guidedOrdered.length);
  const timedAvailable = Math.min(timedCount, timedPool.length);
  const served = [...revisionIds, ...guidedOrdered.slice(0, Math.max(guidedCount, 6)).map((q) => q.id), ...timedPool.slice(0, timedAvailable).map((q) => q.id)];
  const recycled = served.filter((id) => questionsSeen.has(id) && !mistakes.some((m) => m.questionId === id)).length;
  const unseenBySubject: Partial<Record<DailySubject, number>> = {};
  for (const subject of OBJECTIVE_SUBJECTS) {
    unseenBySubject[subject] = usable.filter((q) => q.metadata.subject === subject && !questionsSeen.has(q.id)).length;
  }

  // Writing: the genre marked lowest so far, with the lesson for his most repeated writing weakness.
  const genre = chooseGenre(history, cycleDay, input.previousWritingGenre);
  const written = new Map<string, string>();
  for (const o of outcomes) if (o.subject === "writing") written.set(o.questionId, o.submittedAt);
  const prompts = usable.filter((q) => q.metadata.subject === "writing");
  const genrePrompts = prompts.filter((q) => writingGenreOf(q.metadata.topic) === genre);
  const preferredLevel: Difficulty = week <= 2 ? "medium" : "challenging";
  const promptOrder = (qs: readonly Q[]) =>
    shuffled(qs, random).sort((a, b) => (written.get(a.id) ?? "").localeCompare(written.get(b.id) ?? ""));
  const prompt =
    promptOrder(genrePrompts.filter((q) => difficultyOf(q) === preferredLevel))[0] ??
    promptOrder(genrePrompts)[0] ??
    promptOrder(prompts)[0] ??
    null;
  const writingChoice = writingLessonFor(history, genre, lessons, taught);
  const writingLesson = writingChoice.lesson;
  const focusThemes = writingChoice.themes.map(friendlyTopic);

  const objectives = [
    revisionIds.length > 0
      ? counts.mistake + counts.weakness > 0
        ? `Revise ${counts.mistake + counts.weakness} things you found hard before${counts.warm_up > 0 ? `, plus ${counts.warm_up} warm-up` : ""}`
        : `Warm up with ${revisionIds.length} mixed questions`
      : null,
    `Learn: ${lesson.title}`,
    `Practise ${focusLabel} one question at a time, starting at ${startLevel} level`,
    timedAvailable > 0
      ? `Show what you can do alone: ${timedAvailable} timed questions in ${DAILY_STEP_MINUTES.timed} minutes`
      : null,
    `Write a ${genre} piece${focusThemes.length > 0 ? ` working on ${focusThemes.slice(0, 2).join(" and ").toLowerCase()}` : ""}: plan for ${WRITING_PLAN_MINUTES} minutes, then write and edit for ${WRITING_WRITE_MINUTES}`,
  ].filter((o): o is string => o !== null);

  const notes: string[] = [`Why ${focusLabel} today: ${focus.reason}`];
  if (history.daysAwaitingResults.length > 0) {
    notes.push(
      `Day${history.daysAwaitingResults.length > 1 ? "s" : ""} ${history.daysAwaitingResults.join(", ")} had no results to add, so they do not shape today's plan.`,
    );
  }
  if (focusStanding?.accuracy !== null && focusStanding?.accuracy !== undefined) {
    notes.push(`${focusLabel} so far: ${focusStanding.correct}/${focusStanding.total} correct (${focusStanding.accuracy}%).`);
  } else {
    notes.push(`No ${focusLabel} results recorded yet, so guided practice starts at ${startLevel} level and adjusts as you go.`);
  }
  const lastMarks = describeLastMarks(history, genre);
  if (lastMarks) notes.push(lastMarks);
  if (recycled > 0) notes.push(`${recycled} of today's questions are repeats, because you have seen most of the ${focusLabel} bank. They come back in the order you most need them.`);

  // Tomorrow, from the same rules (today's subject is not repeated unless it is clearly the biggest gap).
  const tomorrowRotationRaw = FOCUS_ROTATION[cycleDayOf(day + 1) - 1]!;
  const tomorrowDefault: DailySubject = tomorrowRotationRaw === "weakest" ? (weakestByAccuracy ?? "numeracy") : tomorrowRotationRaw;
  const tomorrow = chooseFocus({ weaknesses, standings, rotationDefault: tomorrowDefault, previousFocus: focusSubject });

  const steps: DailyStepOutline[] = [
    { kind: "welcome", title: "Today's plan", minutes: DAILY_STEP_MINUTES.welcome },
    ...(revisionIds.length > 0
      ? [{ kind: "revision" as const, title: counts.mistake + counts.weakness > 0 ? "Revise what was hard" : "Warm-up review", minutes: DAILY_STEP_MINUTES.revision }]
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
  const planned = steps.map((s) => s.kind).filter((k): k is DailyRecordedStep => (DAILY_RECORDED_STEPS as readonly string[]).includes(k));

  return {
    version: 1,
    date,
    day,
    week,
    cycleDay,
    daysToExam: daysBetween(date, SCHOLARSHIP_TARGET.examDate),
    focusSubject,
    focusLabel,
    focusReason: focus.reason,
    objectives,
    personalisationNotes: notes,
    lessonId: lesson.id,
    revision: { questionIds: revisionIds, source: revisionSource, reasons },
    guided: { poolIds: guidedOrdered.map((q) => q.id), count: guidedCount, startLevel },
    timed: { poolIds: timedPool.map((q) => q.id), count: timedAvailable, minutes: DAILY_STEP_MINUTES.timed },
    writing: {
      genre,
      lessonId: writingLesson.id,
      promptId: prompt?.id ?? null,
      planMinutes: WRITING_PLAN_MINUTES,
      writeMinutes: WRITING_WRITE_MINUTES,
      focusThemes,
      lastMarks,
    },
    bank: { recycled, unseenBySubject },
    tomorrow: {
      day: day + 1,
      focusSubject: tomorrow.subject,
      focusLabel: SUBJECT_LABELS[tomorrow.subject],
      reason: tomorrow.reason,
    },
    planned,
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
  const headline =
    g !== null && t !== null && g >= 80 && t >= 75
      ? "Excellent work today."
      : g !== null || t !== null
        ? "Good effort today. Every mistake you corrected makes the exam easier."
        : "Session complete.";
  const writingNext =
    plan.writing.focusThemes.length > 0
      ? ` Writing keeps working on ${plan.writing.focusThemes.slice(0, 2).join(" and ").toLowerCase()}.`
      : " Writing again, with a new prompt.";
  return {
    headline,
    strengths,
    workOn,
    tomorrow: {
      day: plan.tomorrow.day,
      focusLabel: plan.tomorrow.focusLabel,
      note:
        (missed.length > 0
          ? `Tomorrow starts by fixing today's mistakes on ${missed.slice(0, 2).join(" and ")}, then moves on to ${plan.tomorrow.focusLabel}. `
          : `Tomorrow focuses on ${plan.tomorrow.focusLabel}. `) +
        plan.tomorrow.reason +
        writingNext,
    },
  };
}
