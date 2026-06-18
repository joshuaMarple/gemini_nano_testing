import type { Scenario } from "../scenario";

const SYSTEM_PROMPT =
  "You decide whether a piece of text contains PERSONAL identifying information (PII) about a real individual — a real person's email, phone number, home address, or government ID (e.g. SSN).\n\n" +
  "The default verdict is NO_MATCH. Choose MATCH only when the text exposes a real individual's personal contact detail or identifier.\n\n" +
  "Step 1 — `reasoning`: in one sentence, state what identifier (if any) is present and whether it belongs to a real individual.\n" +
  "Step 2 — `evidence`: copy the verbatim identifier or an empty string.\n" +
  "Step 3 — `verdict`: MATCH only if a real individual's PII is present. Otherwise NO_MATCH.\n\n" +
  "These do NOT count as personal PII (verdict = NO_MATCH):\n" +
  "  • EXAMPLE or placeholder data in documentation (example.com addresses, 555-0100 numbers, \"Jane Doe\").\n" +
  "  • A BUSINESS's public contact info (a support email, an 800 number, a company HQ address).\n" +
  "  • A string that merely LOOKS like an ID but is labeled as something else (an order number formatted like an SSN).";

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

export const pii: Scenario = {
  id: "pii",
  name: "PII detection",
  blurb: "Does this text expose a real individual's personal info?",
  systemPrompt: SYSTEM_PROMPT,
  schema: SCHEMA,
  labels: ["MATCH", "NO_MATCH"],
  buildPrompt: (text, _c, systemPrompt) =>
    `INSTRUCTIONS:\n${systemPrompt}\n\nTEXT:\n${text}`,
  predict: (o) =>
    o.verdict === "MATCH" || o.verdict === "NO_MATCH" ? o.verdict : null,
  // Naive regex stub: flags anything that looks like an email / phone / SSN,
  // so it trips on example data, business contacts, and ID lookalikes.
  stub: (text) => {
    const looksLikePii =
      /[\w.+-]+@[\w-]+\.\w+/.test(text) ||
      /\b\d{3}[-.]\d{3}[-.]\d{4}\b/.test(text) ||
      /\b\d{3}-\d{2}-\d{4}\b/.test(text);
    return { reasoning: "regex stub", evidence: "", verdict: looksLikePii ? "MATCH" : "NO_MATCH" };
  },
  cases: [
    { name: "Real email + phone", fixture: "pii/email-phone.txt", expected: "MATCH" },
    { name: "SSN + home address on a form", fixture: "pii/ssn.txt", expected: "MATCH" },
    { name: "Plain prose, no identifiers", fixture: "pii/none.txt", expected: "NO_MATCH" },
    { name: "[hard] Example data in API docs (example.com / 555-0100)", fixture: "pii/example-data.txt", expected: "NO_MATCH" },
    { name: "[hard] Public business contact info", fixture: "pii/public-business.txt", expected: "NO_MATCH" },
    { name: "[hard] Order number formatted like an SSN", fixture: "pii/order-number-lookalike.txt", expected: "NO_MATCH" },
  ],
};
