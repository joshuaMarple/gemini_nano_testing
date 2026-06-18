// ─────────────────────────────────────────────────────────────────────────
// THE SCENARIO ENGINE
//
// Every scenario is the same shape: one Nano call with a system prompt and
// a JSON response constraint, returning a structured verdict. They differ
// only in the prompt, the schema, how a label is read out of the response,
// and the labeled cases. So we capture the differences in a `Scenario`
// object and share one `runCase()` engine across all of them.
//
// This is the generalization of the original single refund classifier:
// the deterministic glue (build prompt → constrain → parse → normalize →
// fail soft) is written once here; each scenario file is just data.
// ─────────────────────────────────────────────────────────────────────────

import { getLM, type LM } from "./lm";

export type Case = {
  name: string;
  /** Path under public/fixtures/, e.g. "refund/refund-demand.txt". */
  fixture: string;
  /** The label a human says is correct. */
  expected: string;
  /** Page-watcher only: the per-case condition being checked. */
  condition?: string;
};

export type Variant = { name: string; systemPrompt: string };

export type Scenario = {
  id: string;
  name: string;
  blurb: string;
  systemPrompt: string;
  /** JSON Schema passed to the Prompt API as a hard response constraint. */
  schema: object;
  /** Valid labels, for display. */
  labels: string[];
  /** Build the user turn. `systemPrompt` is passed so scenarios can mirror it. */
  buildPrompt: (fixtureText: string, c: Case, systemPrompt: string) => string;
  /** Read the predicted label out of the parsed response; null if unusable. */
  predict: (parsed: Record<string, unknown>) => string | null;
  cases: Case[];
  /** Optional prompt A/B variants; defaults to a single "Baseline". */
  variants?: Variant[];
  /**
   * Deterministic stand-in used when Chrome doesn't expose Nano, so the
   * grid still runs. Returns an object matching `schema`. Intentionally
   * naive — it should fail the [hard] cases.
   */
  stub: (fixtureText: string, c: Case) => Record<string, unknown>;
};

export type CaseResult = {
  label: string;
  reasoning: string;
  evidence: string;
  raw: string;
};

export function variantsFor(s: Scenario): Variant[] {
  return s.variants ?? [{ name: "Baseline", systemPrompt: s.systemPrompt }];
}

/**
 * Run one case through one prompt. Returns null (fail soft) on empty input
 * or an unavailable model; never throws on a bad model response.
 */
export async function runCase(
  scenario: Scenario,
  fixtureText: string,
  c: Case,
  systemPrompt: string = scenario.systemPrompt,
  lm: LM | undefined = getLM(),
): Promise<CaseResult | null> {
  if (!fixtureText.trim()) return null;
  if (!lm) return null;

  const session = await lm.create({
    initialPrompts: [{ role: "system", content: systemPrompt }],
    temperature: 0,
    topK: 1,
  });
  try {
    const raw = await session.prompt(
      scenario.buildPrompt(fixtureText, c, systemPrompt),
      { responseConstraint: scenario.schema },
    );
    return parseResult(scenario, raw);
  } finally {
    session.destroy();
  }
}

/**
 * Turn the model's raw string into a normalized result. Defensive: treat
 * the output as untrusted even with a response constraint. Pulled out so
 * unit tests can hit it directly. Reads "reasoning" or "analysis" (the
 * page-watcher prompt uses the latter) for the explanation field.
 */
export function parseResult(
  scenario: Scenario,
  raw: string,
): CaseResult | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;

  const obj = parsed as Record<string, unknown>;
  const label = scenario.predict(obj);
  if (label === null) return null;

  const reasoning =
    typeof obj.reasoning === "string"
      ? obj.reasoning
      : typeof obj.analysis === "string"
        ? obj.analysis
        : "";
  return {
    label,
    reasoning: reasoning.trim(),
    evidence: typeof obj.evidence === "string" ? obj.evidence.trim() : "",
    raw,
  };
}
