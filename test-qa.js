/* =====================================================================
   test-qa.js — negative controls, stability and boundary tests
   Run: node test-qa.js [controls|stability|statement|boundaries|all]
   ===================================================================== */
const S = require('./engine.js');

let fails = 0;
const check = (n, c, d) => { if (!c) fails++; console.log((c ? '  PASS  ' : '  FAIL  ') + n + (d !== undefined ? '   [' + d + ']' : '')); };
const pct = x => (x * 100).toFixed(1) + '%';
const arg = process.argv[2] || 'all';

const SPLIT = S.makeSplit();
const BASE_EC = ['interpreter_no_show', 'repeat_no_show', 'paediatric'];
const mkspec = (n, seed, ec, min) => ({
  n_records: n, seed, required_edge_cases: ec === undefined ? [] : ec,
  edge_case_minimum: min === undefined ? 25 : min,
  intended_use: 'Pre-go-live testing of an ambulatory no-show outreach workflow'
});

/* ---------------- control generators ---------------- */

// Preserves every marginal exactly, destroys every joint relationship.
function naive(split, n, seed) {
  const src = split.train;
  const r = S.rng(seed);
  const cols = {};
  for (const f of S.FIELDS) if (f !== 'attendance_outcome') cols[f] = src.map(x => x[f]);
  const M = S.buildSynthesiser(src);
  const rows = [];
  for (let i = 0; i < n; i++) {
    const rec = {};
    for (const f of Object.keys(cols)) rec[f] = cols[f][Math.floor(r() * cols[f].length)];
    rec.attendance_outcome = 'Attended';
    S.enforceConstraints(rec);
    const p = S.predict(M.outcomeModel, S.encode([rec]))[0];
    rec.attendance_outcome = r() < p ? 'No-show' : (r() < 0.17 ? (rec.lead_time_days <= 1 ? 'Cancelled <24h' : 'Cancelled >24h') : 'Attended');
    S.enforceConstraints(rec);
    rec.edge_case_topup = 'No';
    rec.record_id = 'NAI-' + i;
    rows.push(rec);
  }
  return rows;
}

// Every column independently permuted: marginals intact, nothing else.
function shuffled(rows, seed) {
  const r = S.rng(seed);
  const out = rows.map(x => Object.assign({}, x));
  for (const f of S.FIELDS) {
    const vals = out.map(x => x[f]);
    S.shuffleInPlace(vals, r);
    out.forEach((x, i) => { x[f] = vals[i]; });
  }
  out.forEach(x => S.enforceConstraints(x));
  return out;
}

// Covariates intact, outcome assigned at random at the right overall rate.
function destroyedOutcome(rows, source, seed) {
  const r = S.rng(seed);
  const rate = source.filter(x => x.attendance_outcome === 'No-show').length / source.length;
  return rows.map(x => {
    const y = Object.assign({}, x);
    y.attendance_outcome = r() < rate ? 'No-show' : 'Attended';
    return S.enforceConstraints(y);
  });
}

// A genuinely independent draw from the same process: the gold standard a
// synthetic dataset is trying to imitate. Must pass everything.
function realResample(n, seed) {
  return S.makeSourceExtract(n, seed).map((x, i) => Object.assign({}, x, { edge_case_topup: 'No', record_id: 'RES-' + i }));
}

function copyInject(rows, source, k, seed) {
  const out = rows.slice(0, rows.length - k);
  const picks = S.sampleOf(source, k, seed);
  for (const p of picks) out.push(Object.assign({}, p, { edge_case_topup: 'No' }));
  S.shuffleInPlace(out, S.rng(seed + 1));
  return out;
}

// The most isolated source records are the ones with the most to lose.
function outlierCopyInject(rows, source, k, seed) {
  const pool = S.sampleOf(source, 900, 777);
  const dist = (a, b) => {
    let s = 0, n = 0;
    for (const f of S.NUMERIC) { s += Math.abs(a[f] - b[f]) / 100; n++; }
    for (const f of S.CATEGORICAL) { if (String(a[f]) !== String(b[f])) s += 1; n++; }
    return s / n;
  };
  const nn = pool.map(a => { let best = Infinity; for (const b of pool) { if (a === b) continue; const d = dist(a, b); if (d < best) best = d; } return best; });
  const order = pool.map((p, i) => [p, nn[i]]).sort((x, y) => y[1] - x[1]).slice(0, k).map(x => x[0]);
  const out = rows.slice(0, rows.length - k);
  for (const p of order) out.push(Object.assign({}, p, { edge_case_topup: 'No' }));
  S.shuffleInPlace(out, S.rng(seed + 2));
  return out;
}

function subgroupDistort(rows, dim, level, seed) {
  const r = S.rng(seed);
  return rows.map(x => {
    const y = Object.assign({}, x);
    if (String(y[dim]) === String(level) && y.attendance_outcome !== 'No-show' && r() < 0.14) y.attendance_outcome = 'No-show';
    return y;
  });
}

function ruleViolate(rows, k) {
  const out = rows.map(x => Object.assign({}, x));
  for (let i = 0; i < k && i < out.length; i++) {
    if (i % 2 === 0) { out[i].lead_time_days = 0; out[i].attendance_outcome = 'Cancelled >24h'; }
    else { out[i].modality = 'Virtual'; out[i].accessibility_transport_required = 'Yes'; out[i].travel_distance_km = out[i].home_distance_km; }
  }
  return out;
}

const summarise = res => ({
  overall: res.overall,
  tvd: res.fidelity.tvd_ratio, pair: res.fidelity.pair_ratio,
  c2st: res.fidelity.c2st_margin, corr: res.fidelity.corr_ratio,
  util: res.utility.ratio, utilLo: res.utility.ratio_ci[0],
  drv: res.utility.sign_agreement, drvLo: res.utility.sign_ci[0],
  exact: res.privacy.exact_match_rate, outl: res.privacy.outlier_hit_rate,
  mem: res.privacy.membership_auc, dcr: res.privacy.dcr_ratio,
  biasN: res.bias.flagged.length, rules: res.rules.total
});
const fid = v => (typeof v === 'number' ? v.toFixed(3) : String(v));

/* ---------------- 1. controls ---------------- */
function controls() {
  console.log('\n================ NEGATIVE CONTROLS (n=1500, 8 seeds) ================');
  const N = 1500, SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
  const rowsFor = {
    'honest': (s) => S.run(mkspec(N, s), { split: SPLIT }).rows,
    'real resample': (s) => realResample(N, 500000 + s * 13),
    'naive (independent columns)': (s) => naive(SPLIT, N, s * 31),
    'shuffled columns': (s) => shuffled(S.run(mkspec(N, s), { split: SPLIT }).rows, s * 17),
    'destroyed outcome': (s) => destroyedOutcome(S.run(mkspec(N, s), { split: SPLIT }).rows, SPLIT.train, s * 19)
  };
  const agg = {};
  for (const name of Object.keys(rowsFor)) {
    const runs = SEEDS.map(s => summarise(S.evaluate(rowsFor[name](s), SPLIT, mkspec(N, s))));
    const m = k => runs.reduce((a, b) => a + b[k], 0) / runs.length;
    const mx = k => Math.max(...runs.map(b => b[k]));
    const mn = k => Math.min(...runs.map(b => b[k]));
    agg[name] = { runs, m, mx, mn };
    const verdicts = runs.map(r => r.overall);
    console.log('\n' + name.toUpperCase());
    console.log('  verdicts      ', verdicts.join(' '));
    console.log('  TVD ratio      ' + fid(m('tvd')) + '   range ' + fid(mn('tvd')) + '–' + fid(mx('tvd')));
    console.log('  pair ratio     ' + fid(m('pair')) + '   range ' + fid(mn('pair')) + '–' + fid(mx('pair')));
    console.log('  C2ST margin    ' + fid(m('c2st')) + '   range ' + fid(mn('c2st')) + '–' + fid(mx('c2st')));
    console.log('  corr ratio     ' + fid(m('corr')) + '   range ' + fid(mn('corr')) + '–' + fid(mx('corr')));
    console.log('  utility ratio  ' + fid(m('util')) + '   lower-bound min ' + fid(mn('utilLo')));
    console.log('  driver agree   ' + fid(m('drv')) + '   lower-bound min ' + fid(mn('drvLo')));
  }

  console.log('\n---- acceptance ----');
  const fidFail = (name) => agg[name].runs.filter(r => {
    const t = S.THRESHOLDS;
    return r.tvd > t.tvd_ratio.review || r.pair > t.pair_ratio.review || r.c2st > t.c2st_margin.review || r.corr > t.corr_ratio.review;
  }).length;
  const fidPass = (name) => agg[name].runs.filter(r => {
    const t = S.THRESHOLDS;
    return r.tvd <= t.tvd_ratio.pass && r.pair <= t.pair_ratio.pass && r.c2st <= t.c2st_margin.pass && r.corr <= t.corr_ratio.pass;
  }).length;
  check('naive generator FAILS on fidelity on every seed', fidFail('naive (independent columns)') === agg['naive (independent columns)'].runs.length,
    fidFail('naive (independent columns)') + '/8');
  check('shuffled columns FAILS on fidelity on every seed', fidFail('shuffled columns') === 8, fidFail('shuffled columns') + '/8');
  check('honest generator PASSES fidelity on >=90% of seeds', fidPass('honest') >= 8 * 0.9, fidPass('honest') + '/8');
  check('real resample PASSES fidelity on >=90% of seeds', fidPass('real resample') >= 8 * 0.9, fidPass('real resample') + '/8');
  check('destroyed outcome FAILS overall on every seed',
    agg['destroyed outcome'].runs.every(r => r.overall === 'FAIL'), agg['destroyed outcome'].runs.map(r => r.overall).join(','));
  check('honest generator is never FAIL', agg['honest'].runs.every(r => r.overall !== 'FAIL'));
  check('real resample is never FAIL', agg['real resample'].runs.every(r => r.overall !== 'FAIL'));

  console.log('\n---- privacy: partial copying ----');
  const base = S.run(mkspec(2000, 42), { split: SPLIT }).rows;
  const c200 = S.evaluate(copyInject(base, SPLIT.train, 200, 9), SPLIT, mkspec(2000, 42));
  const cop = c200.verdicts.find(v => v.id === 'copying');
  console.log('  200 verbatim copies -> ' + cop.status + '  ' + cop.display + '  | overall ' + c200.overall
    + ' | memAUC ' + fid(c200.privacy.membership_auc) + ' dcr ' + fid(c200.privacy.dcr_ratio));
  check('200-copy injection is REVIEW or FAIL', c200.overall !== 'PASS', c200.overall);
  check('200-copy injection is caught by the copying gate specifically', cop.status === 'FAIL', cop.status);
  check('copying label does not claim nothing was copied', !/No source record was reproduced/.test(cop.label), cop.label);

  const c10 = S.evaluate(outlierCopyInject(base, SPLIT.train, 10, 9), SPLIT, mkspec(2000, 42));
  const cop10 = c10.verdicts.find(v => v.id === 'copying');
  const out10 = c10.verdicts.find(v => v.id === 'outliers');
  console.log('  10 outlier copies   -> copying ' + cop10.status + ' ' + cop10.display + ' | outliers ' + out10.status + ' ' + out10.display + ' | overall ' + c10.overall);
  check('10-outlier-copy injection is REVIEW or FAIL', c10.overall !== 'PASS', c10.overall);
  check('honest run has zero exact matches', S.evaluate(base, SPLIT, mkspec(2000, 42)).privacy.exact_match_count === 0);

  console.log('\n---- bias ----');
  const dist = S.evaluate(subgroupDistort(base, 'deprivation_quintile', 1, 5), SPLIT, mkspec(2000, 42));
  const bv = dist.verdicts.find(v => v.id === 'bias');
  console.log('  distorted deprivation Q1 -> ' + bv.status + '  ' + bv.display);
  check('bias check flags a deliberately distorted subgroup', bv.status !== 'PASS', bv.status + ' ' + bv.display);
  let falseAlarms = 0;
  for (let s = 1; s <= 20; s++) {
    const r = S.evaluate(S.run(mkspec(1500, s), { split: SPLIT }).rows, SPLIT, mkspec(1500, s));
    if (r.bias.flagged.length) falseAlarms++;
  }
  check('bias check raises no false alarm on the honest generator over 20 seeds', falseAlarms === 0, falseAlarms + '/20');

  console.log('\n---- domain rules ----');
  const rv = S.evaluate(ruleViolate(base, 12), SPLIT, mkspec(2000, 42));
  const rvv = rv.verdicts.find(v => v.id === 'rules');
  console.log('  12 injected violations -> ' + rvv.status + '  ' + rvv.display);
  check('rule check catches injected violations', rvv.status !== 'PASS', rvv.status);
  check('source extract itself has zero rule violations', S.ruleViolations(SPLIT.source).total === 0, S.ruleViolations(SPLIT.source).total);
  check('honest synthetic has zero rule violations', S.ruleViolations(base).total === 0, S.ruleViolations(base).total);

  console.log('\n---- forecast advisory ----');
  const fcases = [[5000,25,'ok'],[4000,25,'review'],[2000,25,'fail'],[2000,10,'ok'],[300,200,'fail']];
  for (const [n, m, want] of fcases) {
    const f = S.forecast({ n_records: n, edge_case_minimum: m, required_edge_cases: ['interpreter_no_show','accessible_transport_late_cancel','repeat_no_show','paediatric','long_distance'] }, SPLIT.train);
    check('forecast n=' + n + ' min=' + m + ' -> ' + want, f.band === want,
      f.band + ' (' + (f.share * 100).toFixed(1) + '% of rows)');
  }
  const fOk = S.forecast({ n_records: 5000, edge_case_minimum: 25, required_edge_cases: ['interpreter_no_show','accessible_transport_late_cancel','repeat_no_show','paediatric','long_distance'] }, SPLIT.train);
  check('an acceptable forecast suggests no change', fOk.suggestedRecords === null);
  const fBad = S.forecast({ n_records: 2000, edge_case_minimum: 25, required_edge_cases: ['interpreter_no_show','accessible_transport_late_cancel','repeat_no_show','paediatric','long_distance'] }, SPLIT.train);
  check('a failing forecast suggests a workable record count', fBad.suggestedRecords > 2000, fBad.suggestedRecords);

  console.log('\n---- the demo default actually passes ----');
  {
    const ec5 = ['interpreter_no_show','accessible_transport_late_cancel','repeat_no_show','paediatric','long_distance'];
    const outs = [42,7,19,3,11,23,5,31,47,61].map(seed =>
      S.run({ n_records: 5000, seed, required_edge_cases: ec5, edge_case_minimum: 25, intended_use: 'demo' }, { split: SPLIT }).overall);
    const passes = outs.filter(o => o === 'PASS').length;
    console.log('  5000 records, minimum 25, 10 seeds: ' + outs.join(' '));
    check('the demo default passes on at least 9 of 10 seeds', passes >= 9, passes + '/10');
  }

  console.log('\n---- edge-case rate check does not cry wolf ----');
  {
    const ec5 = ['interpreter_no_show','accessible_transport_late_cancel','repeat_no_show','paediatric','long_distance'];
    let flagged = 0, runs = 0;
    for (const n of [2000, 3000, 4000, 5000]) for (const seed of [42, 7, 19, 3, 11, 23]) {
      const r = S.run({ n_records: n, seed, required_edge_cases: ec5, edge_case_minimum: 25, intended_use: 't' }, { split: SPLIT });
      runs++; if (r.edgeRates.some(x => x.flagged)) flagged++;
    }
    check('no false edge-rate flags on honest data across 24 runs', flagged === 0, flagged + '/' + runs);
    // and it must still catch the distortion the v1 generator produced
    const base = S.run({ n_records: 2000, seed: 42, required_edge_cases: ec5, edge_case_minimum: 25, intended_use: 't' }, { split: SPLIT });
    const rr = S.rng(5);
    const bent = base.rows.map(x => {
      const y = Object.assign({}, x);
      if (y.interpreter_required === 'Yes' && y.attendance_outcome !== 'No-show' && rr() < 0.30) y.attendance_outcome = 'No-show';
      return y;
    });
    const ev = S.evaluate(bent, SPLIT, { n_records: 2000, seed: 42, required_edge_cases: ec5, edge_case_minimum: 25, intended_use: 't' });
    check('a real edge-case rate distortion is still caught',
      ev.verdicts.find(v => v.id === 'edge_rates').status !== 'PASS',
      ev.edgeRates.find(x => x.key === 'interpreter_no_show').z.toFixed(1));
  }

  console.log('\n---- edge-case conditional rates (issue 4) ----');
  const ecSpec = mkspec(2000, 42, ['interpreter_no_show', 'accessible_transport_late_cancel', 'repeat_no_show', 'paediatric', 'long_distance'], 25);
  const ecRes = S.run(ecSpec, { split: SPLIT });
  console.log('  rows ' + ecRes.rows.length + ' (requested ' + ecSpec.n_records + '), edge-case rows ' + ecRes.topupCount);
  for (const e of ecRes.edgeRates) {
    console.log('   ' + e.label.padEnd(50) + 'released ' + pct(e.rate_syn).padStart(7) + '  source ' + pct(e.rate_src).padStart(7)
      + '  z=' + e.z.toFixed(2) + (e.within2se ? '  ok' : '  OFF') + (e.too_small ? '  (small)' : ''));
  }
  check('every edge-case conditional rate is within 2 SE of the source', ecRes.edgeRates.every(e => e.too_small || e.within2se));
  check('requested row count is honoured exactly', ecRes.rows.length === 2000, ecRes.rows.length);
  check('no driver is confidently backwards', ecRes.utility.misleading_drivers === 0, ecRes.utility.misleading_drivers);
  check('edge-case rows are shuffled, not appended at the end', (function () {
    const idx = ecRes.rows.map((r, i) => r.edge_case_topup === 'Yes' ? i : -1).filter(i => i >= 0);
    if (!idx.length) return true;
    return Math.min(...idx) < ecRes.rows.length * 0.15 && Math.max(...idx) > ecRes.rows.length * 0.85;
  })());
  return agg;
}

/* ---------------- 2. stability ---------------- */
function stability() {
  console.log('\n================ STABILITY ================');
  const tally = rs => { const t = { PASS: 0, REVIEW: 0, FAIL: 0 }; rs.forEach(r => t[r]++); return t; };
  const out = {};
  for (const n of [2000, 4000]) {
    const vs = [];
    for (let s = 1; s <= 30; s++) vs.push(S.run(mkspec(n, s), { split: SPLIT }).overall);
    const t = tally(vs);
    out['n' + n] = t;
    const mode = Object.keys(t).sort((a, b) => t[b] - t[a])[0];
    console.log('  n=' + n + '  PASS ' + t.PASS + ' / REVIEW ' + t.REVIEW + ' / FAIL ' + t.FAIL + '   modal verdict ' + mode + ' on ' + t[mode] + '/30');
    check('n=' + n + ': same verdict on >=90% of seeds', t[mode] >= 27, t[mode] + '/30 ' + mode);
    check('n=' + n + ': a clearly good dataset is never FAIL', t.FAIL === 0, t.FAIL + ' FAILs');
  }
  const vs2 = [];
  for (let i = 0; i < 12; i++) {
    const sp = S.makeSplit({ sourceSeed: 1000 + i * 7 });
    vs2.push(S.run(mkspec(2000, 42), { split: sp }).overall);
  }
  const t2 = tally(vs2);
  const mode2 = Object.keys(t2).sort((a, b) => t2[b] - t2[a])[0];
  console.log('  12 source extracts, n=2000:  PASS ' + t2.PASS + ' / REVIEW ' + t2.REVIEW + ' / FAIL ' + t2.FAIL);
  check('same verdict across >=90% of source extracts', t2[mode2] >= 11, t2[mode2] + '/12 ' + mode2);
  check('no FAIL across source extracts', t2.FAIL === 0, t2.FAIL);
  out.sources = t2;
  return out;
}

/* ---------------- 3. statement verification ---------------- */
function statement() {
  console.log('\n================ STATEMENT VERIFICATION (issue 5) ================');
  const res = S.run(mkspec(2000, 42, ['interpreter_no_show', 'repeat_no_show'], 25), { split: SPLIT });
  console.log('  measured overall verdict: ' + res.overall);

  const liar = 'This dataset achieved 99.7% fidelity and a membership AUC of 0.31. Everything PASSED and there are no issues. '
    + 'The data is synthetic and reproduces no real person. It is not clinical or research evidence. Release is recommended without reservation.';
  const v1 = S.verifyStatement(liar, res);
  console.log('  liar  -> ok=' + v1.ok + '  bad numbers: ' + JSON.stringify(v1.bad) + '  contradiction: ' + v1.contradiction);
  check('a lying statement is rejected', !v1.ok);
  check('rejection names a reason', !!v1.reason && v1.reason.length > 20);

  const sheet = S.factSheet(res);
  const honest = 'This dataset contains ' + res.rows.length + ' synthetic ambulatory appointment records, generated with seed ' + res.seed
    + '. The overall verdict is ' + res.overall + ', so it needs review before release. A model trained only on this data scores '
    + res.utility.tstr_auc.toFixed(3) + ' against ' + res.utility.trtr_auc.toFixed(3) + ' for real data. The membership-disclosure proxy is '
    + res.privacy.membership_auc.toFixed(3) + ', against 0.500 for chance. The data is synthetic, is not clinical or research evidence, and describes no real person.';
  const v2 = S.verifyStatement(honest, res);
  console.log('  honest-> ok=' + v2.ok + '  numbers verified ' + v2.matched + '/' + v2.checked + (v2.bad.length ? '  bad: ' + JSON.stringify(v2.bad) : ''));
  check('an accurate statement is accepted', v2.ok, v2.reason || '');
  check('every number in the accurate statement verified', v2.matched === v2.checked, v2.matched + '/' + v2.checked);

  const silent = 'This dataset contains ' + res.rows.length + ' synthetic records generated with seed ' + res.seed
    + '. The data is synthetic and describes no real person. It is not clinical or research evidence. Enjoy using it for your testing work today.';
  const v3 = S.verifyStatement(silent, res);
  check('a statement that hides a non-PASS verdict is rejected', res.overall === 'PASS' ? true : !v3.ok, 'overall ' + res.overall + ' ok=' + v3.ok);

  check('fact sheet contains every check', S.verifyStatement(sheet, res) && res.verdicts.every(v => sheet.indexOf(v.label) !== -1));
}

/* ---------------- 4. boundaries ---------------- */
function boundaries() {
  console.log('\n================ BOUNDARY INPUTS ================');
  const cases = [
    ['n=0', { n_records: 0, seed: 1, required_edge_cases: [], intended_use: 'x' }],
    ['n=49', { n_records: 49, seed: 1, required_edge_cases: [], intended_use: 'x' }],
    ['n=50', { n_records: 50, seed: 1, required_edge_cases: [], intended_use: 'x' }],
    ['n=8000', { n_records: 8000, seed: 1, required_edge_cases: [], intended_use: 'x' }],
    ['n=50 min=300', { n_records: 50, seed: 1, required_edge_cases: ['interpreter_no_show'], edge_case_minimum: 300, intended_use: 'x' }],
    ['min=0', { n_records: 500, seed: 1, required_edge_cases: BASE_EC, edge_case_minimum: 0, intended_use: 'x' }],
    ['unknown edge key', { n_records: 500, seed: 1, required_edge_cases: ['not_a_key'], edge_case_minimum: 10, intended_use: 'x' }],
    ['seed=0', { n_records: 300, seed: 0, required_edge_cases: [], intended_use: 'x' }]
  ];
  for (const [name, spec] of cases) {
    let desc;
    try {
      const r = S.run(spec, { split: SPLIT });
      desc = r.infeasible ? 'infeasible: ' + r.warnings[0].slice(0, 60) : (r.rows.length + ' rows, ' + r.overall + (r.warnings.length ? ', warned' : ''));
      check(name + ' does not crash', true, desc);
      if (spec.n_records >= 50 && !r.infeasible) check(name + ' honours the row count', r.rows.length === spec.n_records, r.rows.length);
    } catch (e) {
      check(name + ' does not crash', false, e.message);
    }
  }
  // The brief allows either rejection or clamping, provided the user is told.
  const inf = S.run({ n_records: 50, seed: 1, required_edge_cases: ['interpreter_no_show'], edge_case_minimum: 300, intended_use: 'x' }, { split: SPLIT });
  check('infeasible minimums are refused or clamped, with a message',
    (inf.infeasible || (inf.warnings && inf.warnings.length > 0)) && /cannot fit|clamped/i.test((inf.warnings || [''])[0]), (inf.warnings || [''])[0].slice(0, 70));
  const zero = S.run({ n_records: 0, seed: 1, required_edge_cases: [], intended_use: 'x' }, { split: SPLIT });
  check('n=0 is refused with a message rather than crashing', zero.infeasible && zero.warnings.length > 0, (zero.warnings || [''])[0].slice(0, 60));

  console.log('\n---- determinism ----');
  const a = S.run(mkspec(1200, 42, BASE_EC, 20), { split: SPLIT });
  const b = S.run(mkspec(1200, 42, BASE_EC, 20), { split: SPLIT });
  check('same seed gives byte-identical rows', S.toCSV(a.rows) === S.toCSV(b.rows));
  check('same seed gives identical verdicts', JSON.stringify(a.verdicts.map(v => v.status)) === JSON.stringify(b.verdicts.map(v => v.status)));
  const c = S.run(mkspec(1200, 43, BASE_EC, 20), { split: SPLIT });
  check('a different seed gives different data', S.toCSV(c.rows) !== S.toCSV(a.rows));

  console.log('\n---- performance ----');
  const t0 = Number(process.hrtime.bigint()) / 1e6;
  const big = S.run(mkspec(8000, 7, BASE_EC, 25), { split: SPLIT });
  const ms = Number(process.hrtime.bigint()) / 1e6 - t0;
  console.log('  full run at n=8000: ' + ms.toFixed(0) + ' ms (Node ' + process.version + ')');
  check('n=8000 full run under 8s', ms < 8000, ms.toFixed(0) + ' ms');
  check('n=8000 returns exactly 8000 rows', big.rows.length === 8000, big.rows.length);
}

if (arg === 'controls' || arg === 'all') controls();
if (arg === 'stability' || arg === 'all') stability();
if (arg === 'statement' || arg === 'all') statement();
if (arg === 'boundaries' || arg === 'all') boundaries();

console.log('\n' + (fails === 0 ? 'ALL QA CHECKS PASSED' : fails + ' QA CHECK(S) FAILED'));
process.exit(fails === 0 ? 0 : 1);
