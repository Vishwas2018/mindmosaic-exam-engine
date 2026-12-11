import type { Question } from "@/schemas/question.schema";

/**
 * Presentation order for answer options on factory-published (`man-`) items.
 *
 * The factory bank was authored with the correct option first far too often
 * (97 of 113 in the Year 5 reading items), so a child can score well by always
 * choosing A. Options are scored by id, never by position, so the order shown is
 * free to change: it is sorted by a hash of the question and option ids, which is
 * stable across reloads and devices and idempotent if applied twice. Nothing is
 * written back, so content hashes and approval records are untouched.
 *
 * Left in authored order: hand-authored items (already balanced), numeric option
 * lists (read best in sequence), "all/none/both of the above" options, and any
 * item whose text refers to an option by its letter.
 */
const LETTER_REFERENCE = /\boptions?\s+[A-F]\b/i;
const POSITIONAL_OPTION = /\b(all|none|both|neither)\b.*\b(above|of these|options)\b/i;
const STARTS_NUMERIC = /^[^A-Za-z]*\d/;

interface OrderableOption {
  readonly id: string;
  readonly text?: string;
}

function hash(value: string): number {
  let result = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    result = Math.imul(result ^ value.charCodeAt(index), 0x01000193);
  }
  result = Math.imul(result ^ (result >>> 16), 0x45d9f3b);
  return (result ^ (result >>> 16)) >>> 0;
}

function reorder<T extends OrderableOption>(key: string, options: readonly T[]): T[] {
  const keepAuthored =
    options.length < 3 ||
    options.some((option) => POSITIONAL_OPTION.test(option.text ?? "")) ||
    options.every((option) => STARTS_NUMERIC.test(option.text ?? ""));
  if (keepAuthored) return [...options];
  return options
    .map((option) => ({ option, rank: hash(`${key}/${option.id}`) }))
    .sort((a, b) => a.rank - b.rank || a.option.id.localeCompare(b.option.id))
    .map(({ option }) => option);
}

export function presentOptionOrder<T extends Question>(question: T): T {
  if (!question.id.startsWith("man-")) return question;
  if (LETTER_REFERENCE.test(`${question.prompt} ${question.explanation}`)) return question;
  const interaction =
    question.interaction?.type === "dropdown"
      ? {
          ...question.interaction,
          fields: question.interaction.fields.map((field) => ({
            ...field,
            options: reorder(`${question.id}/${field.id}`, field.options),
          })),
        }
      : question.interaction;
  return {
    ...question,
    ...(question.options ? { options: reorder(question.id, question.options) } : {}),
    ...(interaction ? { interaction } : {}),
  };
}
