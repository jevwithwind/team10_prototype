# Prompt log (course requirement)

Representative prompts and short summaries of responses. No full transcripts.

| Date | Tool | Prompt (representative) | Response summary |
|---|---|---|---|
| Nov 2026 | Claude | Build a browser prototype of an agentic synthetic test-data service for hospital appointment data, with human gates and quality and privacy checks. (Artus, baseline) | Engine with sequential synthesis and 15 checks; statement verification; see `baseline/` |
| 7 Dec 2026 | Claude | Build the proposal deck with pptxgenjs in the client colours, 10 content slides, timed notes. | `deck/Team10_Proposal_Deck.pptx`, PDF via LibreOffice |
| 8 Dec 2026 | Claude Code | Recreate the prototype to a high standard, match the client colour scheme, and make an HTML presentation of the slides. | v2: palette, guardrail, Agent 5, Step 5, agent timeline, demo mode, tests, HTML deck |
| 8 Dec 2026 | Claude Code | Use the PPTX to rebuild the deck in PDF format within the repo. | Deck PPTX and LibreOffice PDF added under `deck/` |
| 8 Dec 2026 | Claude Code | Rebuild the repo for a polished delivery to the client; use pull requests. | README, docs, tests and this log; delivered as one pull request |
| 8 Dec 2026 | Claude Code | Make the prototype a link we can click through to demonstrate how the process works at each step. | Guided tour (`?tour=1`), GitHub Pages setup (`.nojekyll`, README steps) |
| 8 Dec 2026 | Claude Code | Keep the prompt log for the course; send the client only the GitHub material, no Claude links. | Log kept; deck, README and docs now point to the GitHub repo and its Pages link |
| 8 Dec 2026 | Claude Code | Write a 4-person, 5-minute script for the prototype video, on the structure of the v1 script. | Script shared with the team; not part of this repository |
| 8 Dec 2026 | Claude Code | Remake the deck within 10 slides in total. | PPTX, PDF and HTML deck cut to 10 slides; team names on the title slide; AI-use note moved to the sources slide |

In the prototype, the language model only drafts the specification (Agent 1) and the statement (Agent 4). Every number comes from deterministic, seeded code and every number in a drafted statement is checked before it is shown.
