# Testing an app built on Gemini Nano

A small, self-contained example of how to test features that depend on
Chrome's **on-device Gemini Nano** (the `LanguageModel` Prompt API). The
non-determinism of a language model gets split across two test layers:

| Layer | Covers | Tool | File |
|------|--------|------|------|
| **Unit** | the deterministic glue around the model — prompt build, JSON parsing, label extraction, fail-soft | Vitest, with an injected fake model | [`src/scenario.test.ts`](src/scenario.test.ts) |
| **Eval grid** | the model's *judgment* — measured, not asserted | a browser page that runs every prompt variant × every labeled case | [`src/eval/grid.ts`](src/eval/grid.ts) |

The seam that makes both possible is [`src/lm.ts`](src/lm.ts): one tiny
accessor for the `LanguageModel` global. Production reads the global; tests
inject a fake across the same interface.

> An integration/e2e layer (e.g. Playwright driving the real built app) is
> the third tier in a full setup — left out here to keep the focus on the
> eval grid.

## Scenarios

The grid ships with five scenarios (pick one from the dropdown). Each is
just data: a system prompt, a JSON response schema, a label extractor, and
a list of labeled cases — see [`src/scenarios/`](src/scenarios). The shared
engine that runs them is [`src/scenario.ts`](src/scenario.ts).

| Scenario | Question | Labels |
|----------|----------|--------|
| **Refund intent** | Does this review say the writer wants their money back, now? | MATCH / NO_MATCH |
| **Page-watcher** | Is this CONDITION currently true on the page? (condition varies per case — ported from [chrommander](https://github.com/)) | MATCH / NO_MATCH |
| **PII detection** | Does this text expose a real individual's personal info? | MATCH / NO_MATCH |
| **Support urgency** | Does this support message need urgent escalation? | URGENT / NORMAL |
| **Sentiment** | Overall stance of the author | positive / negative / neutral |

Every scenario carries `[hard]` adversarial cases — text that *looks* like a
match but isn't (a refund *policy* question, example PII in docs, a marketing
blast that says "URGENT", sarcasm, a stock at exactly the threshold). Those
rows are the whole point: tweak the prompt, re-run, and watch whether a fix
for one case regressed others. The score is a regression suite for your
prompt.

If Chrome doesn't expose the Prompt API, the grid falls back to a **naive
stub** per scenario (keyword/lexicon matching) so it still runs — and
instructively fails the `[hard]` rows, which is the visual argument for why a
real model earns its place.

## Running the grid

Cells run **sequentially** (one Nano call at a time). On-device Nano is a
single model on one accelerator, so a worker pool bought almost nothing
(measured ~1.6× at 4-wide) while making the display noisier — not worth it.

Controls:

- **Runs/case (1–10)** — run each case N times to surface non-determinism.
  A cell shows `k/N`; green = all pass, red = all fail, **amber = flaky**
  (some pass, some fail). Same prompt, different answers across runs is the
  thing you want to catch before shipping.
- **Scenario → "All scenarios"** — renders every scenario's grid stacked on
  one page and fills them in place, so nothing scrolls out of view.
- **Download CSV** — one row per attempt
  (`scenario,case,expected,variant,run,got,pass,reasoning,evidence`) for the
  whole last run, so you can pivot pass-rates and flakiness in a spreadsheet.

## Run it

```bash
npm install
npm test        # unit tests (no browser, no model)
npm run dev     # open the eval grid, pick a scenario, click "Run grid"
```

For real Nano results in `npm run dev`, use Chrome with the built-in Prompt
API available (recent Chrome + the on-device model downloaded; see Chrome's
"Built-in AI" docs). Otherwise the grid uses the naive stub.

## Live grid (GitHub Pages)

Pushing to `main` builds and publishes the grid via
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml). One-time
setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

Note: the hosted page only does real classification on browsers that expose
the Prompt API; everyone else sees the naive-stub fallback.
