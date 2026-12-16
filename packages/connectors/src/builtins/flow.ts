import { field } from "../shared/fields";
import { action } from "../shared/token-definition";
import { dataTool, dataValidation } from "./data-tools";

const input = field("input", "Value to check");
const condition = [
  input,
  field("operator", "Comparison", {
    options: [
      { value: "equals", label: "Equals" },
      { value: "different", label: "Does not equal" },
      { value: "contains", label: "Contains" },
      { value: "above", label: "Greater than" },
      { value: "below", label: "Less than" },
    ],
  }),
  field("target", "Compare with"),
];
const waitUnits = { minutes: 60000, hours: 3600000, days: 86400000 };
export function waitDuration(amount: string, unit: string) {
  const ms = Number(amount) * waitUnits[unit as keyof typeof waitUnits];
  if (!Number.isSafeInteger(ms) || ms < 60000 || ms > 365 * 86400000)
    throw new Error("Wait between one minute and 365 days.");
  return ms;
}
export const flow = dataTool(
  "flow-control",
  "Flow control",
  "Filter, choose a path, merge paths or wait.",
  [
    action(
      "disabled",
      "Disabled step",
      "Keep a placeholder without executing an app.",
      [],
      true,
    ),
    action(
      "code",
      "JavaScript expression",
      "Evaluate a local QuickJS expression using input. No network or filesystem.",
      [
        field("expression", "Expression", {
          type: "textarea",
          placeholder: "input.count + 1",
        }),
        field("payload", "Input JSON", { acceptsJson: true, type: "textarea" }),
      ],
      true,
    ),
    action(
      "callable",
      "Allow parent",
      "Place first to allow a specific parent workflow to invoke this workflow.",
      [field("parentId", "Parent workflow ID")],
      true,
    ),
    action(
      "invoke",
      "Run child workflows",
      "Queue up to four published workflows in parallel. Returns results in the requested order. Tests only preview the inputs.",
      [
        field("targets", "Child workflow IDs, separated by commas"),
        field("payload", "Input JSON object", {
          acceptsJson: true,
          type: "textarea",
        }),
      ],
    ),
    action(
      "return",
      "Return to parent",
      "Return a JSON value to the calling workflow.",
      [
        field("payload", "Result JSON", {
          acceptsJson: true,
          type: "textarea",
        }),
      ],
      true,
    ),
    action(
      "respond",
      "Respond to webhook",
      "Send this JSON to the caller for a single-record webhook. Only include public values.",
      [
        field("payload", "Public response JSON", {
          acceptsJson: true,
          type: "textarea",
        }),
      ],
    ),
    action(
      "catch",
      "On error",
      "Handle the previous action's failure. Close with End.",
      [],
      true,
    ),
    action(
      "join",
      "Combine outputs",
      "Merge two mapped lists or objects.",
      [
        field("first", "First JSON value", { acceptsJson: true }),
        field("second", "Second JSON value", { acceptsJson: true }),
      ],
      true,
    ),
    action(
      "filter",
      "Filter",
      "Stop the run successfully if this comparison fails.",
      condition,
      true,
    ),
    action(
      "if",
      "If",
      "Run the following steps if true. Add an optional Else and finish with End.",
      condition,
      true,
    ),
    action(
      "switch",
      "Switch",
      "Follow the matching Case. Finish with End.",
      [input],
      true,
    ),
    action(
      "case",
      "Case",
      "Start a Switch path for an exact text match.",
      [field("match", "Fixed case value")],
      true,
    ),
    action(
      "each",
      "For each",
      "Map an array of up to 50 items. Add actions using {item} and {itemIndex}, then End.",
      [
        field("items", "Items", {
          type: "textarea",
          acceptsList: true,
          help: "Enter a JSON array or map a list. Use {item.name} to read a field.",
        }),
      ],
      true,
    ),
    action(
      "approval",
      "Request approval",
      "Pause before the next action until a workflow administrator approves in Runs.",
      [field("message", "Request for the reviewer")],
      true,
    ),
    action(
      "retry",
      "Retry policy",
      "Set the maximum attempts for the next action, including its first attempt.",
      [
        field("attempts", "Maximum attempts", {
          type: "number",
          help: "Enter 1 through 5. Uncertain writes still stop immediately.",
        }),
      ],
      true,
    ),
    action("else", "Else", "Run if no previous path matched.", [], true),
    action(
      "end",
      "End / merge paths",
      "Continue after If or Switch.",
      [],
      true,
    ),
    action(
      "wait",
      "Delay",
      "Schedule the next step without holding a worker.",
      [
        field("amount", "Duration"),
        field("unit", "Unit", {
          options: Object.keys(waitUnits).map((value) => ({
            value,
            label: value,
          })),
        }),
      ],
      true,
    ),
    action(
      "until",
      "Wait until",
      "Resume at this ISO timestamp with a time zone.",
      [field("time", "Resume at", { placeholder: "2027-01-01T09:00:00Z" })],
      true,
    ),
  ],
  {
    ...dataValidation,
    field(item, value) {
      if (item.key === "attempts" && !/^[1-5]$/.test(value))
        return ["Choose 1 through 5 attempts."];
      if (
        item.key === "time" &&
        (!/(Z|[+-]\d\d:\d\d)$/.test(value) ||
          !Number.isFinite(Date.parse(value)))
      )
        return ["Use an ISO timestamp with a time zone."];
      if (item.key === "amount" && !(Number(value) > 0))
        return ["Use a positive duration."];
      return [];
    },
  },
);

type Path = {
  start: number;
  kind: string;
  cases: Map<string, number>;
  fallback?: number;
  end: number;
};
export function flowPaths(
  steps: { actionType: string; input: unknown }[],
  expanded = false,
) {
  // A disabled action still occupies its original position in the sequence.
  function isAction(step: (typeof steps)[number] | undefined) {
    return (
      !!step &&
      (step.actionType !== "flow-control" ||
        (step.input as { event?: string } | null)?.event === "disabled")
    );
  }
  const paths = new Map<number, Path>(),
    stack: Path[] = [];
  for (const [index, step] of steps.entries()) {
    const path = stack.at(-1);
    const { event, match } = (
      step.actionType === "flow-control" ? (step.input ?? {}) : {}
    ) as Record<string, unknown>;
    if (path?.kind === "switch" && !path.cases.size && event !== "case")
      throw new Error("Add a Case immediately after Switch.");
    if (event === "approval" && index === steps.length - 1)
      throw new Error("Add a step after the approval.");
    if (event === "retry" && !isAction(steps[index + 1]))
      throw new Error("Place Retry policy immediately before an action.");
    if (
      path?.kind === "each" &&
      event !== "end" &&
      (!isAction(step) ||
        step.actionType === "ai" ||
        step.actionType === "loop")
    )
      throw new Error(
        "Use ordinary actions inside For each. Keep AI and flow controls outside the loop.",
      );
    if (event === "catch" && !isAction(steps[index - 1]))
      throw new Error("Place On error directly after an action.");
    if (
      event === "catch" ||
      event === "if" ||
      event === "switch" ||
      event === "each"
    ) {
      const block = {
        kind: event,
        start: index,
        cases: new Map<string, number>(),
        end: -1,
      };
      paths.set(index, block);
      stack.push(block);
    } else if (event === "case") {
      if (
        !path ||
        path.kind !== "switch" ||
        path.fallback !== undefined ||
        typeof match !== "string" ||
        !match.trim() ||
        /[{}]/.test(match) ||
        path.cases.has(match)
      )
        throw new Error(
          "Use unique fixed Case values inside Switch before Else.",
        );
      path.cases.set(match, index);
    } else if (event === "else") {
      if (!path || path.fallback !== undefined)
        throw new Error("Use one Else per If or Switch.");
      path.fallback = index;
    } else if (event === "end") {
      if (!path) throw new Error("End requires a matching If or Switch.");
      if (
        path.kind === "each" &&
        (index === path.start + 1 || (!expanded && index - path.start > 11))
      )
        throw new Error("Use one to ten actions inside For each.");
      path.end = index;
      stack.pop();
    }
  }
  if (stack.length)
    throw new Error("Close every If, Switch and For each with End.");
  return paths;
}
export function skippedSteps(
  steps: { actionType: string; input: unknown }[],
  index: number,
  result: Record<string, unknown>,
) {
  const event = (steps[index]?.input as { event: string }).event;
  const skip: number[] = [];
  if (event === "filter" && result.matched === false) {
    for (let i = index + 1; i < steps.length; i++) skip.push(i);
  } else if (event === "if" || event === "catch" || event === "switch") {
    const block = flowPaths(steps, true).get(index);
    if (!block) throw new Error("Missing branch.");
    const chosen =
      event === "if" || event === "catch"
        ? result.matched
          ? index
          : block.fallback
        : (block.cases.get(String(result.value)) ?? block.fallback);
    const boundaries = new Set([...block.cases.values(), block.fallback]);
    let current = index;
    for (let i = index + 1; i < block.end; i++) {
      if (boundaries.has(i)) current = i;
      if (current !== chosen) skip.push(i);
    }
  }
  return skip;
}
