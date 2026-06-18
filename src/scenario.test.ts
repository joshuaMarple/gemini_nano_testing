// ─────────────────────────────────────────────────────────────────────────
// TIER 1 — UNIT TESTS (deterministic glue)
//
// Runs under Node, no browser, no real model. These never assert on model
// *quality* (the eval grid's job) — only on the deterministic contract:
// fail-soft guards, label extraction, untrusted-output handling, and that
// the session is always destroyed. `makeLM(response)` is the fake injected
// across the seam; it returns a canned string so the test controls exactly
// what "the model" said.
// ─────────────────────────────────────────────────────────────────────────

import { describe, expect, it, vi } from "vitest";
import type { LM } from "./lm";
import { runCase, parseResult, type Scenario, type Case } from "./scenario";
import { refund } from "./scenarios/refund";
import { sentiment } from "./scenarios/sentiment";

function makeLM(response: string): LM {
  return {
    availability: async () => "available",
    create: async () => ({ prompt: async () => response, destroy() {} }),
  };
}

const aCase: Case = { name: "x", fixture: "f", expected: "MATCH" };

describe("runCase — fail-soft guards", () => {
  it("returns null on empty input without calling the model", async () => {
    const create = vi.fn();
    const lm = { availability: async () => "available", create } as unknown as LM;
    expect(await runCase(refund, "   ", aCase, undefined, lm)).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });

  it("returns null when the model is unavailable", async () => {
    expect(await runCase(refund, "real text", aCase, undefined, undefined)).toBeNull();
  });

  it("always destroys the session", async () => {
    const destroy = vi.fn();
    const lm: LM = {
      availability: async () => "available",
      create: async () => ({
        prompt: async () => JSON.stringify({ reasoning: "", evidence: "", verdict: "MATCH" }),
        destroy,
      }),
    };
    await runCase(refund, "text", aCase, undefined, lm);
    expect(destroy).toHaveBeenCalledOnce();
  });
});

describe("parseResult — label extraction", () => {
  it("reads the binary verdict field (refund)", () => {
    const r = parseResult(refund, JSON.stringify({ reasoning: " r ", evidence: " e ", verdict: "MATCH" }));
    expect(r).toEqual({ label: "MATCH", reasoning: "r", evidence: "e", raw: expect.any(String) });
  });

  it("reads the custom label field (sentiment)", () => {
    const r = parseResult(sentiment, JSON.stringify({ reasoning: "r", evidence: "", sentiment: "negative" }));
    expect(r?.label).toBe("negative");
  });

  it("falls back to `analysis` for the reasoning field (page-watcher shape)", () => {
    const fakeScenario = {
      predict: (o: Record<string, unknown>) => (o.verdict === "MATCH" ? "MATCH" : null),
    } as unknown as Scenario;
    const r = parseResult(fakeScenario, JSON.stringify({ analysis: "page is open", verdict: "MATCH" }));
    expect(r?.reasoning).toBe("page is open");
  });
});

describe("parseResult — untrusted output", () => {
  it("returns null on non-JSON", () => {
    expect(parseResult(refund, "not json")).toBeNull();
  });

  it("returns null on JSON that is not an object", () => {
    expect(parseResult(refund, "\"MATCH\"")).toBeNull();
    expect(parseResult(refund, "[1,2,3]")).toBeNull();
  });

  it("returns null when the label is outside the scenario's set", () => {
    expect(parseResult(refund, JSON.stringify({ verdict: "MAYBE" }))).toBeNull();
    expect(parseResult(sentiment, JSON.stringify({ sentiment: "angry" }))).toBeNull();
  });
});

describe("end-to-end with a fake model", () => {
  it("threads a MATCH response through to a normalized label", async () => {
    const lm = makeLM(JSON.stringify({ reasoning: "r", evidence: "e", verdict: "MATCH" }));
    const r = await runCase(refund, "I want my money back", aCase, undefined, lm);
    expect(r?.label).toBe("MATCH");
  });
});
