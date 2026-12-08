# Limitations

From the baseline, still true:

1. **Synthetic, not evidence.** Output is for software testing only; it is not clinical or research evidence and describes no real person.
2. **A stand-in source.** The source extract is synthetic. Fidelity and privacy are measured against it; a real deployment repeats them against a privacy-approved extract.
3. **Privacy tests are proxies.** Membership inference, distance to closest record, outlier echo and the rare-and-close rate are not a formal guarantee such as differential privacy.
4. **Project-set thresholds.** Only the 0.09 identity-disclosure benchmark and k = 5 are published; the rest were calibrated on negative controls and need the privacy office's agreement.
5. **Assumed reference profile.** Age, clinic, sex mix, interpreter (6%), transport (9%) and reminder (78%) rates are assumptions a clinic expert must confirm.
6. **One engine at a time.** A seed reproduces data byte for byte within one browser engine; Node and other engines can differ in the last digits.
7. **One row is one appointment.** There is no patient history across appointments.

New in v2:

8. **The guardrail is keyword-based.** It catches common phrasings of real-patient, other-dataset and research requests, and asks unclear requests to rephrase. A determined user could phrase around it; in production it would sit behind authenticated, logged access and the privacy office's intake.
9. **Agent 5 searches a small, fixed space** (more records, lower minimum, drop the costliest edge case). It does not invent new kinds of fix.
10. **Step 5 uses a mock.** The outreach rules and their six defects were written by Team 10 to show the method. Real rules would be loaded from the workflow under test.
11. **Success numbers.** Time to test data and requests enabled are assumptions for a business case; only the defects-found number is measured, and only against the mock.
12. **Live AI path.** The orchestration itself is code; the language model drafts the specification and the statement only. The live-model path is covered by a mocked test, and should be checked by hand once published.
