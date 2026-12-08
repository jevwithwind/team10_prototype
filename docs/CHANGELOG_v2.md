# Changelog: baseline → v2

Kept: the engine, all 15 checks and their thresholds, statement verification, the FAIL override, the REVIEW acknowledgements, the forecast, the audit log, the reproducibility note. No threshold was changed. The baseline build is in `baseline/index.html`.

| Change | Why |
|---|---|
| St. Joseph's palette (blue #0071CE, navy #005A95, orange #F68D2D), Calibri/Carlito, 16 px minimum body text | Client colour scheme; legible on video at 1920×1080 |
| No web fonts or CDN loads | The page renders offline and inside the artifact sandbox |
| Scope guardrail (decline / escalate / rephrase, with the office it routes to) | The scoping agent never declined anything; junk requests produced data |
| Rule scoping moved to `agents.js`; keyword bugs fixed | "800" ticked 80+, "so far" matched "far", "going live in 2027" set 2,027 records |
| Agent timeline panel | Makes each agent's input, decision, reason, mode, duration and human gate visible, including to signed-out viewers |
| Summary for Priya at the top of the report | One verdict, five plain-language answers, three success numbers (two labelled as assumptions, one measured) |
| Agent 5 · Remediation | On REVIEW or FAIL, up to three bounded fixes re-run at the same seed; the choice returns to Gate 1 |
| Step 5 · Workflow test | The "run the task" step: mock outreach rules with six seeded defects, hand-built rows vs released data |
| Gate integrity: decisions lock; Reject after Approve and double Approve are impossible | The baseline allowed both |
| Regenerate clears the report, statement, release, remediation and workflow test | A stale workflow result could stay on screen and in the export |
| `?demo=1` and Reset | Repeatable video takes |
| Downloads work outside claude.ai (browser download fallback) | The baseline disabled downloads on GitHub Pages |
| Export adds the agent timeline, remediation and workflow test | The export matches the screen |
| Tests: `test-agents.js`, page pass 3, `test-e2e.js` (Chromium) | One test per fix; the 8 s budget is now gated in a real browser |
| `deck/`: HTML slides, PowerPoint and PDF | Single delivery for the client |
| Guided demo (`▶ Guided demo`, `?tour=1`): 13-step click-through that runs each real step | A demo anyone can click through from a link, without a script |
| `.nojekyll`; GitHub Pages instructions | A public link with no build step |
