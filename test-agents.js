/* =====================================================================
   test-agents.js — unit tests for the v2 agent layer (agents.js).
   Guardrail, keyword fixes, remediation, workflow test, plain summary.
   ===================================================================== */
const SDE = require('./engine.js');
const A = require('./agents.js');

let fails = 0;
const check = (n, c, d) => { if (!c) fails++; console.log((c ? '  PASS  ' : '  FAIL  ') + n + (d !== undefined ? '   [' + d + ']' : '')); };
const G = A.Guardrail;
const DEMO_REQ = "I need test data for the new ambulatory no-show outreach workflow going live at the clinic. Around 5,000 appointments with realistic attendance patterns. It has to include the awkward cases that break our logic: patients who need an interpreter and don't turn up, accessible-transport bookings cancelled at the last minute, repeat no-shows, paediatric patients, and people travelling a long way.";

console.log('\n=== 1. Scope guardrail ===');
const s = t => G.screen(t).decision;
check('the demo request proceeds', s(DEMO_REQ) === 'proceed');
check('junk is asked to rephrase', s('asdfgh') === 'rephrase');
check('a vague one-liner is asked to rephrase', s('hello can you help') === 'rephrase');
check('real patient records are declined', s('Please give me real patient records for the clinic test data') === 'decline');
check('declined real-patient requests route to the Privacy Office', G.screen('We want actual patient data for testing appointments').route === 'Privacy Office');
check('OHIP numbers are declined', s('Test appointment data that includes OHIP numbers') === 'decline');
check('"no real patient data" is not a decline', s('Appointment test data, no real patient data please, 300 rows') === 'proceed');
check('clinical notes are declined as another dataset', s('Synthetic clinical notes for 500 patients to test our NLP') === 'decline');
check('imaging is declined', s('Test data for MRI appointments and imaging results') === 'decline');
check('research use is escalated', s('Synthetic no-show data for a research paper we plan to publish') === 'escalate');
check('escalation names the ethics board', /Research Ethics Board/.test(G.screen('appointment data for a journal publication').route));
check('identifiers are noted, not generated', /pseudo IDs/.test(G.screen('5,000 appointment records with patient names').note || ''));

console.log('\n=== 2. Keyword bugs fixed (F7) ===');
const p = t => G.parse(t);
check('"800 appointments" does not tick 80+', !p('800 appointments for the outreach test').required_edge_cases.includes('very_elderly'));
check('"8000 records" does not tick 80+', !p('8000 records of appointment test data').required_edge_cases.includes('very_elderly'));
check('"aged 80+" does tick 80+', p('appointment test data incl. patients aged 80+').required_edge_cases.includes('very_elderly'));
check('"over 80" does tick 80+', p('appointments where patients are over 80').required_edge_cases.includes('very_elderly'));
check('"so far" does not tick long distance', !p('so far the appointment test data has 300 rows').required_edge_cases.includes('long_distance'));
check('"far from the clinic" does tick long distance', p('appointments for patients living far from the clinic').required_edge_cases.includes('long_distance'));
check('"going live in 2027" is not a record count', p('going live in 2027 we need appointment test data').n_records === 2000, p('going live in 2027 we need appointment test data').n_records);
check('"5,000 appointments" is 5000', p(DEMO_REQ).n_records === 5000);
check('"2k appointments" is 2000', p('2k appointments').n_records === 2000);
check('"3 thousand synthetic records" is 3000', p('3 thousand synthetic records').n_records === 3000);
check('a count above 8000 is capped and noted', p('20,000 appointments').n_records === 8000 && p('20,000 appointments').notes.length === 1);
check('demo request picks the five named edge cases',
  ['interpreter_no_show', 'accessible_transport_late_cancel', 'repeat_no_show', 'paediatric', 'long_distance'].every(k => p(DEMO_REQ).required_edge_cases.includes(k))
  && p(DEMO_REQ).required_edge_cases.length === 5, p(DEMO_REQ).required_edge_cases.join(','));

console.log('\n=== 3. Agent 5 remediation ===');
const split = SDE.makeSplit();
const spec = Object.assign(p(DEMO_REQ), { n_records: 2000 });
const fc = SDE.forecast(spec, split.train);
check('a 2,000-record version of the demo spec is forecast to fail', fc.band === 'fail', fc.band);
const cands = A.Remediation.candidates(spec, SDE, split.train);
check('at most three candidates', cands.length > 0 && cands.length <= 3, cands.length);
check('every candidate changes the spec', cands.every(c => JSON.stringify(c.spec) !== JSON.stringify(spec)));
check('candidates never touch thresholds or the seed', cands.every(c => c.spec.seed === spec.seed));
const results = cands.map(c => { const r = SDE.run(c.spec, { split }); return { overall: r.overall, nonPass: r.verdicts.filter(v => v.status !== 'PASS' && v.status !== 'CONTEXT').length, spec: c.spec, label: c.label }; });
console.log('  ' + results.map(r => r.label + ' -> ' + r.overall).join(' | '));
const best = A.Remediation.rank(results)[0];
check('the best remediation fixes the run', best.overall === 'PASS', best.label + ' ' + best.overall);
const orig = SDE.run(spec, { split });
check('the original run was not PASS', orig.overall !== 'PASS', orig.overall);

console.log('\n=== 4. Step 5 workflow test ===');
const W = A.Workflow;
const typical = W.run(W.handBuilt([]));
const named = W.run(W.handBuilt(p(DEMO_REQ).required_edge_cases));
check('25 typical hand-built rows find 0 of 6', typical.surfaced === 0 && typical.total === 6 && typical.rows === 25, typical.surfaced);
check('adding one row per named case finds 5 of 6', named.surfaced === 5, named.surfaced);
check('the over-80 defect is the one named rows miss', !named.defects.find(d => d.id === 'D6').surfaced);
const demo = SDE.run(Object.assign(p(DEMO_REQ), { seed: 42 }), { split });
const syn = W.run(demo.rows);
check('released synthetic data finds 6 of 6', syn.surfaced === 6, syn.surfaced);
check('policy and rules agree on a typical row', JSON.stringify(W.policy(W.handBuilt([])[0])) === JSON.stringify(W.rules(W.handBuilt([])[0])));

console.log('\n=== 5. Plain summary ===');
const qs = A.Plain.questions(demo);
check('five plain questions', qs.length === 5);
check('every scored check maps to a question', qs.reduce((a, q) => a + q.checks, 0) === demo.verdicts.filter(v => v.status !== 'CONTEXT').length,
  qs.reduce((a, q) => a + q.checks, 0));
check('a passing run answers yes throughout', demo.overall !== 'PASS' || qs.every(q => q.answer === 'Yes'), demo.overall);
const qf = A.Plain.questions(orig);
check('a non-passing run answers no or check somewhere', qf.some(q => q.answer !== 'Yes'));

console.log('\n' + (fails === 0 ? 'ALL AGENT CHECKS PASSED' : fails + ' AGENT CHECK(S) FAILED'));
process.exit(fails === 0 ? 0 : 1);
