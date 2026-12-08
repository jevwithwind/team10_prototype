# Demo script (about 2.5 to 3 minutes)

**Easiest:** press **▶ Guided demo** in the header (or open `?tour=1`). Each **Next** performs the step below and shows a one-paragraph explanation; the right arrow key also advances. The tour adds Agent 5 and a declined request at the end, and **Finish** resets the page.

**By hand:**

Open `https://jevwithwind.github.io/team10_prototype/?demo=1` (or `index.html?demo=1` locally) at 1920×1080. Between takes, click **Reset demo** in the header.

| # | Click | Voice-over (one line) | Expected screen |
|---|---|---|---|
| 1 | — | "Priya needs realistic test data for a workflow that goes live in six weeks." | Request card with the demo request; timeline empty |
| 2 | **Run scoping agent** | "First a guardrail checks the request is in scope, then Agent 1 drafts a minimal specification." | Green *In scope* box; Gate 1 card; timeline shows guardrail and Agent 1 |
| 3 | (point at Gate 1) | "Nothing is generated until Priya approves: 5,000 records, five awkward cases, seed 42." | Spec with forecast "11% edge cases, acceptable" |
| 4 | **Approve specification and generate** | "Agent 2 generates, Agent 3 runs 15 quality and privacy checks, in seconds." | Report card: *Fit for the stated use*, five plain answers all Yes |
| 5 | (scroll the checks) | "Every check shows its threshold and whether it is published or set by us." | Fidelity, utility, privacy, bias, integrity groups |
| 6 | **Run reporting agent** | "Agent 4 writes the statement; every number in it is checked against the measurements." | Gate 2 card, "✓ verified" |
| 7 | **Approve release** | "Priya releases it. The decision locks; to change it she must regenerate." | Released panel; Step 5 card |
| 8 | **Run workflow test** | "Her rules run on the data: hand-built rows find 0 or 5 defects, the synthetic data finds all 6, including one nobody asked for." | Bars 0 / 5 / 6; D6 called out |
| 9 | (optional) Reset, type `asdfgh` or "real patient records…", **Run scoping agent** | "Out-of-scope requests are declined or escalated, never generated." | Red *Declined* box routed to the Privacy Office |

Optional Agent 5 beat (30 s): after step 3, change Records to 2000 and approve. The verdict comes back REVIEW or FAIL; Agent 5 re-runs three bounded fixes at seed 42 and recommends one; **Use this spec** sends it back to Gate 1.
