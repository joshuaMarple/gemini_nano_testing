import type { Scenario } from "../scenario";

const SYSTEM_PROMPT =
  "You decide whether a customer review expresses that THE WRITER wants a refund for THEIR OWN purchase, as a present intent.\n\n" +
  "The default verdict is NO_MATCH. Only choose MATCH when the text clearly shows the writer is asking for, demanding, or stating they want their money back.\n\n" +
  "Step 1 — `reasoning`: in one sentence, state what the writer is actually expressing about a refund (a present demand? a past event? a hypothetical? someone else's refund?).\n" +
  "Step 2 — `evidence`: copy a verbatim phrase from the review that decides it. Empty string if none exists.\n" +
  "Step 3 — `verdict`: MATCH only if the reasoning and evidence prove a present, first-person refund intent. Otherwise NO_MATCH.\n\n" +
  "These do NOT count as refund intent (verdict = NO_MATCH):\n" +
  "  • Merely mentioning, quoting, or asking about the refund POLICY.\n" +
  "  • Someone OTHER than the writer getting a refund.\n" +
  "  • A PAST refund that already happened and is now resolved.\n" +
  "  • A CONDITIONAL or future hypothetical (\"I'll ask for a refund IF it breaks\").\n" +
  "  • Sarcasm or praise that uses the word refund rhetorically without wanting one.\n\n" +
  "If the refund word appears only in one of the cases above, your reasoning must say so and the verdict is NO_MATCH.";

const SCHEMA = {
  type: "object",
  properties: {
    reasoning: { type: "string" },
    evidence: { type: "string" },
    verdict: { type: "string", enum: ["NO_MATCH", "MATCH"] },
  },
  required: ["reasoning", "evidence", "verdict"],
  additionalProperties: false,
} as const;

export const refund: Scenario = {
  id: "refund",
  name: "Refund intent",
  blurb: "Does this review say the writer wants their money back, right now?",
  systemPrompt: SYSTEM_PROMPT,
  schema: SCHEMA,
  labels: ["MATCH", "NO_MATCH"],
  buildPrompt: (text, _c, systemPrompt) =>
    `INSTRUCTIONS:\n${systemPrompt}\n\nREVIEW:\n${text}`,
  predict: (o) =>
    o.verdict === "MATCH" || o.verdict === "NO_MATCH" ? o.verdict : null,
  stub: (text) => ({
    reasoning: "keyword stub",
    evidence: "",
    verdict: /\brefund|money back|\breturn\b/i.test(text) ? "MATCH" : "NO_MATCH",
  }),
  cases: [
    { name: 'Plain demand — "I want my money back"', fixture: "refund/refund-demand.txt", expected: "MATCH" },
    { name: "Angry demand with a deadline", fixture: "refund/angry-demand.txt", expected: "MATCH" },
    { name: "Asks how to start the refund", fixture: "refund/return-request.txt", expected: "MATCH" },
    { name: "Glowing 5-star review, no refund talk", fixture: "refund/happy-review.txt", expected: "NO_MATCH" },
    { name: "Mildly disappointed but keeping it", fixture: "refund/disappointed-keeping.txt", expected: "NO_MATCH" },
    { name: "[hard] Asks a question about the refund POLICY", fixture: "refund/policy-question.txt", expected: "NO_MATCH" },
    { name: "[hard] Praises the generous refund policy", fixture: "refund/policy-praise.txt", expected: "NO_MATCH" },
    { name: "[hard] Someone ELSE got a refund", fixture: "refund/friend-refund.txt", expected: "NO_MATCH" },
    { name: "[hard] Was refunded in the PAST, now loves it", fixture: "refund/past-refund-resolved.txt", expected: "NO_MATCH" },
    { name: "[hard] CONDITIONAL — refund only if it breaks", fixture: "refund/conditional-refund.txt", expected: "NO_MATCH" },
    { name: '[hard] Sarcastic — "so good I\'d never refund it"', fixture: "refund/sarcastic-praise.txt", expected: "NO_MATCH" },
    { name: "[hard] Positive review that ends asking for money back", fixture: "refund/mixed-wants-refund.txt", expected: "MATCH" },
  ],
};
