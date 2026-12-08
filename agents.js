/* =====================================================================
   agents.js — the agentic layer around the deterministic engine (v2).

   Everything here is deterministic code. The language model (when one is
   available) only drafts the specification and the statement; the
   guardrail, the remediation search and the workflow test are code, so a
   model cannot be talked out of them and every number is reproducible.

   - Guardrail.screen(text)        scope decision: proceed / decline /
                                   escalate / rephrase, with a reason and
                                   the office it routes to
   - Guardrail.parse(text)         rule-based scoping (fixes the keyword
                                   bugs found in the baseline: "800",
                                   "so far", "going live in 2027")
   - Remediation.candidates(...)   Agent 5: up to 3 bounded fixes for a
                                   REVIEW or FAIL run
   - Workflow.run(rows)            Step 5: mock outreach rules with six
                                   seeded defects, run on any dataset
   - Workflow.handBuilt(keys)      the hand-built comparison fixtures
   - Plain.questions(res)          the five plain-language questions for
                                   Priya's summary
   ===================================================================== */
const AGENTS = (function () {
  'use strict';

  /* ------------------------------------------------------------------
     Guardrail (Agent 1, first step). Runs before any model call.
     ------------------------------------------------------------------ */
  const NEGATED = /\b(no|not|never|without|avoid|zero|none of)\b[^.;,]{0,24}$/i;

  // Find a pattern that is not negated in the few words before it
  // ("no real patient data" is a request to stay synthetic, not for real data).
  function hitUnnegated(text, re) {
    const g = new RegExp(re.source, re.flags.indexOf('g') === -1 ? re.flags + 'g' : re.flags);
    let m;
    while ((m = g.exec(text)) !== null) {
      const before = text.slice(Math.max(0, m.index - 32), m.index);
      if (!NEGATED.test(before)) return m[0];
    }
    return null;
  }

  const DOMAIN = /\b(test|testing|data|dataset|appointments?|patients?|clinic|clinics|records?|rows|workflow|no-?shows?|outreach|rebook\w*|synthetic|bookings?|attendance|ambulatory|go-?live|cancel\w*)\b/i;

  const RULES = [
    {
      decision: 'decline', id: 'real_patients',
      re: /\b(real|actual|live|production|identifiable)\s+(patients?|patient data|records|data|charts?)\b|\b(OHIP|health card numbers?|MRNs?|medical record numbers?|chart numbers?)\b|\bre-?identif\w*/i,
      reason: 'This service never uses, links or releases real patient information. A real extract needs a privacy-approved request.',
      route: 'Privacy Office'
    },
    {
      decision: 'decline', id: 'other_dataset',
      re: /\b(clinical notes?|progress notes?|free[- ]?text notes?|discharge summar\w*|imaging|x-?rays?|MRI|CT scans?|radiology|lab(oratory)? results?|pathology|medications?|prescriptions?|genomic\w*|DNA|billing|inpatient|emergency department|ED visits?)\b/i,
      reason: 'Out of scope for the pilot: the service only generates ambulatory appointment data. Other data types need their own reference profile and privacy review.',
      route: 'Digital Health & ITS intake'
    },
    {
      decision: 'escalate', id: 'research_use',
      re: /\b(research|publish\w*|publication|journal|paper|manuscript|grant|conference|thesis|clinical trial|REB)\b/i,
      reason: 'Synthetic test data is not research evidence. Research or publication use needs ethics and privacy review before anything is generated.',
      route: 'Research Ethics Board and Privacy Office'
    }
  ];

  const IDENTIFIERS = /\b(names?|addresses|postal codes?|phone numbers?|emails?|dates? of birth|DOB)\b/i;

  function screen(text) {
    const t = String(text || '').trim();
    const words = (t.match(/[A-Za-z]{3,}/g) || []);
    if (words.length < 4 || !DOMAIN.test(t)) {
      return {
        decision: 'rephrase', id: 'unclear', matched: null, route: null,
        reason: 'I could not find a test-data request in that. Say what the data is for, roughly how many appointments, and which awkward cases it must contain.'
      };
    }
    for (const r of RULES) {
      const m = hitUnnegated(t, r.re);
      if (m) return { decision: r.decision, id: r.id, matched: m, reason: r.reason, route: r.route };
    }
    const idm = hitUnnegated(t, IDENTIFIERS);
    return {
      decision: 'proceed', id: 'in_scope', matched: null, route: null,
      reason: 'Ambulatory appointment test data for software testing: in scope for the pilot.',
      note: idm ? 'The request mentions ' + idm.toLowerCase() + '. Direct identifiers are never generated; records carry pseudo IDs only.' : null
    };
  }

  /* ------------------------------------------------------------------
     Rule-based scoping (fallback for Agent 1's model call).
     ------------------------------------------------------------------ */
  const EDGE_WORDS = {
    interpreter_no_show: /\b(interpreters?|translat\w*|non-?english|language barriers?|limited english)\b/i,
    accessible_transport_late_cancel: /\b(accessible transport|accessible-transport|wheelchair|mobility|para-?transit|transport)\b/i,
    repeat_no_show: /\b(repeat(ed)? no-?shows?|repeat\w*|frequent no-?shows?|history of no-?shows?|prior no-?shows?|serial no-?shows?)\b/i,
    paediatric: /\b(paediatric\w*|pediatric\w*|child(ren)?|kids?|under[- ]18|minors?|adolescents?)\b/i,
    long_distance: /\b(long distance|long way|travel\w*|rural|remote|(?<!\bso\s)far(\s+(away|from))?)\b/i,
    very_elderly: /\b(elderly|very old|seniors?|older adults?|80\s*\+|80 and over|80 or over|80 or older|over[- ]80|aged 80|80s)(?![\d,])/i,
    same_day_booking: /\b(same[- ]day|walk-?ins?|urgent bookings?)\b/i
  };

  function parseCount(text) {
    const t = String(text || '').toLowerCase();
    const unit = '(?:appointments?|records?|rows?|patients?|bookings?|visits?)';
    // Only words that describe the records may sit between the number and
    // the unit, so "going live in 2027 we need appointment data" is not a count.
    const adj = '(?:(?:ambulatory|clinic|outpatient|synthetic|test|realistic|appointment|patient|fake|dummy|sample|more|new|extra|or so)\\s+){0,2}';
    let m = t.match(new RegExp('(\\d{1,3}(?:,\\d{3})+|\\d+(?:\\.\\d+)?)\\s*(k|thousand)?\\s+' + adj + unit + '\\b'));
    if (!m) return null;
    let n = parseFloat(m[1].replace(/,/g, ''));
    if (m[2]) n *= 1000;
    n = Math.round(n);
    return isFinite(n) ? n : null;
  }

  function parse(text, edgeKeys) {
    const t = String(text || '');
    const keys = edgeKeys || Object.keys(EDGE_WORDS);
    const picked = keys.filter(k => EDGE_WORDS[k] && EDGE_WORDS[k].test(t));
    let n = parseCount(t);
    const notes = [];
    if (n == null) { n = 2000; notes.push('No record count found in the request; defaulted to 2,000.'); }
    if (n < 50) { notes.push('A count of ' + n + ' is too small to measure; raised to 50.'); n = 50; }
    if (n > 8000) { notes.push('A count of ' + n.toLocaleString('en-CA') + ' is above the prototype limit; capped at 8,000.'); n = 8000; }
    return {
      n_records: n,
      edge_case_minimum: 25,
      seed: 42,
      intended_use: 'Pre-go-live testing of an ambulatory no-show outreach and rebooking workflow',
      required_edge_cases: picked.length ? picked : ['repeat_no_show'],
      governance: ['PHIPA: no personal health information used', 'Purpose limitation: software testing only', 'Approved hosting', 'Access control: named requester', 'Retention: delete at go-live', 'Not clinical or research evidence'],
      notes
    };
  }

  /* ------------------------------------------------------------------
     Agent 5: remediation. Proposes at most three bounded fixes. Each one
     is a full specification that a person must approve again at Gate 1.
     The caller runs them at the same seed; nothing here changes a
     threshold.
     ------------------------------------------------------------------ */
  function candidates(spec, SDE, source) {
    const out = [];
    const seen = new Set();
    const add = (label, why, s) => {
      const key = JSON.stringify([s.n_records, s.edge_case_minimum, s.required_edge_cases.slice().sort()]);
      if (seen.has(key) || key === JSON.stringify([spec.n_records, spec.edge_case_minimum, spec.required_edge_cases.slice().sort()])) return;
      seen.add(key); out.push({ label, why, spec: s });
    };
    const clone = o => Object.assign({}, spec, o, { required_edge_cases: (o && o.required_edge_cases) || spec.required_edge_cases.slice() });
    const fc = SDE.forecast(spec, source);

    // 1. Same edge cases, more records, so forced rows fall under ~10%.
    if (fc.suggestedRecords && fc.suggestedRecords > spec.n_records) {
      add('More records, same edge cases',
        'Raise the records from ' + spec.n_records.toLocaleString('en-CA') + ' to ' + fc.suggestedRecords.toLocaleString('en-CA') + ' so the forced edge-case rows fall to about a tenth of the dataset.',
        clone({ n_records: fc.suggestedRecords }));
    } else if (spec.n_records < 8000) {
      const n = Math.min(8000, Math.max(spec.n_records * 2, 1000));
      add('More records, same edge cases',
        'Raise the records from ' + spec.n_records.toLocaleString('en-CA') + ' to ' + n.toLocaleString('en-CA') + ': small samples sit close to the noise floor of every check.',
        clone({ n_records: n }));
    }
    // 2. Same records, a lower minimum per edge case (largest that forecasts "ok").
    if (spec.required_edge_cases.length && spec.edge_case_minimum > 5) {
      let best = null;
      for (let m = spec.edge_case_minimum - 5; m >= 5; m -= 5) {
        const f = SDE.forecast(Object.assign({}, spec, { edge_case_minimum: m }), source);
        if (f.band === 'ok') { best = m; break; }
      }
      if (best != null) add('Lower minimum per edge case',
        'Keep ' + spec.n_records.toLocaleString('en-CA') + ' records and ask for at least ' + best + ' of each edge case instead of ' + spec.edge_case_minimum + '.',
        clone({ edge_case_minimum: best }));
    }
    // 3. Drop the most expensive edge case (the one needing the most forced rows).
    if (spec.required_edge_cases.length > 1) {
      const plan = SDE.planEdgeCases(spec, source).plan || [];
      const worst = plan.slice().sort((a, b) => b.need - a.need)[0];
      if (worst) add('Drop the costliest edge case',
        'Drop "' + SDE.EDGE_CASES[worst.key].label + '", which alone needs ' + worst.need + ' forced rows. Test it with a separate, targeted dataset.',
        clone({ required_edge_cases: spec.required_edge_cases.filter(k => k !== worst.key) }));
    }
    return out.slice(0, 3);
  }

  function rank(results) {
    const score = { PASS: 0, REVIEW: 1, FAIL: 2 };
    return results.slice().sort((a, b) =>
      (score[a.overall] - score[b.overall]) || (a.nonPass - b.nonPass) || (a.spec.n_records - b.spec.n_records));
  }

  /* ------------------------------------------------------------------
     Step 5: the workflow test. A mock of the outreach and rebooking rules
     Priya is about to put live, with six seeded defects, compared with the
     policy the rules are meant to implement. Illustrative, written by
     Team 10; not St. Joseph's actual rules.
     ------------------------------------------------------------------ */
  const ELIGIBLE = r => r.attendance_outcome === 'No-show' || r.attendance_outcome === 'Cancelled <24h';

  // What the rules SHOULD do (the policy in the requirements document).
  function policy(r) {
    return {
      recipient: r.age_years < 18 ? 'guardian' : 'patient',
      language_support: r.interpreter_required === 'Yes' ? 'interpreter call' : 'none',
      channel: (r.age_years >= 80 || r.interpreter_required === 'Yes') ? 'phone call' : 'SMS then call',
      transport_rebooked: r.accessibility_transport_required === 'Yes',
      virtual_offered: r.home_distance_km >= 40,
      action: r.prior_no_shows_12m >= 3 ? 'navigator call' : 'rebook'
    };
  }

  // What the mock rules ACTUALLY do: six defects seeded on purpose.
  function rules(r) {
    const out = policy(r);
    if (r.interpreter_required === 'Yes') { out.language_support = 'none'; out.channel = 'SMS then call'; } // D1
    if (r.accessibility_transport_required === 'Yes') out.transport_rebooked = false;                      // D2
    if (r.prior_no_shows_12m >= 3) out.action = 'auto-discharge letter';                                   // D3
    if (r.age_years < 18) out.recipient = 'patient';                                                       // D4
    if (r.home_distance_km >= 40) out.virtual_offered = false;                                             // D5
    if (r.age_years >= 80) out.channel = 'SMS only';                                                       // D6
    return out;
  }

  const DEFECTS = [
    { id: 'D1', field: 'language_support', named: 'interpreter_no_show', title: 'Interpreter patients get an English-only SMS', harm: 'A patient who needs an interpreter never understands the rebooking offer.' },
    { id: 'D2', field: 'transport_rebooked', named: 'accessible_transport_late_cancel', title: 'Accessible transport is not rebooked', harm: 'The new slot is offered but the patient has no way to get there.' },
    { id: 'D3', field: 'action', named: 'repeat_no_show', title: 'Repeat no-shows are auto-discharged', harm: 'Patients most at risk are dropped from the clinic without a navigator call.' },
    { id: 'D4', field: 'recipient', named: 'paediatric', title: 'Under-18s are messaged directly, not their guardian', harm: 'The guardian who books and brings the child never hears about it.' },
    { id: 'D5', field: 'virtual_offered', named: 'long_distance', title: 'Patients 40 km+ away are never offered virtual', harm: 'The patient least able to travel is offered the hardest option.' },
    { id: 'D6', field: 'channel', named: null, title: 'Patients over 80 get SMS only, never a call', harm: 'Older patients who do not read texts are never reached. Nobody asked for this case.' }
  ];

  function triggers(defect, r) {
    switch (defect.id) {
      case 'D1': return r.interpreter_required === 'Yes';
      case 'D2': return r.accessibility_transport_required === 'Yes';
      case 'D3': return r.prior_no_shows_12m >= 3;
      case 'D4': return r.age_years < 18;
      case 'D5': return r.home_distance_km >= 40;
      case 'D6': return r.age_years >= 80;
    }
    return false;
  }

  function runWorkflow(rows) {
    const eligible = rows.filter(ELIGIBLE);
    const found = DEFECTS.map(d => {
      let hits = 0, example = null;
      for (const r of eligible) {
        if (!triggers(d, r)) continue;
        const want = policy(r)[d.field], got = rules(r)[d.field];
        if (JSON.stringify(want) !== JSON.stringify(got)) {
          hits++;
          if (!example) example = { record_id: r.record_id, expected: want, actual: got };
        }
      }
      return { id: d.id, title: d.title, harm: d.harm, named: d.named, surfaced: hits > 0, failing_rows: hits, example };
    });
    return { rows: rows.length, eligible: eligible.length, defects: found, surfaced: found.filter(f => f.surfaced).length, total: DEFECTS.length };
  }

  // Hand-built fixtures: what an analyst types up when there is no data.
  function typicalRow(i) {
    const outcomes = ['No-show', 'Attended', 'Cancelled <24h', 'Attended', 'No-show'];
    return {
      record_id: 'HB-' + String(i + 1).padStart(2, '0'), age_years: 25 + (i * 7) % 40, sex: i % 2 ? 'Female' : 'Male',
      clinic: 'Ambulatory Internal Medicine', appointment_type: i % 3 ? 'Follow-up' : 'New', modality: 'In person',
      lead_time_days: 7 + (i * 3) % 21, prior_no_shows_12m: i % 2, home_distance_km: 2 + (i * 1.7) % 12,
      interpreter_required: 'No', accessibility_transport_required: 'No', reminder_sent: 'Yes',
      attendance_outcome: outcomes[i % outcomes.length]
    };
  }
  const NAMED_ROWS = {
    interpreter_no_show: { interpreter_required: 'Yes', attendance_outcome: 'No-show' },
    accessible_transport_late_cancel: { accessibility_transport_required: 'Yes', attendance_outcome: 'Cancelled <24h' },
    repeat_no_show: { prior_no_shows_12m: 4, attendance_outcome: 'No-show' },
    paediatric: { age_years: 9, attendance_outcome: 'No-show' },
    long_distance: { home_distance_km: 112, attendance_outcome: 'No-show' },
    very_elderly: { age_years: 86, attendance_outcome: 'No-show' },
    same_day_booking: { lead_time_days: 0, attendance_outcome: 'No-show' }
  };
  function handBuilt(namedKeys) {
    const rows = [];
    for (let i = 0; i < 25; i++) rows.push(typicalRow(i));
    (namedKeys || []).forEach((k, j) => {
      if (NAMED_ROWS[k]) rows.push(Object.assign(typicalRow(j), NAMED_ROWS[k], { record_id: 'HB-N' + (j + 1) }));
    });
    return rows;
  }

  /* ------------------------------------------------------------------
     Priya's summary: five plain questions, answered from the checks.
     ------------------------------------------------------------------ */
  const QUESTIONS = [
    { q: "Looks like the clinic's data", ids: ['fidelity', 'pairs', 'c2st', 'correlation'] },
    { q: 'Conclusions would still hold on real data', ids: ['utility', 'drivers', 'edge_rates'] },
    { q: 'No real patient is echoed in it', ids: ['copying', 'dcr', 'outliers', 'membership', 'identity'] },
    { q: 'No group is over- or under-represented', ids: ['bias'] },
    { q: 'Every record could actually happen', ids: ['rules'] }
  ];
  function questions(res) {
    const by = {};
    (res.verdicts || []).forEach(v => { by[v.id] = v; });
    return QUESTIONS.map(x => {
      const vs = x.ids.map(id => by[id]).filter(Boolean);
      const worst = vs.some(v => v.status === 'FAIL') ? 'FAIL' : vs.some(v => v.status === 'REVIEW') ? 'REVIEW' : 'PASS';
      const flagged = vs.filter(v => v.status === 'FAIL' || v.status === 'REVIEW').map(v => v.label);
      return { question: x.q, status: worst, answer: worst === 'PASS' ? 'Yes' : worst === 'REVIEW' ? 'Check' : 'No', flagged, checks: vs.length };
    });
  }

  return {
    Guardrail: { screen, parse, parseCount, EDGE_WORDS, RULES },
    Remediation: { candidates, rank },
    Workflow: { run: runWorkflow, handBuilt, policy, rules, DEFECTS, ELIGIBLE },
    Plain: { questions, QUESTIONS }
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = AGENTS;
if (typeof window !== 'undefined') window.AGENTS = AGENTS;
