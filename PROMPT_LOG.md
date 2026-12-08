# Prompt log (course requirement)

Representative prompts and short summaries of responses. No full transcripts.

| Date | Tool | Prompt (representative) | Response summary |
|---|---|---|---|
| Nov 2026 | Claude | Build a browser prototype of an agentic synthetic test-data service for hospital appointment data, with human gates and quality and privacy checks. (Artus, baseline) | Engine with sequential synthesis and 15 checks; statement verification; see `baseline/` |
| 7 Dec 2026 | Claude | Build the proposal deck with pptxgenjs in the client colours, 10 content slides, timed notes. | `deck/Team10_Proposal_Deck.pptx`, PDF via LibreOffice |
| 8 Dec 2026 | Claude Code | Recreate the prototype to a high standard, match the client colour scheme, and make an HTML presentation of the slides. | v2: palette, guardrail, Agent 5, Step 5, agent timeline, demo mode, tests, HTML deck |
| 8 Dec 2026 | Claude Code | Use the PPTX to rebuild the deck in PDF format within the repo. | Deck PPTX and LibreOffice PDF added under `deck/` |
| 8 Dec 2026 | Claude Code | Rebuild the repo for a polished delivery to the client; use pull requests. | README, docs, tests and this log; delivered as one pull request |

In the prototype, the language model only drafts the specification (Agent 1) and the statement (Agent 4). Every number comes from deterministic, seeded code and every number in a drafted statement is checked before it is shown.
