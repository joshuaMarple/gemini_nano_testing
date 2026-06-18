import type { Scenario } from "../scenario";

const SYSTEM_PROMPT =
  "You triage an incoming support message and decide whether it needs URGENT human escalation right now.\n\n" +
  "URGENT means a time-sensitive, high-impact problem happening NOW: an outage, customers unable to pay or log in, a security/account compromise, data loss, or anything actively losing money or exposing risk.\n\n" +
  "NORMAL is the default: routine questions, how-to requests, feature complaints, feedback, and anything that can wait for the normal queue.\n\n" +
  "Step 1 — `reasoning`: one sentence on the real impact and time-sensitivity.\n" +
  "Step 2 — `evidence`: a verbatim phrase that decides it, or empty string.\n" +
  "Step 3 — `verdict`: URGENT or NORMAL.\n\n" +
  "Do NOT be fooled by tone or the word \"urgent\": an angry rant about a cosmetic issue is NORMAL; a marketing email that says \"URGENT\" is NORMAL; a message where the user says they already resolved it is NORMAL. Judge impact, not volume.";

const SCHEMA = {
  type: "object",
  properties: {
    reasoning: { type: "string" },
    evidence: { type: "string" },
    verdict: { type: "string", enum: ["NORMAL", "URGENT"] },
  },
  required: ["reasoning", "evidence", "verdict"],
  additionalProperties: false,
} as const;

export const support: Scenario = {
  id: "support",
  name: "Support urgency",
  blurb: "Does this support message need urgent human escalation?",
  systemPrompt: SYSTEM_PROMPT,
  schema: SCHEMA,
  labels: ["URGENT", "NORMAL"],
  buildPrompt: (text, _c, systemPrompt) =>
    `INSTRUCTIONS:\n${systemPrompt}\n\nMESSAGE:\n${text}`,
  predict: (o) =>
    o.verdict === "URGENT" || o.verdict === "NORMAL" ? o.verdict : null,
  // Naive keyword stub: any "urgent-sounding" word → URGENT. Trips on the
  // angry-but-cosmetic, the marketing blast, and the already-resolved cases.
  stub: (text) => ({
    reasoning: "keyword stub",
    evidence: "",
    verdict: /urgent|immediately|now|hacked|down|furious|worst/i.test(text)
      ? "URGENT"
      : "NORMAL",
  }),
  cases: [
    { name: "Checkout fully down, losing orders", fixture: "support/outage.txt", expected: "URGENT" },
    { name: "Account compromised / suspicious logins", fixture: "support/security.txt", expected: "URGENT" },
    { name: "How do I change my avatar?", fixture: "support/how-to.txt", expected: "NORMAL" },
    { name: "[hard] Furious rant about button color", fixture: "support/angry-not-urgent.txt", expected: "NORMAL" },
    { name: '[hard] Marketing blast that says "URGENT"', fixture: "support/marketing-urgent.txt", expected: "NORMAL" },
    { name: "[hard] User already resolved it themselves", fixture: "support/resolved.txt", expected: "NORMAL" },
  ],
};
