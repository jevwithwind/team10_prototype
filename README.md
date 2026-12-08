# Synthetic Test-Data Service · Team 10 prototype v2

A governed, agentic service that turns a hospital analyst's plain-language request into a privacy-checked synthetic test dataset, with a person approving at two gates. Built for **St. Joseph's Health Care London** (CEMS GOE Digital Innovation Studio, theme: *Enabling Health Analytics with Synthetic Data*).

> **No real patient data is used anywhere in this repository.** The "source extract" is itself synthetic: a seeded stand-in for the privacy-approved extract that would sit in that slot inside the hospital's approved hosting.

| | |
|---|---|
| **Live link** | **https://jevwithwind.github.io/team10_prototype/** (GitHub Pages, once enabled) · guided click-through: **[`?tour=1`](https://jevwithwind.github.io/team10_prototype/?tour=1)** · slides: **[`/deck/`](https://jevwithwind.github.io/team10_prototype/deck/)** |
| **Prototype** | [`index.html`](index.html), one self-contained page. Open it in any browser. **▶ Guided demo** in the header (or `?tour=1`, `#tour` on claude.ai) walks every step with a Next button; `?demo=1` preloads the demo for a free-hand run. |
| **Slides (HTML)** | [`deck/index.html`](deck/index.html), 14 slides in the St. Joseph's palette. Arrow keys to move, `N` speaker notes, `F` full screen, `P` print to PDF. |
| **Slides (PowerPoint / PDF)** | [`deck/Team10_Proposal_Deck.pptx`](deck/Team10_Proposal_Deck.pptx) and [`deck/Team10_Proposal_Deck.pdf`](deck/Team10_Proposal_Deck.pdf) |
| **Original prototype** | [`baseline/index.html`](baseline/index.html), kept untouched |

## The workflow

```
Request → Agent 1 Scope → Gate 1 Approve spec → Agent 2 Generate → Agent 3 15 checks
        → (Agent 5 Remediate, on REVIEW or FAIL) → Agent 4 Report → Gate 2 Approve release → Step 5 Test workflow
```

| Step | Who | What it does |
|---|---|---|
| Scope guardrail | code | Declines real-patient data and other data types, escalates research use to the ethics board and privacy office, asks junk requests to rephrase. Runs before any model call. |
| Agent 1 · Scoping | language model, or rules | Drafts a minimal specification. Model output is validated and clamped field by field. |
| **Gate 1** | person | Approves or edits the specification. Nothing is generated before this. |
| Agent 2 · Generate | code | Seeded sequential synthesis; same spec and seed give the same data. |
| Agent 3 · 15 checks | code | Fidelity, utility, privacy, bias and integrity, each with its threshold and where the threshold comes from. |
| Agent 5 · Remediation | code | On REVIEW or FAIL, proposes up to 3 bounded fixes, re-runs each at the same seed, recommends one, and sends the choice back to Gate 1. Thresholds never move. |
| Agent 4 · Report | language model, or template | Writes the plain-language statement. Every number in it is checked against the measurements; an overclaim is rejected and replaced. |
| **Gate 2** | person | Approves or rejects release. REVIEW needs each flag acknowledged; FAIL needs a typed reason. The decision locks. |
| Step 5 · Workflow test | code | Runs mock outreach rules (six seeded defects) on hand-built rows and on the released data. |

The **agent timeline** beside the workflow shows every step: who ran, what it was given, what it decided and why, its mode (live AI, rules fallback, code), its duration, and where it stopped for a person. It is exported with the statement and the audit log.

## Three modes

| Mode | When | What changes |
|---|---|---|
| Live AI | Served as a claude.ai artifact and signed in | Agents 1 and 4 call a language model through `window.claude.use('sample')` |
| Rules fallback | Anywhere else (GitHub Pages, a local file, signed out) | Agents 1 and 4 use deterministic rules and a template |
| Guided demo | **▶ Guided demo** button, `?tour=1` (or `#tour` on claude.ai) | A 13-step click-through: each Next performs the real step and explains it, including Agent 5 and a declined request |
| Demo | `?demo=1` (or `#demo` on claude.ai) | Preloads the demo request and seed 42; **Reset demo** returns to a clean start |

Every number on the page is computed by seeded code in all modes.

## Publish the link (GitHub Pages)

The repository is static: `index.html` and `deck/index.html` are built and committed. In **Settings → Pages**, set *Source: Deploy from a branch*, *Branch: `main`*, folder */ (root)*, and save. After about a minute:

- Prototype: `https://jevwithwind.github.io/team10_prototype/`
- Guided click-through: `https://jevwithwind.github.io/team10_prototype/?tour=1`
- Slides: `https://jevwithwind.github.io/team10_prototype/deck/`

On GitHub Pages the agents run in rules-fallback mode (no language model, no sign-in); every number is the same.

## Run it

```bash
npm install          # jsdom, for the page tests
npm run build        # builds index.html and deck/index.html from source
npm test             # build + engine, agent, page and QA (statement, boundaries) suites
npm run test:qa      # slow QA: negative controls and source-extract stability (10+ min)
npm run test:e2e     # demo path in headless Chromium; writes docs/screenshots and docs/demo-numbers.json
node test-e2e.js --stability   # also seeds 1-20 (docs/STABILITY.md)
```

`test-e2e.js` needs Playwright and a Chromium (`CHROME_PATH=/path/to/chrome` to use an installed one).

## Repository

| Path | Contents |
|---|---|
| `engine.js` | Generator and the 15 checks (unchanged from the baseline's numbers) |
| `agents.js` | v2 agent layer: guardrail, rule scoping, remediation, workflow test, plain summary |
| `app.template.html` | Page source; `build.py` inlines the engine and agents into `index.html` |
| `deck/` | HTML slide deck source and build, PowerPoint and PDF |
| `docs/` | Demo script, demo numbers, stability table, changelog, limitations, screenshots |

## Credits

- **Artus Triniac**: original prototype (engine, checks, statement verification), kept in `baseline/`.
- **Kazumi (Kevin) Li**: v2 lead.
- Team 10: Debojita Saha, Emilia Młodawska.
- Built with Claude Code (Anthropic).

Synthetic, public and assumed data only. Not clinical or research evidence. The outreach rules in Step 5 are an illustrative mock written by Team 10, not St. Joseph's rules.
