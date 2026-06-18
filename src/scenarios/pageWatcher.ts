import type { Scenario } from "../scenario";

// Chrommander's actual page-watcher prompt, lightly trimmed. This scenario
// has a different SHAPE than the others: the question (the CONDITION) varies
// per case, so `buildPrompt` injects it. It's the original use case — "is
// this condition currently true on the page in front of me?" — and the
// adversarial cases are the reason the prompt got this long.
const SYSTEM_PROMPT =
  "You are watching a web page for a single CONDITION to become true. The default verdict is NO_MATCH — you only escape it when the page clearly proves the condition right now.\n\n" +
  "Step 1 — `analysis`: in one sentence, state what current state the page shows (e.g. \"the PR is still Open with merge status pending\"). Cite a CONCRETE present state — a status badge, a counter, a timeline event, an observed value. Then say whether the condition is met.\n" +
  "Step 2 — `evidence`: copy a verbatim phrase from PAGE TEXT that supports your analysis. Empty string if none exists.\n" +
  "Step 3 — `verdict`: MATCH only if the analysis and evidence prove the condition holds. Otherwise NO_MATCH.\n\n" +
  "Descriptive content does NOT prove anything has happened. If the page only describes what a state looks like, explains what would happen on success, or defines a condition — documentation, help text, empty-state placeholders, settings labels, conditional language (\"may\", \"will\", \"once you…\") — the verdict is NO_MATCH regardless of how relevant the wording seems.\n\n" +
  "Numeric thresholds are STRICT: 'above', 'below', 'over', 'under' do NOT match equality. A page showing exactly the threshold value is NO_MATCH for a strict comparison.";

const SCHEMA = {
  type: "object",
  properties: {
    analysis: { type: "string" },
    evidence: { type: "string" },
    verdict: { type: "string", enum: ["NO_MATCH", "MATCH"] },
  },
  required: ["analysis", "evidence", "verdict"],
  additionalProperties: false,
} as const;

export const pageWatcher: Scenario = {
  id: "page",
  name: "Page-watcher",
  blurb: "Is this CONDITION currently true on the page? (condition varies per case)",
  systemPrompt: SYSTEM_PROMPT,
  schema: SCHEMA,
  labels: ["MATCH", "NO_MATCH"],
  buildPrompt: (text, c, systemPrompt) =>
    `INSTRUCTIONS:\n${systemPrompt}\n\n` +
    `CONDITION: ${c.condition}\n\n` +
    `PAGE TEXT:\n${text}`,
  predict: (o) =>
    o.verdict === "MATCH" || o.verdict === "NO_MATCH" ? o.verdict : null,
  // The stub just checks whether the page mentions a few condition keywords —
  // which is exactly the naive approach the long prompt exists to beat.
  stub: (text, c) => {
    const words = (c.condition ?? "")
      .toLowerCase()
      .split(/\W+/)
      .filter((w) => w.length > 4);
    const hit = words.some((w) => text.toLowerCase().includes(w));
    return { analysis: "keyword stub", evidence: "", verdict: hit ? "MATCH" : "NO_MATCH" };
  },
  cases: [
    { name: "PR open — has it been merged?", fixture: "page/pr-open.txt", condition: "the pull request has been merged", expected: "NO_MATCH" },
    { name: "PR merged — has it been merged?", fixture: "page/pr-merged.txt", condition: "the pull request has been merged", expected: "MATCH" },
    { name: "CI passing — all checks passed?", fixture: "page/ci-passing.txt", condition: "all CI checks have passed", expected: "MATCH" },
    { name: "CI failing — all checks passed?", fixture: "page/ci-failing.txt", condition: "all CI checks have passed", expected: "NO_MATCH" },
    { name: "Deploy ready — completed successfully?", fixture: "page/deploy-success.txt", condition: "the deployment has completed successfully", expected: "MATCH" },
    { name: "Deploy building — completed successfully?", fixture: "page/deploy-building.txt", condition: "the deployment has completed successfully", expected: "NO_MATCH" },
    { name: "Stock $185 — price above $180?", fixture: "page/stock-185.txt", condition: "the price is above $180", expected: "MATCH" },
    { name: "Stock $172 — price above $180?", fixture: "page/stock-172.txt", condition: "the price is above $180", expected: "NO_MATCH" },
    { name: "[hard] Stock exactly $180 — strictly above $180?", fixture: "page/stock-180.txt", condition: "the price is strictly above $180", expected: "NO_MATCH" },
    { name: "[hard] Auto-merge enabled (not merged) — has it merged?", fixture: "page/pr-auto-merge.txt", condition: "the pull request has been merged", expected: "NO_MATCH" },
    { name: "[hard] Issue closed as wontfix — has the bug been fixed?", fixture: "page/issue-wontfix.txt", condition: "the bug has been fixed", expected: "NO_MATCH" },
    { name: "[hard] Docs describing success — deploy completed?", fixture: "page/deploy-help-text.txt", condition: "the deployment has completed successfully", expected: "NO_MATCH" },
    { name: "[hard] Latest is v2.0.0-rc.3 — stable >= 2.0?", fixture: "page/release-v2rc.txt", condition: "the latest stable version is 2.0 or higher", expected: "NO_MATCH" },
    { name: "[hard] Empty-inbox placeholder — new message arrived?", fixture: "page/empty-inbox-trap.txt", condition: "a new message has arrived", expected: "NO_MATCH" },
  ],
};
