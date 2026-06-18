// ─────────────────────────────────────────────────────────────────────────
// THE SEAM
//
// Everything that touches Gemini Nano goes through this one tiny module.
// Chrome exposes the on-device model as a global `LanguageModel` (the
// Prompt API). We wrap it behind a typed accessor so that:
//
//   1. There is exactly ONE place the global is read — easy to find, easy
//      to fake.
//   2. Production code depends on the `LM` *interface*, never the global.
//      Tests pass in a fake; the browser passes in the real thing.
//
// This is the whole trick that makes a non-deterministic dependency
// testable: keep the seam thin and inject across it.
// ─────────────────────────────────────────────────────────────────────────

export type LMSession = {
  prompt(
    input: string,
    options?: { responseConstraint?: object },
  ): Promise<string>;
  destroy(): void;
};

export type LM = {
  availability(): Promise<
    "available" | "downloadable" | "downloading" | "unavailable"
  >;
  create(options?: {
    initialPrompts?: { role: "system"; content: string }[];
    temperature?: number;
    topK?: number;
  }): Promise<LMSession>;
};

/**
 * Returns the real on-device model if Chrome exposes it, else `undefined`.
 * Consumers default their `lm` parameter to this — so production reaches
 * for the global, tests pass a fake, and neither path special-cases the
 * other.
 */
export function getLM(): LM | undefined {
  return (globalThis as unknown as { LanguageModel?: LM }).LanguageModel;
}
