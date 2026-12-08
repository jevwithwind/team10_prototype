/* test-engine.js — the original engine checks, carried forward to the v2 API. */
const SDE = require('./engine.js');

let failures = 0;
function check(name, cond, detail) {
  const ok = !!cond;
  if (!ok) failures++;
  console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail !== undefined ? '   [' + detail + ']' : ''));
}

const SPLIT = SDE.makeSplit();

console.log('\n=== 1. Source extract calibration ===');
console.log('calibrated intercept:', SDE.INTERCEPT.toFixed(4));
const src = SPLIT.source;
const rate = src.filter(r => r.attendance_outcome === 'No-show').length / src.length;
console.log('source rows:', src.length, ' overall no-show rate:', (rate * 100).toFixed(2) + '%');
check('no-show rate lands on the 12% anchor (±1.5pp)', Math.abs(rate - 0.12) < 0.015, (rate * 100).toFixed(2) + '%');
const outcomes = {};
for (const r of src) outcomes[r.attendance_outcome] = (outcomes[r.attendance_outcome] || 0) + 1;
console.log('outcome mix:', Object.entries(outcomes).map(([k, v]) => k + ' ' + (v / src.length * 100).toFixed(1) + '%').join(' | '));
check('source obeys every domain rule', SDE.ruleViolations(src).total === 0, SDE.ruleViolations(src).total);

console.log('\n=== 2. Signal is real and learnable ===');
const tr = SPLIT.train, ho = SPLIT.holdout;
const m = SDE.irls(SDE.encode(tr), SDE.labels(tr));
const aucReal = SDE.auc(SDE.predict(m, SDE.encode(ho)), SDE.labels(ho));
console.log('TRTR AUC on holdout:', aucReal.toFixed(4), ' holdout n =', ho.length);
check('real model has genuine discrimination (AUC > 0.65)', aucReal > 0.65, aucReal.toFixed(4));
check('real model is not absurdly perfect (AUC < 0.95)', aucReal < 0.95, aucReal.toFixed(4));
const named = SDE.FEATURE_NAMES.map((n, j) => ({ n, w: m.w[j + 1] }));
const top = named.slice().sort((a, b) => Math.abs(b.w) - Math.abs(a.w)).slice(0, 5);
console.log('strongest learned drivers:', top.map(t => t.n + ' ' + t.w.toFixed(3)).join(', '));
check('prior no-shows is a positive driver', named.find(x => x.n === 'prior no-shows').w > 0);
check('reminder sent is a negative driver', named.find(x => x.n === 'reminder sent').w < 0);
check('IRLS returns usable standard errors', m.se.every(s => isFinite(s) && s > 0));

console.log('\n=== 3. Full run ===');
const spec = {
  n_records: 2000, seed: 42,
  intended_use: 'Pre-go-live testing of an ambulatory no-show outreach and rebooking workflow',
  required_edge_cases: ['interpreter_no_show', 'accessible_transport_late_cancel', 'repeat_no_show', 'paediatric', 'long_distance'],
  edge_case_minimum: 25
};
const t0 = Date.now();
const res = SDE.run(spec, { split: SPLIT });
const ms = Date.now() - t0;
console.log('run time:', ms + ' ms   rows:', res.rows.length, '  edge-case rows:', res.topupCount, '  overall:', res.overall);
check('run completes under 8s', ms < 8000, ms + ' ms');
check('returns exactly the requested row count', res.rows.length === spec.n_records, res.rows.length);
check('synthetic obeys every domain rule', res.rules.total === 0, res.rules.total);

console.log('\n--- fidelity ---');
console.log('mean TVD:', res.fidelity.mean_tvd.toFixed(4), '(' + res.fidelity.tvd_ratio.toFixed(2) + '× floor)',
  ' pair TVD:', res.fidelity.mean_pair_tvd.toFixed(4), '(' + res.fidelity.pair_ratio.toFixed(2) + '× floor)',
  ' C2ST margin:', res.fidelity.c2st_margin.toFixed(3));
console.log('worst variables:', res.fidelity.per_variable.slice(0, 3).map(p => p.field + ' ' + p.tvd.toFixed(3)).join(', '));
check('a noise floor was computed for this sample size', !!res.fidelity.nullRef && res.fidelity.nullRef.n === res.rows.length);
check('the natural subset is measured separately when edge cases were added', !!res.fidelity.natural);

console.log('\n--- utility ---');
console.log('TSTR AUC:', res.utility.tstr_auc.toFixed(4), ' TRTR AUC:', res.utility.trtr_auc.toFixed(4),
  ' ratio:', (res.utility.ratio * 100).toFixed(1) + '%  CI [' + (res.utility.ratio_ci[0] * 100).toFixed(1) + '–' + (res.utility.ratio_ci[1] * 100).toFixed(1) + ']');
check('TSTR retains most of the real signal', res.utility.ratio > 0.80, (res.utility.ratio * 100).toFixed(1) + '%');
check('utility carries a confidence interval', res.utility.ratio_ci[1] > res.utility.ratio_ci[0]);
check('no driver is confidently backwards', res.utility.misleading_drivers === 0, res.utility.misleading_drivers);

console.log('\n--- privacy ---');
const p = res.privacy;
console.log('membership AUC:', p.membership_auc.toFixed(4), ' DCR ratio:', p.dcr_ratio.toFixed(3),
  ' exact matches:', p.exact_match_count, '(coincidence baseline ' + p.null_exact_count + ')', ' outlier hits:', p.outlier_hits);
check('membership signal near chance', p.membership_auc < 0.60, p.membership_auc.toFixed(4));
check('synthetic no closer than a non-member', p.dcr_ratio > 0.85, p.dcr_ratio.toFixed(3));
check('no wholesale copying', p.exact_match_rate < 0.01, (p.exact_match_rate * 100).toFixed(2) + '%');
check('exact matches are scored against a coincidence baseline', typeof p.null_exact_count === 'number');

console.log('\n--- verdicts ---');
for (const v of res.verdicts) console.log('  ' + v.status.padEnd(8) + v.label.padEnd(50) + v.display);
console.log('OVERALL:', res.overall);
check('every check carries a threshold and a provenance tag',
  res.verdicts.every(v => v.threshold && v.provenance), res.verdicts.filter(v => !v.provenance).map(v => v.id).join(','));

console.log('\n--- edge case coverage ---');
for (const c of res.coverage) console.log('  ' + c.label.padEnd(50) + 'total ' + String(c.count).padStart(4));
check('edge-case conditional rates are undistorted', res.edgeRates.every(e => e.too_small || e.within2se));

console.log('\n=== 4. Determinism ===');
const a = SDE.run(spec, { split: SPLIT }), b = SDE.run(spec, { split: SPLIT });
check('same seed gives identical rows', SDE.toCSV(a.rows) === SDE.toCSV(b.rows));
check('same seed gives identical fidelity', a.fidelity.mean_tvd === b.fidelity.mean_tvd);
const c = SDE.run(Object.assign({}, spec, { seed: 43 }), { split: SPLIT });
check('a different seed gives different data', SDE.toCSV(c.rows) !== SDE.toCSV(a.rows));

console.log('\n=== 5. Robustness ===');
const tiny = SDE.run({ n_records: 60, seed: 7, required_edge_cases: [], intended_use: 'x' }, { split: SPLIT });
console.log('n=60 -> overall', tiny.overall, ' tvd ratio', tiny.fidelity.tvd_ratio.toFixed(2));
check('small request does not crash', tiny.rows.length === 60);
const noEdge = SDE.run({ n_records: 500, seed: 9, required_edge_cases: [], intended_use: 'x' }, { split: SPLIT });
check('zero edge cases requested works', noEdge.coverage.length === 0 && noEdge.topupCount === 0);

console.log('\n=== 6. CSV export ===');
const csv = SDE.toCSV(res.rows.slice(0, 5));
console.log(csv.split('\n').slice(0, 2).join('\n'));
check('CSV header has all fields', csv.split('\n')[0].split(',').length === SDE.FIELDS.length + 3);
check('CSV marks the edge-case rows', /edge_case_topup/.test(csv.split('\n')[0]));

console.log('\n' + (failures === 0 ? 'ALL CHECKS PASSED' : failures + ' CHECK(S) FAILED'));
process.exit(failures === 0 ? 0 : 1);
