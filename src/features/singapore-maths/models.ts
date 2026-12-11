/**
 * The bar models and worked steps behind Singapore Maths. Every answer is COMPUTED from the model, never typed in, so
 * a picture, its worked steps and the marked answer cannot disagree.
 */

/** A part of a units model: everything, a whole bar, one part of a bar, or the gap between two bars. */
export type Where = "all" | { bar: number; part?: number } | { more: number; than: number };

export type ModelSpec =
  /** A whole and one part; find the other part. */
  | { kind: "missing-part"; whole: number; known: [label: string, value: number]; find: string }
  /** Parts; find the whole. */
  | { kind: "whole"; parts: [label: string, value: number][] }
  /** Two amounts; find the difference. */
  | { kind: "difference"; big: [string, number]; small: [string, number] }
  /** A smaller amount and how many more; find the bigger amount. */
  | { kind: "more"; small: [string, number]; extra: number; big: string }
  /** Two amounts' total and difference; find the smaller. */
  | { kind: "total-difference"; big: string; small: string; total: number; extra: number }
  /** Bars made of equal units. */
  | { kind: "units"; bars: [label: string, parts: [units: number, label?: string][]][]; given: [Where, number]; find: Where }
  /** Give some away so that both have the same; find how many to give. */
  | { kind: "share-equally"; big: [string, number]; small: [string, number] };

type Units = Extract<ModelSpec, { kind: "units" }>;

const unitsIn = (model: Units, where: Where): number => {
  const bar = (index: number) => model.bars[index]![1].reduce((sum, [units]) => sum + units, 0);
  if (where === "all") return model.bars.reduce((sum, _bar, index) => sum + bar(index), 0);
  if ("more" in where) return bar(where.more) - bar(where.than);
  return where.part === undefined ? bar(where.bar) : model.bars[where.bar]![1][where.part]![0];
};

const nameOf = (model: Units, where: Where): string => {
  if (where === "all") return "The whole amount";
  if ("more" in where) return "The difference";
  const [label, parts] = model.bars[where.bar]!;
  const part = where.part === undefined ? undefined : parts[where.part]![1];
  return part ? `${label} (${part})` : label;
};

const unitWord = (count: number) => (count === 1 ? "1 unit" : `${count} equal units`);

export function answerOf(model: ModelSpec): number {
  switch (model.kind) {
    case "missing-part": return model.whole - model.known[1];
    case "whole": return model.parts.reduce((sum, [, value]) => sum + value, 0);
    case "difference": return model.big[1] - model.small[1];
    case "more": return model.small[1] + model.extra;
    case "total-difference": return (model.total - model.extra) / 2;
    case "units": return (model.given[1] / unitsIn(model, model.given[0])) * unitsIn(model, model.find);
    case "share-equally": return (model.big[1] - model.small[1]) / 2;
  }
}

/** What the child sees once they have answered: the reasoning, one short step at a time. */
export function stepsOf(model: ModelSpec): string[] {
  const answer = answerOf(model);
  switch (model.kind) {
    case "missing-part":
      return [`The whole bar is ${model.whole}. One part is ${model.known[1]}.`, `Take away the part you know: ${model.whole} − ${model.known[1]} = ${answer}.`];
    case "whole":
      return ["You know every part, so join the parts together.", `${model.parts.map(([, value]) => value).join(" + ")} = ${answer}.`];
    case "difference":
      return ["Line the two bars up. The gap at the end is the difference.", `${model.big[1]} − ${model.small[1]} = ${answer}.`];
    case "more":
      return [`${model.big} has the same as ${model.small[0]}, and ${model.extra} more.`, `${model.small[1]} + ${model.extra} = ${answer}.`];
    case "total-difference":
      return [
        `Take the extra ${model.extra} off, so both bars are the same length: ${model.total} − ${model.extra} = ${model.total - model.extra}.`,
        `That is two equal bars, so halve it: ${model.total - model.extra} ÷ 2 = ${answer}.`,
      ];
    case "units": {
      const given = unitsIn(model, model.given[0]);
      const find = unitsIn(model, model.find);
      const one = model.given[1] / given;
      return [
        `${nameOf(model, model.given[0])}: ${unitWord(given)}, and that is ${model.given[1]}.`,
        given === 1 ? `So 1 unit is ${one}.` : `Find 1 unit: ${model.given[1]} ÷ ${given} = ${one}.`,
        ...(find === 1 ? [] : [`${nameOf(model, model.find)}: ${find} units, so ${find} × ${one} = ${answer}.`]),
      ];
    }
    case "share-equally":
      return [
        `The difference is ${model.big[1]} − ${model.small[1]} = ${model.big[1] - model.small[1]}.`,
        `Move half of the difference, because one goes down as the other goes up: ${model.big[1] - model.small[1]} ÷ 2 = ${answer}.`,
      ];
  }
}

const HINTS: Record<ModelSpec["kind"], string> = {
  "missing-part": "The whole bar is the total. Which part do you already know? What is left?",
  whole: "You know every part. What do you get when you put them together?",
  difference: "Look at the gap between the ends of the two bars.",
  more: "Start with the shorter bar. How much longer is the other one?",
  "total-difference": "First take the extra piece off the longer bar. Now both bars match.",
  units: "Count how many equal units make the amount you know. What is one unit worth?",
  "share-equally": "How much more does one have? Only half of that should move.",
};

export const hintOf = (model: ModelSpec): string => HINTS[model.kind];

/** The picture. `key` keeps ids unique; amounts still to be found are drawn as "?". */
export function visualOf(model: ModelSpec, key: string, title: string) {
  const id = (suffix: string) => `${key}-${suffix}`;
  const base = { units: [] as unknown[], quantities: [] as unknown[], relationships: [] as unknown[], groups: [] as unknown[], braces: [] as unknown[], bars: [] as unknown[] };
  let altText: string;

  switch (model.kind) {
    case "missing-part":
      base.bars.push({ id: id("bar"), label: "Whole", segments: [
        { id: id("known"), label: model.known[0], value: model.known[1], display: "value" },
        { id: id("find"), label: model.find, unknown: "x", display: "unknown", target: true },
      ] });
      base.braces.push({ id: id("whole"), kind: "total", value: model.whole, display: "value", spans: [id("known"), id("find")] });
      altText = `One bar for the whole, ${model.whole}. One part, ${model.known[0]}, is ${model.known[1]}. The other part, ${model.find}, is unknown.`;
      break;
    case "whole":
      base.bars.push({ id: id("bar"), label: "Whole", segments: model.parts.map(([label, value], i) => ({ id: id(`p${i}`), label, value, display: "value" })) });
      base.braces.push({ id: id("whole"), kind: "total", unknown: "x", display: "unknown", target: true, spans: model.parts.map((_, i) => id(`p${i}`)) });
      altText = `One bar made of parts: ${model.parts.map(([label, value]) => `${label} ${value}`).join(", ")}. The whole is unknown.`;
      break;
    case "difference":
      base.bars.push(
        { id: id("big"), label: model.big[0], segments: [{ id: id("big-s"), value: model.big[1], display: "value" }] },
        { id: id("small"), label: model.small[0], segments: [{ id: id("small-s"), value: model.small[1], display: "value" }] },
      );
      base.groups.push({ id: id("g"), barIds: [id("big"), id("small")] });
      base.braces.push({ id: id("diff"), kind: "difference", unknown: "x", display: "unknown", target: true, longerBarId: id("big"), shorterBarId: id("small") });
      altText = `Two bars. ${model.big[0]} is ${model.big[1]} and ${model.small[0]} is ${model.small[1]}. The difference is unknown.`;
      break;
    case "more":
      base.bars.push(
        { id: id("small"), label: model.small[0], segments: [{ id: id("small-s"), value: model.small[1], display: "value" }] },
        { id: id("big"), label: model.big, segments: [
          { id: id("same"), value: model.small[1], display: "value" },
          { id: id("extra"), label: "more", value: model.extra, display: "value" },
        ] },
      );
      base.groups.push({ id: id("g"), barIds: [id("small"), id("big")] });
      base.braces.push({ id: id("find"), kind: "total", unknown: "x", display: "unknown", target: true, spans: [id("same"), id("extra")] });
      altText = `Two bars. ${model.small[0]} is ${model.small[1]}. ${model.big} is the same length with ${model.extra} more. The length of ${model.big} is unknown.`;
      break;
    case "total-difference":
      base.bars.push(
        { id: id("big"), label: model.big, segments: [
          { id: id("same"), unknown: "x", display: "blank" },
          { id: id("extra"), label: "more", value: model.extra, display: "value" },
        ] },
        { id: id("small"), label: model.small, segments: [{ id: id("find"), unknown: "x", display: "unknown", target: true }] },
      );
      base.groups.push({ id: id("g"), barIds: [id("big"), id("small")] });
      base.braces.push({ id: id("total"), kind: "total", value: model.total, display: "value", barIds: [id("big"), id("small")] });
      altText = `Two bars that total ${model.total}. ${model.big} is ${model.extra} longer than ${model.small}. ${model.small} is unknown.`;
      break;
    case "units": {
      base.units.push({ id: id("unit"), label: "unit" });
      model.bars.forEach(([label, parts], b) => base.bars.push({ id: id(`b${b}`), label, segments: parts.map(([units, part], s) => ({
        id: id(`b${b}s${s}`), ...(part ? { label: part } : {}), units, unitId: id("unit"), display: "blank",
      })) }));
      if (model.bars.length > 1) base.groups.push({ id: id("g"), barIds: model.bars.map((_, b) => id(`b${b}`)) });
      const brace = (where: Where, rest: Record<string, unknown>) => {
        if (where !== "all" && "more" in where) return { kind: "difference", longerBarId: id(`b${where.more}`), shorterBarId: id(`b${where.than}`), ...rest };
        if (where === "all" && model.bars.length > 1) return { kind: "total", barIds: model.bars.map((_, b) => id(`b${b}`)), ...rest };
        const b = where === "all" ? 0 : where.bar;
        const spans = where !== "all" && where.part !== undefined ? [id(`b${b}s${where.part}`)] : model.bars[b]![1].map((_, s) => id(`b${b}s${s}`));
        return { kind: "total", spans, ...rest };
      };
      base.braces.push(
        brace(model.given[0], { id: id("given"), value: model.given[1], display: "value", side: "above" }),
        brace(model.find, { id: id("find"), unknown: "x", display: "unknown", target: true, side: "below" }),
      );
      altText = `Bar model with equal units. ${model.bars.map(([label, parts]) => `${label}: ${parts.map(([units, part]) => `${units}${part ? ` for ${part}` : ""}`).join(" and ")}`).join(". ")}. ${nameOf(model, model.given[0])} is ${model.given[1]}. ${nameOf(model, model.find)} is unknown.`;
      break;
    }
    case "share-equally":
      base.quantities.push({ id: id("gift"), label: "Given", unknown: "x", display: "unknown", target: true });
      base.bars.push(
        { id: id("ab"), label: `${model.big[0]} before`, stage: "before", segments: [
          { id: id("keeps"), unknown: "k", display: "blank" },
          { id: id("gives"), quantityId: id("gift"), display: "unknown", role: "change" },
        ] },
        { id: id("bb"), label: `${model.small[0]} before`, stage: "before", segments: [{ id: id("bbs"), value: model.small[1], display: "value" }] },
        { id: id("aa"), label: `${model.big[0]} after`, stage: "after", segments: [{ id: id("aas"), unknown: "a", display: "blank" }] },
        { id: id("ba"), label: `${model.small[0]} after`, stage: "after", segments: [{ id: id("bas"), unknown: "b", display: "blank" }] },
      );
      base.groups.push({ id: id("g"), barIds: [id("ab"), id("bb"), id("aa"), id("ba")] });
      base.braces.push({ id: id("total"), kind: "total", value: model.big[1], display: "value", spans: [id("keeps"), id("gives")] });
      base.relationships.push(
        { kind: "transfer", fromBar: id("ab"), toBar: id("bb"), quantityId: id("gift"), beforeBars: [id("ab"), id("bb")], afterBars: [id("aa"), id("ba")] },
        { kind: "equal", barIds: [id("aa"), id("ba")] },
      );
      altText = `Before: ${model.big[0]} has ${model.big[1]} and ${model.small[0]} has ${model.small[1]}. After some are moved, both bars are equal. The amount moved is unknown.`;
      break;
  }

  return { id: `bar-model-${key}`, type: "bar_model" as const, title, altText, data: { layout: { mode: "schematic" as const }, ...base } };
}
