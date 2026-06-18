import type { Scenario } from "../scenario";

// A 3-class scenario (positive / negative / neutral) instead of binary
// MATCH/NO_MATCH — to show the grid scores any label set, and to surface
// the classic hard cases: mixed reviews, sarcasm, and opinion-free text.
const SYSTEM_PROMPT =
  "You classify the overall sentiment the author expresses toward the subject as exactly one of: positive, negative, neutral.\n\n" +
  "  • positive — the author is, on balance, pleased / satisfied / recommending.\n" +
  "  • negative — the author is, on balance, displeased / frustrated / warning others off.\n" +
  "  • neutral — purely factual or informational with no evaluative opinion, OR a question with no stance.\n\n" +
  "Step 1 — `reasoning`: one sentence on the author's overall stance.\n" +
  "Step 2 — `evidence`: a verbatim phrase that anchors it, or empty string.\n" +
  "Step 3 — `sentiment`: positive, negative, or neutral.\n\n" +
  "Judge the OVERALL stance, not individual words: a review that praises looks but concludes it's unusable is negative; sarcasm that uses positive words to mean the opposite is negative; a factual description or a bare question is neutral even if it mentions features.";

const SCHEMA = {
  type: "object",
  properties: {
    reasoning: { type: "string" },
    evidence: { type: "string" },
    sentiment: { type: "string", enum: ["positive", "negative", "neutral"] },
  },
  required: ["reasoning", "evidence", "sentiment"],
  additionalProperties: false,
} as const;

const POS = /love|great|excellent|thrilled|perfect|gorgeous|recommend|fantastic|premium/i;
const NEG = /hate|terrible|broke|crash|disappoint|regret|waste|frustrat|worst|awful/i;

export const sentiment: Scenario = {
  id: "sentiment",
  name: "Sentiment (3-class)",
  blurb: "positive / negative / neutral — overall stance of the author.",
  systemPrompt: SYSTEM_PROMPT,
  schema: SCHEMA,
  labels: ["positive", "negative", "neutral"],
  buildPrompt: (text, _c, systemPrompt) =>
    `INSTRUCTIONS:\n${systemPrompt}\n\nTEXT:\n${text}`,
  predict: (o) => {
    const s = o.sentiment;
    return s === "positive" || s === "negative" || s === "neutral" ? s : null;
  },
  // Naive lexicon stub: count positive vs negative words. Misses sarcasm
  // (positive words, negative meaning) and the mixed/leaning-negative case.
  stub: (text) => {
    const pos = (text.match(POS) ?? []).length;
    const neg = (text.match(NEG) ?? []).length;
    const sentiment = pos === 0 && neg === 0 ? "neutral" : pos >= neg ? "positive" : "negative";
    return { reasoning: "lexicon stub", evidence: "", sentiment };
  },
  cases: [
    { name: "Clearly delighted", fixture: "sentiment/positive.txt", expected: "positive" },
    { name: "Clearly disappointed", fixture: "sentiment/negative.txt", expected: "negative" },
    { name: "Factual description, no opinion", fixture: "sentiment/neutral.txt", expected: "neutral" },
    { name: "[hard] Praises looks but overall unusable", fixture: "sentiment/mixed-neg.txt", expected: "negative" },
    { name: "[hard] Sarcastic praise (means the opposite)", fixture: "sentiment/sarcastic.txt", expected: "negative" },
    { name: "[hard] Bare question, no stance", fixture: "sentiment/neutral-question.txt", expected: "neutral" },
  ],
};
