# Demo numbers

Every number the deck or the video quotes, as the prototype shows it. Reproduce with `npm run build && node test-e2e.js --stability`; the raw output is [`demo-numbers.json`](demo-numbers.json).

**Engine:** Chromium 158 (headless), rules fallback mode. **Spec:** `?demo=1` default request: 5,000 records, 5 named edge cases (interpreter no-show, accessible-transport late cancel, repeat no-show, paediatric, long distance), minimum 25 each, **seed 42**. **Date:** 8 Dec 2026.

| Number | Value | Where it appears |
|---|---|---|
| Overall verdict | PASS, "Fit for the stated use" | Slides 4, 6 |
| Scored checks passed | 14 of 14 (15th, sparse quasi-identifier cells, is reported as context, not scored) | Slide 6 |
| Utility (predictive power kept) | 97.1%, 95% interval 94.3–100.3% | Slide 6 ("97%") |
| Membership-attack AUC | 0.487 (0.50 = chance) | Slide 6 ("0.49") |
| Source records reproduced | 0 exact, 0 identical | Slide 6 |
| Edge-case rows added | 549 of 5,000 (11.0%) | Prototype report |
| Workflow test, defects found of 6 | 25 hand-built rows: 0 · + 1 row per named case: 5 · 5,000 synthetic rows: 6 | Slides 3, 6 |
| Seeds 1–20, demo spec | 17 PASS, 3 REVIEW, 0 FAIL | Slide 6 ("17 of 20") |
| Generation + 15 checks | 3.6 s in headless Chromium on a shared CI container (2.5 s on a laptop, 7 Dec) | Slide 4 |

**Engine note.** Node and Chromium can differ in the last digits (`Math.log`/`exp`/`cos` rounding). The page orders edge cases as listed on screen; a run in Node with another order gives different draws (for example utility 99.4%). Quote the browser numbers above.
