# Stability: the demo specification over seeds 1 to 20

Run with `node test-e2e.js --stability` in Chromium 158.0.8127.88 on 2026-12-08, fallback mode. Same specification as the demo (5,000 records, 5 named edge cases, minimum 25 each); only the seed changes. No threshold was changed for this run.

**Result: 17 PASS, 3 REVIEW, 0 FAIL.**

| Seed | Verdict | Checks flagged |
|---|---|---|
| 1 | PASS | — |
| 2 | PASS | — |
| 3 | PASS | — |
| 4 | REVIEW | Edge-case rates are not distorted REVIEW |
| 5 | PASS | — |
| 6 | REVIEW | Edge-case rates are not distorted REVIEW |
| 7 | PASS | — |
| 8 | PASS | — |
| 9 | PASS | — |
| 10 | PASS | — |
| 11 | PASS | — |
| 12 | PASS | — |
| 13 | PASS | — |
| 14 | PASS | — |
| 15 | REVIEW | No subgroup is misrepresented REVIEW |
| 16 | PASS | — |
| 17 | PASS | — |
| 18 | PASS | — |
| 19 | PASS | — |
| 20 | PASS | — |

A REVIEW is not a failure: it asks the analyst to read and acknowledge the flagged check before release. We report the 17 of 20 rather than pick a lucky seed. The demo uses seed 42 (PASS).
