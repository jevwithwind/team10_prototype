/* =====================================================================
   Synthetic Test-Data Service — computation engine (v2, post-QA)
   Team 10 · CEMS GOE Digital Innovation Studio · St. Joseph's Health Care London

   All generation, fidelity, utility, privacy, bias and rule numbers are
   computed here, deterministically, from a seed. No language model touches
   any number. Same spec + same seed => byte-identical output.
   ===================================================================== */

const SDE = (function () {
  'use strict';

  /* ---------- 1. Deterministic PRNG ---------- */
  function rng(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function randn(r) {
    let u = 0, v = 0;
    while (u === 0) u = r();
    while (v === 0) v = r();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  function pick(r, values, weights) {
    let total = 0; for (let i = 0; i < weights.length; i++) total += weights[i];
    let x = r() * total;
    for (let i = 0; i < values.length; i++) { x -= weights[i]; if (x <= 0) return values[i]; }
    return values[values.length - 1];
  }
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  function shuffleInPlace(arr, r) {
    for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = arr[i]; arr[i] = arr[j]; arr[j] = t; }
    return arr;
  }

  /* ---------- 2. Reference profile (provenance on every parameter) ---------- */
  const REFERENCE = {
    target_no_show_rate: {
      value: 0.12, provenance: 'sourced',
      note: 'Within published Canadian ranges: 7.8% across Quebec academic family medicine teaching units (Can Fam Physician 2020); 10%-25% across Quebec and Saskatchewan clinics, 11% Newfoundland, 20-30% Alberta (CMAJ 2020).'
    },
    sex: { values: ['Female', 'Male', 'Other / unspecified'], weights: [0.54, 0.45, 0.01], provenance: 'assumption', note: 'Ambulatory populations skew modestly female. Confirm against the clinic’s own case mix.' },
    age_band: { values: ['0-17', '18-34', '35-49', '50-64', '65-79', '80+'], weights: [0.04, 0.14, 0.17, 0.25, 0.27, 0.13], provenance: 'assumption', note: 'Older skew reflects a specialised adult ambulatory and rehabilitation case mix.' },
    clinic: { values: ['Ambulatory Internal Medicine', 'Rheumatology', 'Rehabilitation Follow-up', 'Mental Health Outpatient', 'Urgent Care Follow-up'], weights: [0.30, 0.16, 0.24, 0.17, 0.13], provenance: 'assumption', note: 'Illustrative mix drawn from the five St. Joseph’s sites in the client introduction deck.' },
    appointment_type: { values: ['New', 'Follow-up', 'Procedure'], weights: [0.28, 0.62, 0.10], provenance: 'assumption' },
    modality: { values: ['In person', 'Virtual', 'Phone'], weights: [0.72, 0.20, 0.08], provenance: 'assumption' },
    deprivation_quintile: { values: [1, 2, 3, 4, 5], weights: [0.20, 0.20, 0.20, 0.20, 0.20], provenance: 'assumption', note: 'Stands in for an area-level measure such as the Ontario Marginalization Index. Modelled as uniform; a real catchment would not be.' },
    interpreter_required: { rate: 0.06, provenance: 'assumption' },
    accessibility_transport_required: { rate: 0.09, provenance: 'assumption', note: 'Applies to in-person appointments only; a virtual or phone appointment needs no transport.' },
    reminder_sent: { rate: 0.78, provenance: 'assumption' }
  };

  // Directions supported by the literature: younger, poorer, further away and a
  // history of missed appointments all raise the risk; a longer booking horizon
  // raises it. Travel distance only bites for in-person appointments, which is
  // why the model uses travel distance rather than where the patient lives.
  const THETA = {
    age_c: -0.35, prior_no_shows: 0.55, deprivation: 0.18, lead_time: 0.012,
    travel: 0.008, modality_virtual: -0.25, modality_phone: -0.40,
    type_new: 0.30, type_procedure: -0.35, reminder: -0.45,
    interpreter: 0.25, accessibility: 0.30
  };

  const AGE_BAND_RANGE = { '0-17': [1, 17], '18-34': [18, 34], '35-49': [35, 49], '50-64': [50, 64], '65-79': [65, 79], '80+': [80, 95] };
  const AGE_BANDS = Object.keys(AGE_BAND_RANGE);
  function ageBandOf(a) { return a < 18 ? '0-17' : a < 35 ? '18-34' : a < 50 ? '35-49' : a < 65 ? '50-64' : a < 80 ? '65-79' : '80+'; }
  function distanceBandOf(km) { return km < 5 ? '<5 km' : km < 15 ? '5-15 km' : km < 40 ? '15-40 km' : '40+ km'; }

  const FIELDS = ['age_years', 'age_band', 'sex', 'clinic', 'appointment_type', 'modality',
    'lead_time_days', 'prior_no_shows_12m', 'home_distance_km', 'travel_distance_km', 'distance_band',
    'deprivation_quintile', 'interpreter_required', 'accessibility_transport_required',
    'reminder_sent', 'attendance_outcome'];
  const CATEGORICAL = ['age_band', 'sex', 'clinic', 'appointment_type', 'modality', 'distance_band',
    'deprivation_quintile', 'interpreter_required', 'accessibility_transport_required',
    'reminder_sent', 'attendance_outcome'];
  const NUMERIC = ['age_years', 'lead_time_days', 'prior_no_shows_12m', 'home_distance_km', 'travel_distance_km'];
  const QUASI_IDENTIFIERS = ['age_band', 'sex', 'clinic', 'deprivation_quintile', 'distance_band'];
  // Fields an adversary would compare. Excludes the outcome, which is what the
  // tester is trying to predict rather than something they already know.
  const MATCH_FIELDS = CATEGORICAL.filter(f => f !== 'attendance_outcome').concat(NUMERIC);
  const RELEASED_FIELDS = CATEGORICAL.concat(NUMERIC);

  /* ---------- 3. Domain rules, enforced in BOTH generators ----------
     The QA review found the source generator itself violated two of these.
     A single enforcement function used by both the source and the synthesiser
     is the only way to keep them consistent, so the rule check below is a
     genuine gate rather than a restatement of how the data was built. */

  function enforceConstraints(rec) {
    // R4: a procedure happens in person.
    if (rec.appointment_type === 'Procedure') rec.modality = 'In person';
    // R2: transport assistance is meaningless without a trip.
    if (rec.modality !== 'In person') rec.accessibility_transport_required = 'No';
    // R3: travel distance is the distance actually travelled for THIS appointment.
    //     Where the patient lives (home_distance_km) still drives nothing but
    //     attendance when they must physically attend.
    rec.travel_distance_km = rec.modality === 'In person' ? rec.home_distance_km : 0;
    // R1: an appointment booked today or tomorrow cannot be cancelled more than
    //     24 hours ahead.
    if (rec.lead_time_days <= 1 && rec.attendance_outcome === 'Cancelled >24h') rec.attendance_outcome = 'Cancelled <24h';
    rec.distance_band = distanceBandOf(rec.home_distance_km);
    rec.age_band = ageBandOf(rec.age_years);
    return rec;
  }

  const RULES = [
    { id: 'R1', label: 'Booked today or tomorrow, yet cancelled more than 24h ahead', test: r => r.lead_time_days <= 1 && r.attendance_outcome === 'Cancelled >24h' },
    { id: 'R2', label: 'Accessible transport required for a virtual or phone appointment', test: r => r.accessibility_transport_required === 'Yes' && r.modality !== 'In person' },
    { id: 'R3', label: 'Travel distance recorded for a virtual or phone appointment', test: r => r.modality !== 'In person' && r.travel_distance_km > 0 },
    { id: 'R4', label: 'Procedure not delivered in person', test: r => r.appointment_type === 'Procedure' && r.modality !== 'In person' },
    { id: 'R5', label: 'Travel distance disagrees with home distance for an in-person visit', test: r => r.modality === 'In person' && Math.abs(r.travel_distance_km - r.home_distance_km) > 1e-9 },
    { id: 'R6', label: 'Age band does not match age', test: r => r.age_band !== ageBandOf(r.age_years) }
  ];

  function ruleViolations(rows) {
    const per = RULES.map(rule => ({ id: rule.id, label: rule.label, count: rows.filter(rule.test).length }));
    const total = per.reduce((a, b) => a + b.count, 0);
    return { per_rule: per, total, rate: rows.length ? total / rows.length : 0 };
  }

  /* ---------- 4. Linear algebra + IRLS logistic regression ----------
     Newton-Raphson converges in a handful of iterations instead of hundreds of
     gradient steps, and hands back the information matrix, which is what the
     coefficient standard errors (and so the driver-agreement interval) need. */

  function solveSPD(A, b) {
    const n = b.length;
    const M = A.map((row, i) => row.slice().concat([b[i]]));
    for (let c = 0; c < n; c++) {
      let piv = c;
      for (let r2 = c + 1; r2 < n; r2++) if (Math.abs(M[r2][c]) > Math.abs(M[piv][c])) piv = r2;
      if (Math.abs(M[piv][c]) < 1e-12) return null;
      const t = M[c]; M[c] = M[piv]; M[piv] = t;
      const d = M[c][c];
      for (let j = c; j <= n; j++) M[c][j] /= d;
      for (let r2 = 0; r2 < n; r2++) {
        if (r2 === c) continue;
        const f = M[r2][c];
        if (f === 0) continue;
        for (let j = c; j <= n; j++) M[r2][j] -= f * M[c][j];
      }
    }
    return M.map(row => row[n]);
  }
  function invSPD(A) {
    const n = A.length;
    const out = [];
    for (let k = 0; k < n; k++) {
      const e = new Array(n).fill(0); e[k] = 1;
      const col = solveSPD(A, e);
      if (!col) return null;
      out.push(col);
    }
    // out[k] is the k-th column; transpose into rows
    const inv = [];
    for (let i = 0; i < n; i++) { inv.push([]); for (let j = 0; j < n; j++) inv[i].push(out[j][i]); }
    return inv;
  }
  const sigmoid = z => 1 / (1 + Math.exp(-z));

  // X must already include a leading intercept column of ones.
  function irls(X, y, opts) {
    const o = Object.assign({ iters: 8, ridge: 1e-3 }, opts || {});
    const n = X.length, d = X[0].length;
    let w = new Array(d).fill(0);
    let cov = null;
    for (let it = 0; it < o.iters; it++) {
      const A = []; for (let i = 0; i < d; i++) A.push(new Array(d).fill(0));
      const bvec = new Array(d).fill(0);
      for (let i = 0; i < n; i++) {
        const xi = X[i];
        let eta = 0; for (let j = 0; j < d; j++) eta += w[j] * xi[j];
        const p = sigmoid(eta);
        const wt = Math.max(p * (1 - p), 1e-6);
        const z = eta + (y[i] - p) / wt;
        const wz = wt * z;
        for (let a = 0; a < d; a++) {
          const xa = xi[a];
          if (xa === 0) continue;
          bvec[a] += xa * wz;
          const rowA = A[a];
          for (let b2 = a; b2 < d; b2++) rowA[b2] += xa * wt * xi[b2];
        }
      }
      for (let a = 0; a < d; a++) for (let b2 = 0; b2 < a; b2++) A[a][b2] = A[b2][a];
      for (let a = 1; a < d; a++) A[a][a] += o.ridge * n;   // no penalty on the intercept
      const next = solveSPD(A, bvec);
      if (!next) break;
      let delta = 0; for (let j = 0; j < d; j++) delta += Math.abs(next[j] - w[j]);
      w = next;
      if (it === o.iters - 1 || delta < 1e-7) { cov = invSPD(A); break; }
    }
    const se = cov ? w.map((_, j) => Math.sqrt(Math.max(cov[j][j], 0))) : w.map(() => Infinity);
    return { w, se };
  }

  function auc(scores, y) {
    const n = scores.length;
    const idx = new Array(n); for (let i = 0; i < n; i++) idx[i] = i;
    idx.sort((a, b) => scores[a] - scores[b]);
    const ranks = new Array(n);
    let i = 0;
    while (i < n) {
      let j = i;
      while (j + 1 < n && scores[idx[j + 1]] === scores[idx[i]]) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) ranks[idx[k]] = avg;
      i = j + 1;
    }
    let sumPos = 0, nPos = 0, nNeg = 0;
    for (let k = 0; k < n; k++) { if (y[k] === 1) { sumPos += ranks[k]; nPos++; } else nNeg++; }
    if (!nPos || !nNeg) return 0.5;
    return (sumPos - nPos * (nPos + 1) / 2) / (nPos * nNeg);
  }

  /* ---------- 5. Feature encoding ---------- */
  const FEATURES = [
    r => (r.age_years - 50) / 20,
    r => r.prior_no_shows_12m,
    r => (r.deprivation_quintile - 3),
    r => (r.lead_time_days - 21) / 10,
    r => (r.travel_distance_km - 12) / 10,
    r => r.modality === 'Virtual' ? 1 : 0,
    r => r.modality === 'Phone' ? 1 : 0,
    r => r.appointment_type === 'New' ? 1 : 0,
    r => r.appointment_type === 'Procedure' ? 1 : 0,
    r => r.reminder_sent === 'Yes' ? 1 : 0,
    r => r.interpreter_required === 'Yes' ? 1 : 0,
    r => r.accessibility_transport_required === 'Yes' ? 1 : 0,
    r => r.sex === 'Female' ? 1 : 0
  ];
  const FEATURE_NAMES = ['age (centred)', 'prior no-shows', 'deprivation', 'booking horizon', 'travel distance',
    'virtual', 'phone', 'new appointment', 'procedure', 'reminder sent', 'interpreter', 'accessible transport', 'female'];

  function encode(rows) {
    const out = new Array(rows.length);
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i], v = new Array(FEATURES.length + 1);
      v[0] = 1;
      for (let j = 0; j < FEATURES.length; j++) v[j + 1] = FEATURES[j](r);
      out[i] = v;
    }
    return out;
  }
  const labels = rows => rows.map(r => r.attendance_outcome === 'No-show' ? 1 : 0);
  function predict(model, X) {
    const out = new Array(X.length);
    for (let i = 0; i < X.length; i++) {
      let z = 0; const xi = X[i];
      for (let j = 0; j < xi.length; j++) z += model.w[j] * xi[j];
      out[i] = sigmoid(z);
    }
    return out;
  }

  /* ---------- 6. Source extract (stand-in for the real hospital extract) ---------- */
  function noShowLogOdds(rec, intercept) {
    return intercept
      + THETA.age_c * ((rec.age_years - 50) / 20)
      + THETA.prior_no_shows * rec.prior_no_shows_12m
      + THETA.deprivation * (rec.deprivation_quintile - 3)
      + THETA.lead_time * (rec.lead_time_days - 21)
      + THETA.travel * (rec.travel_distance_km - 12)
      + (rec.modality === 'Virtual' ? THETA.modality_virtual : 0)
      + (rec.modality === 'Phone' ? THETA.modality_phone : 0)
      + (rec.appointment_type === 'New' ? THETA.type_new : 0)
      + (rec.appointment_type === 'Procedure' ? THETA.type_procedure : 0)
      + (rec.reminder_sent === 'Yes' ? THETA.reminder : 0)
      + (rec.interpreter_required === 'Yes' ? THETA.interpreter : 0)
      + (rec.accessibility_transport_required === 'Yes' ? THETA.accessibility : 0);
  }

  function drawCovariates(r) {
    const band = pick(r, REFERENCE.age_band.values, REFERENCE.age_band.weights);
    const [lo, hi] = AGE_BAND_RANGE[band];
    const age = Math.round(lo + r() * (hi - lo));
    let clinic = pick(r, REFERENCE.clinic.values, REFERENCE.clinic.weights);
    if (age >= 65 && r() < 0.28) clinic = 'Rehabilitation Follow-up';
    if (age < 35 && r() < 0.22) clinic = 'Mental Health Outpatient';
    const type = pick(r, REFERENCE.appointment_type.values, REFERENCE.appointment_type.weights);
    let modality = pick(r, REFERENCE.modality.values, REFERENCE.modality.weights);
    if (type === 'Procedure') modality = 'In person';
    const lead = clamp(Math.round((type === 'New' ? 34 : 19) + randn(r) * 12), 0, 120);
    const home = clamp(Math.round(Math.exp(2.1 + randn(r) * 0.75) * 10) / 10, 0.4, 160);
    const dep = pick(r, REFERENCE.deprivation_quintile.values, REFERENCE.deprivation_quintile.weights);
    const lambda = 0.22 + 0.10 * (dep - 1) + (age < 35 ? 0.18 : 0);
    let prior = 0, p = Math.exp(-lambda), acc = p; const u = r();
    while (acc < u && prior < 5) { prior++; p *= lambda / prior; acc += p; }
    const rec = {
      age_years: age, age_band: ageBandOf(age),
      sex: pick(r, REFERENCE.sex.values, REFERENCE.sex.weights),
      clinic, appointment_type: type, modality,
      lead_time_days: lead, prior_no_shows_12m: prior,
      home_distance_km: home, travel_distance_km: home,
      distance_band: distanceBandOf(home),
      deprivation_quintile: dep,
      interpreter_required: r() < REFERENCE.interpreter_required.rate ? 'Yes' : 'No',
      accessibility_transport_required: (modality === 'In person' && r() < (REFERENCE.accessibility_transport_required.rate + (age >= 80 ? 0.12 : 0))) ? 'Yes' : 'No',
      reminder_sent: r() < REFERENCE.reminder_sent.rate ? 'Yes' : 'No'
    };
    return enforceConstraints(rec);
  }

  function drawOutcome(r, rec, pNoShow) {
    const u = r();
    if (u < pNoShow) { rec.attendance_outcome = 'No-show'; return rec; }
    const v = r();
    const pLate = 0.06 + 0.0008 * rec.lead_time_days;
    const pEarly = 0.09 + 0.0020 * rec.lead_time_days;
    if (v < pLate) rec.attendance_outcome = 'Cancelled <24h';
    else if (v < pLate + pEarly) rec.attendance_outcome = rec.lead_time_days <= 1 ? 'Cancelled <24h' : 'Cancelled >24h';
    else rec.attendance_outcome = 'Attended';
    return rec;
  }

  function calibrateIntercept(target) {
    const r = rng(20261125);
    const sample = []; for (let i = 0; i < 4000; i++) sample.push(drawCovariates(r));
    let lo = -8, hi = 4;
    for (let it = 0; it < 60; it++) {
      const mid = (lo + hi) / 2;
      let mean = 0; for (const rec of sample) mean += sigmoid(noShowLogOdds(rec, mid));
      mean /= sample.length;
      if (mean < target) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }
  const INTERCEPT = calibrateIntercept(REFERENCE.target_no_show_rate.value);

  function makeSourceExtract(n, seed) {
    const r = rng(seed);
    const rows = new Array(n);
    for (let i = 0; i < n; i++) {
      const rec = drawCovariates(r);
      drawOutcome(r, rec, sigmoid(noShowLogOdds(rec, INTERCEPT)));
      rows[i] = enforceConstraints(rec);
    }
    return rows;
  }

  /* ---------- 7. Estimation from the source ---------- */
  function marginal(rows, field) {
    const c = new Map();
    for (const row of rows) c.set(row[field], (c.get(row[field]) || 0) + 1);
    const out = { values: [], weights: [] };
    for (const [k, v] of c) { out.values.push(k); out.weights.push(v / rows.length); }
    return out;
  }
  function conditionalTable(rows, target, given) {
    const t = new Map();
    for (const row of rows) {
      const key = given.map(g => String(row[g])).join('|');
      if (!t.has(key)) t.set(key, new Map());
      const m = t.get(key);
      m.set(row[target], (m.get(row[target]) || 0) + 1);
    }
    const out = new Map();
    for (const [key, m] of t) {
      const vals = [], wts = [];
      let tot = 0; for (const v of m.values()) tot += v;
      for (const [k, v] of m) { vals.push(k); wts.push((v + 0.5) / (tot + 0.5 * m.size)); }
      out.set(key, { values: vals, weights: wts });
    }
    return { table: out, fallback: marginal(rows, target) };
  }
  function sampleConditional(r, ct, keyParts) {
    const d = ct.table.get(keyParts.map(String).join('|')) || ct.fallback;
    return pick(r, d.values, d.weights);
  }
  // Sample a numeric category at or above `min`, keeping the source's relative
  // weights within that tail. Falls back to the marginal's tail, then to the
  // minimum itself, when a cell has nothing that high.
  function tailSample(r, ct, keyParts, min) {
    const tail = (d) => {
      const vals = [], wts = [];
      for (let i = 0; i < d.values.length; i++) {
        if (Number(d.values[i]) >= min) { vals.push(d.values[i]); wts.push(d.weights[i]); }
      }
      return { vals, wts };
    };
    let t = tail(ct.table.get(keyParts.map(String).join('|')) || ct.fallback);
    if (!t.vals.length) t = tail(ct.fallback);
    if (!t.vals.length) return min;
    return Number(pick(r, t.vals, t.wts));
  }
  function empiricalSampler(values) {
    const sorted = values.slice().sort((a, b) => a - b);
    const n = sorted.length;
    const mean = sorted.reduce((a, b) => a + b, 0) / n;
    const sd = Math.sqrt(sorted.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, n - 1));
    const iqr = sorted[Math.floor(0.75 * (n - 1))] - sorted[Math.floor(0.25 * (n - 1))];
    const spread = Math.min(sd || 1, (iqr / 1.34) || (sd || 1));
    const h = 0.9 * (spread || 1) * Math.pow(Math.max(n, 2), -0.2);
    const lo = sorted[0], hi = sorted[n - 1];
    return {
      sample: r => clamp(sorted[Math.floor(r() * n)] + randn(r) * h, lo, hi),
      sampleAtLeast: (r, min) => {
        const pool = sorted.filter(v => v >= min);
        if (!pool.length) return Math.max(min, hi);
        return clamp(pool[Math.floor(r() * pool.length)] + randn(r) * h, min, Math.max(hi, min));
      },
      min: lo, max: hi, mean, sd, n
    };
  }
  function numericSamplerBy(rows, field, given) {
    const groups = new Map();
    for (const row of rows) {
      const key = given.map(g => String(row[g])).join('|');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row[field]);
    }
    const out = new Map();
    for (const [key, arr] of groups) if (arr.length >= 8) out.set(key, empiricalSampler(arr));
    return { groups: out, fallback: empiricalSampler(rows.map(x => x[field])) };
  }

  function buildSynthesiser(source) {
    return {
      age_band: marginal(source, 'age_band'),
      sex: marginal(source, 'sex'),
      deprivation: marginal(source, 'deprivation_quintile'),
      clinic_g_age: conditionalTable(source, 'clinic', ['age_band']),
      type_g_clinic: conditionalTable(source, 'appointment_type', ['clinic']),
      modality_g_type: conditionalTable(source, 'modality', ['appointment_type']),
      interp_g_age: conditionalTable(source, 'interpreter_required', ['age_band']),
      access_g_age: conditionalTable(source, 'accessibility_transport_required', ['age_band']),
      reminder_g_clinic: conditionalTable(source, 'reminder_sent', ['clinic']),
      prior_g_dep: conditionalTable(source, 'prior_no_shows_12m', ['deprivation_quintile', 'age_band']),
      lead_g_type: numericSamplerBy(source, 'lead_time_days', ['appointment_type']),
      home_all: numericSamplerBy(source, 'home_distance_km', []),
      age_in_band: numericSamplerBy(source, 'age_years', ['age_band']),
      outcomeModel: irls(encode(source), labels(source)),
      cancelRates: (function () {
        const nn = source.filter(r => r.attendance_outcome !== 'No-show');
        return {
          late: nn.filter(r => r.attendance_outcome === 'Cancelled <24h').length / Math.max(1, nn.length),
          early: nn.filter(r => r.attendance_outcome === 'Cancelled >24h').length / Math.max(1, nn.length)
        };
      })()
    };
  }

  /* ---------- 8. Synthesis, with optional pinned covariates ----------
     Edge cases are produced by pinning COVARIATES and then drawing the outcome
     from the fitted model, never by rejecting on the outcome. Rejecting on the
     outcome (the v1 behaviour) conditions on the very thing the tester is
     measuring and inflates the conditional rate — the QA review measured
     interpreter no-shows at 18.0% against 7.5% in the source. Pinning
     covariates leaves P(outcome | covariates) untouched. */

  function synthesiseOne(r, M, pin) {
    pin = pin || {};
    const band = pin.age_band || pick(r, M.age_band.values, M.age_band.weights);
    const st = M.age_in_band.groups.get(band) || M.age_in_band.fallback;
    const [alo, ahi] = AGE_BAND_RANGE[band];
    const age = clamp(Math.round(st.sample(r)), alo, ahi);
    const sex = pick(r, M.sex.values, M.sex.weights);
    const dep = pick(r, M.deprivation.values, M.deprivation.weights);
    const clinic = sampleConditional(r, M.clinic_g_age, [band]);
    const type = sampleConditional(r, M.type_g_clinic, [clinic]);
    let modality = sampleConditional(r, M.modality_g_type, [type]);
    const ls = M.lead_g_type.groups.get(String(type)) || M.lead_g_type.fallback;
    const lead = pin.lead_time_days != null ? pin.lead_time_days : clamp(Math.round(ls.sample(r)), 0, 120);
    const home = pin.home_distance_min != null
      ? Math.round(M.home_all.fallback.sampleAtLeast(r, pin.home_distance_min) * 10) / 10
      : clamp(Math.round(M.home_all.fallback.sample(r) * 10) / 10, 0.4, 160);

    let prior = Number(sampleConditional(r, M.prior_g_dep, [dep, band]));
    if (pin.prior_min != null && prior < pin.prior_min) {
      // Draw from the source's own tail above the minimum, renormalised —
      // not uniformly over the remaining values. The counts decay steeply, so
      // spreading them evenly loads the group with 4s and 5s, and since prior
      // no-shows is the strongest driver in the outcome model that shows up as
      // an inflated no-show rate for exactly the group a tester is studying.
      prior = tailSample(r, M.prior_g_dep, [dep, band], pin.prior_min);
    }

    let interp = pin.interpreter_required || sampleConditional(r, M.interp_g_age, [band]);
    let access = pin.accessibility_transport_required || sampleConditional(r, M.access_g_age, [band]);
    // A pinned transport requirement implies an in-person visit (rule R2).
    if (access === 'Yes' && pin.accessibility_transport_required) modality = 'In person';

    const rec = {
      age_years: age, age_band: ageBandOf(age), sex, clinic,
      appointment_type: type, modality,
      lead_time_days: lead, prior_no_shows_12m: prior,
      home_distance_km: home, travel_distance_km: home,
      distance_band: distanceBandOf(home),
      deprivation_quintile: dep,
      interpreter_required: interp,
      accessibility_transport_required: access,
      reminder_sent: sampleConditional(r, M.reminder_g_clinic, [clinic]),
      attendance_outcome: 'Attended'
    };
    enforceConstraints(rec);
    const p = predict(M.outcomeModel, encode([rec]))[0];
    drawOutcome(r, rec, p);
    enforceConstraints(rec);
    rec.edge_case_topup = 'No';
    return rec;
  }

  // Each edge case pins covariates. Those whose definition also involves the
  // outcome carry `outcome_involved: true`; for those we generate a
  // predetermined number of covariate-pinned rows (min / estimated rate) and
  // let the outcome fall where it falls, so no outcome-dependent stopping rule
  // can bias the result. If the natural yield misses the minimum we say so
  // rather than forcing it.
  const EDGE_CASES = {
    interpreter_no_show: {
      label: 'Interpreter required and did not attend', outcome_involved: true,
      pin: { interpreter_required: 'Yes' },
      covariate: r => r.interpreter_required === 'Yes',
      test: r => r.interpreter_required === 'Yes' && r.attendance_outcome === 'No-show'
    },
    accessible_transport_late_cancel: {
      label: 'Accessible transport booked, cancelled inside 24h', outcome_involved: true,
      pin: { accessibility_transport_required: 'Yes' },
      covariate: r => r.accessibility_transport_required === 'Yes',
      test: r => r.accessibility_transport_required === 'Yes' && r.attendance_outcome === 'Cancelled <24h'
    },
    repeat_no_show: {
      label: 'Three or more prior no-shows in 12 months', outcome_involved: false,
      pin: { prior_min: 3 }, covariate: r => r.prior_no_shows_12m >= 3, test: r => r.prior_no_shows_12m >= 3
    },
    very_elderly: {
      label: 'Patient aged 80 or over', outcome_involved: false,
      pin: { age_band: '80+' }, covariate: r => r.age_years >= 80, test: r => r.age_years >= 80
    },
    long_distance: {
      label: 'Living 40 km or more from the clinic', outcome_involved: false,
      pin: { home_distance_min: 40 }, covariate: r => r.home_distance_km >= 40, test: r => r.home_distance_km >= 40
    },
    paediatric: {
      label: 'Patient under 18', outcome_involved: false,
      pin: { age_band: '0-17' }, covariate: r => r.age_years < 18, test: r => r.age_years < 18
    },
    same_day_booking: {
      label: 'Booked same day (zero booking horizon)', outcome_involved: false,
      pin: { lead_time_days: 0 }, covariate: r => r.lead_time_days === 0, test: r => r.lead_time_days === 0
    }
  };

  function planEdgeCases(spec, source) {
    const keys = (spec.required_edge_cases || []).filter(k => EDGE_CASES[k]);
    const min = Math.max(0, spec.edge_case_minimum == null ? 0 : spec.edge_case_minimum);
    const warnings = [];
    const plan = [];
    for (const k of keys) {
      const ec = EDGE_CASES[k];
      let need = min;
      if (ec.outcome_involved) {
        const pool = source.filter(ec.covariate);
        const hits = pool.filter(ec.test).length;
        const rate = pool.length >= 20 ? Math.max(hits / pool.length, 0.02) : 0.1;
        need = Math.ceil(min / rate);
      }
      plan.push({ key: k, need, min, outcome_involved: ec.outcome_involved });
    }
    let total = plan.reduce((a, b) => a + b.need, 0);
    const n = spec.n_records;
    // Leave at least 30% of the dataset as ordinary records, so a forced
    // minimum can never swamp the population being represented.
    const budget = Math.floor(n * 0.7);
    if (total > budget) {
      if (!plan.length || budget < plan.length) {
        return { plan: [], total: 0, infeasible: true, warnings: ['The requested edge-case minimums cannot fit inside ' + n + ' records. Raise the record count or lower the minimums.'] };
      }
      const scale = budget / total;
      plan.forEach(p => { p.need = Math.max(1, Math.floor(p.need * scale)); p.clamped = true; });
      total = plan.reduce((a, b) => a + b.need, 0);
      warnings.push('Edge-case minimums were clamped to fit inside ' + n + ' records (they needed more than 70% of the dataset). Raise the record count to meet them in full.');
    }
    return { plan, total, infeasible: false, warnings };
  }

  // What the specification will cost before anything is generated. Oversampling
  // rare cases is a legitimate request, but past roughly an eighth of the
  // dataset the released set stops resembling the clinic and the quality
  // report says so. Measured bands (6 seeds per point, 5 edge cases):
  // up to 11% of rows forced -> passed every time; 14-18% -> mostly passed;
  // 21% -> mostly review; 25% -> reviews and failures; 30%+ -> failed every time.
  function forecast(spec, source) {
    const n = Math.max(1, Number(spec.n_records) || 0);
    const planned = planEdgeCases(spec, source);
    if (planned.infeasible) {
      return { band: 'infeasible', edgeRows: 0, share: 0, n, suggestedRecords: null, warnings: planned.warnings };
    }
    const rows = planned.total;
    const share = rows / n;
    const band = share >= 0.25 ? 'fail' : (share >= 0.12 ? 'review' : 'ok');
    // The record count that would bring the forced rows back under a tenth.
    const suggested = Math.min(8000, Math.ceil(rows / 0.10 / 500) * 500);
    return {
      band, edgeRows: rows, share, n,
      suggestedRecords: (band === 'ok' || suggested <= n) ? null : suggested,
      clamped: planned.plan.some(p => p.clamped),
      warnings: planned.warnings
    };
  }

  function generate(spec, source, seed) {
    const M = buildSynthesiser(source);
    const r = rng(seed);
    const planned = planEdgeCases(spec, source);
    if (planned.infeasible) return { rows: [], topupCount: 0, model: M, warnings: planned.warnings, infeasible: true };

    const rows = [];
    for (const p of planned.plan) {
      const ec = EDGE_CASES[p.key];
      for (let i = 0; i < p.need; i++) {
        const rec = synthesiseOne(r, M, ec.pin);
        rec.edge_case_topup = 'Yes';
        rows.push(rec);
      }
    }
    const remaining = Math.max(0, spec.n_records - rows.length);
    for (let i = 0; i < remaining; i++) rows.push(synthesiseOne(r, M, null));

    shuffleInPlace(rows, r);
    rows.forEach((row, i) => {
      row.record_id = 'SYN-' + String(i + 1).padStart(5, '0');
      row.pseudo_patient_id = 'P' + String((i * 7919) % 99991).padStart(5, '0');
    });

    const warnings = planned.warnings.slice();
    for (const p of planned.plan) {
      const got = rows.filter(EDGE_CASES[p.key].test).length;
      if (got < p.min) {
        warnings.push(EDGE_CASES[p.key].label + ': ' + got + ' of the ' + p.min
          + ' requested occurred naturally. Forcing the rest would require selecting on the outcome, which would corrupt the very rate you are testing, so the shortfall is reported instead.');
      }
    }
    return { rows, topupCount: planned.total, model: M, warnings, plan: planned.plan, infeasible: false };
  }

  /* ---------- 9. Fidelity: marginal, pairwise, correlation, classifier ---------- */
  function decileEdges(values) {
    const s = values.slice().sort((a, b) => a - b);
    const e = []; for (let q = 1; q <= 9; q++) e.push(s[Math.floor(q / 10 * (s.length - 1))]);
    return e;
  }
  function binOf(x, edges) { let i = 0; while (i < edges.length && x > edges[i]) i++; return 'q' + i; }
  function distribution(rows, field, edges) {
    const c = new Map();
    for (const row of rows) { const k = edges ? binOf(row[field], edges) : String(row[field]); c.set(k, (c.get(k) || 0) + 1); }
    const out = new Map();
    for (const [k, v] of c) out.set(k, v / rows.length);
    return out;
  }
  function jointDistribution(rows, f1, f2) {
    const c = new Map();
    for (const row of rows) { const k = String(row[f1]) + ' × ' + String(row[f2]); c.set(k, (c.get(k) || 0) + 1); }
    const out = new Map();
    for (const [k, v] of c) out.set(k, v / rows.length);
    return out;
  }
  function tvd(a, b) {
    const keys = new Set([...a.keys(), ...b.keys()]);
    let s = 0;
    for (const k of keys) s += Math.abs((a.get(k) || 0) - (b.get(k) || 0));
    return s / 2;
  }

  const KEY_PAIRS = [
    ['age_band', 'clinic'], ['modality', 'appointment_type'],
    ['deprivation_quintile', 'prior_no_shows_12m'], ['distance_band', 'modality'],
    ['clinic', 'attendance_outcome'], ['age_band', 'attendance_outcome']
  ];

  function corrMatrix(X) {
    const n = X.length, d = X[0].length;
    const mu = new Array(d).fill(0), sd = new Array(d).fill(0);
    for (const x of X) for (let j = 0; j < d; j++) mu[j] += x[j] / n;
    for (const x of X) for (let j = 0; j < d; j++) sd[j] += (x[j] - mu[j]) ** 2 / n;
    for (let j = 0; j < d; j++) sd[j] = Math.sqrt(sd[j]) || 1e-9;
    const C = [];
    for (let a = 0; a < d; a++) {
      C.push(new Array(d).fill(0));
      for (let b = a; b < d; b++) {
        let s = 0;
        for (const x of X) s += ((x[a] - mu[a]) / sd[a]) * ((x[b] - mu[b]) / sd[b]);
        C[a][b] = s / n;
      }
    }
    return C;
  }

  // Classifier two-sample test. Main effects alone cannot see a broken joint
  // structure, so the feature set carries pairwise products as well; a
  // generator that gets every margin right but samples columns independently
  // is invisible without them.
  function c2st(synth, source, seed) {
    const cap = 1500;
    const a = sampleOf(synth, cap, seed + 11), b = sampleOf(source, cap, seed + 12);
    const base = f => {
      const v = [1];
      for (let j = 0; j < FEATURES.length; j++) v.push(FEATURES[j](f));
      v.push(f.attendance_outcome === 'No-show' ? 1 : 0);
      const k = v.length;
      for (let i = 1; i < k; i++) for (let j = i + 1; j < k; j++) v.push(v[i] * v[j]);
      return v;
    };
    const rows = a.concat(b);
    const y = a.map(() => 1).concat(b.map(() => 0));
    const X = rows.map(base);
    const idx = shuffleInPlace(rows.map((_, i) => i), rng(seed + 13));
    const cut = Math.floor(idx.length * 0.65);
    const trI = idx.slice(0, cut), teI = idx.slice(cut);
    const m = irls(trI.map(i => X[i]), trI.map(i => y[i]), { iters: 6, ridge: 5e-3 });
    const sc = predict(m, teI.map(i => X[i]));
    const a2 = auc(sc, teI.map(i => y[i]));
    return { auc: a2, advantage: Math.abs(a2 - 0.5) * 2, n: rows.length, features: X[0].length };
  }

  // Distance measures between distributions carry a positive bias that grows
  // as the sample shrinks: at n=300 an honest generator scores a worse joint
  // TVD than a deliberately broken one does at n=1500. Grading those numbers
  // against a fixed threshold would confound "bad generator" with "small
  // request". So every fidelity number is read against its own noise floor —
  // the same measurement taken on a genuinely independent sample of REAL
  // records of exactly the same size. A ratio near 1.0 means the synthetic
  // data is as close to the source as a second real sample would have been,
  // which is the most anyone can ask of it.
  function nullFidelity(split, n, seed) {
    const pool = split.holdout;
    const r = rng((seed || 1) * 31 + 5);
    const draw = new Array(n);
    for (let i = 0; i < n; i++) draw[i] = pool[Math.floor(r() * pool.length)];
    const src = split.train;
    const per = [];
    for (const f of CATEGORICAL) per.push(tvd(distribution(draw, f), distribution(src, f)));
    for (const f of NUMERIC) {
      const edges = decileEdges(src.map(x => x[f]));
      per.push(tvd(distribution(draw, f, edges), distribution(src, f, edges)));
    }
    const meanTvd = per.reduce((a, b) => a + b, 0) / per.length;
    const pairVals = KEY_PAIRS.map(([f1, f2]) => tvd(jointDistribution(draw, f1, f2), jointDistribution(src, f1, f2)));
    const meanPair = pairVals.reduce((a, b) => a + b, 0) / pairVals.length;
    const Cs = corrMatrix(encode(draw)), Cr = corrMatrix(encode(src));
    let diff = 0, cnt = 0;
    for (let a = 1; a < Cs.length; a++) for (let b = a + 1; b < Cs.length; b++) { diff += Math.abs(Cs[a][b] - Cr[a][b]); cnt++; }
    return {
      mean_tvd: meanTvd, mean_pair_tvd: meanPair, mean_corr_delta: diff / cnt,
      c2st: c2st(draw, src, (seed || 1) + 991).auc, n: n
    };
  }

  function fidelity(synth, source, seed) {
    const per = [];
    for (const f of CATEGORICAL) per.push({ field: f, tvd: tvd(distribution(synth, f), distribution(source, f)), type: 'categorical' });
    for (const f of NUMERIC) {
      const edges = decileEdges(source.map(r => r[f]));
      per.push({ field: f, tvd: tvd(distribution(synth, f, edges), distribution(source, f, edges)), type: 'numeric' });
    }
    per.sort((a, b) => b.tvd - a.tvd);
    const mean = per.reduce((a, b) => a + b.tvd, 0) / per.length;

    const pairs = KEY_PAIRS.map(([f1, f2]) => ({
      pair: f1.replace(/_/g, ' ') + ' × ' + f2.replace(/_/g, ' '),
      tvd: tvd(jointDistribution(synth, f1, f2), jointDistribution(source, f1, f2))
    })).sort((a, b) => b.tvd - a.tvd);
    const meanPair = pairs.reduce((a, b) => a + b.tvd, 0) / pairs.length;

    const Cs = corrMatrix(encode(synth)), Cr = corrMatrix(encode(source));
    let diff = 0, cnt = 0, worst = { pair: '', delta: 0 };
    for (let a = 1; a < Cs.length; a++) for (let b = a + 1; b < Cs.length; b++) {
      const dl = Math.abs(Cs[a][b] - Cr[a][b]);
      diff += dl; cnt++;
      if (dl > worst.delta) worst = { pair: FEATURE_NAMES[a - 1] + ' × ' + FEATURE_NAMES[b - 1], delta: dl };
    }
    return {
      per_variable: per, mean_tvd: mean,
      pairs, mean_pair_tvd: meanPair, worst_pair: pairs[0],
      mean_corr_delta: diff / cnt, worst_corr_pair: worst,
      c2st: c2st(synth, source, seed || 7)
    };
  }

  /* ---------- 10. Utility, with paired bootstrap intervals ---------- */
  function quantile(sorted, p) { return sorted[clamp(Math.round(p * (sorted.length - 1)), 0, sorted.length - 1)]; }

  function utility(synth, sourceTrain, sourceHoldout, seed) {
    const Xh = encode(sourceHoldout), yh = labels(sourceHoldout);
    const tstr = irls(encode(synth), labels(synth));
    const trtr = irls(encode(sourceTrain), labels(sourceTrain));
    const pS = predict(tstr, Xh), pR = predict(trtr, Xh);
    const aucS = auc(pS, yh), aucR = auc(pR, yh);
    const ratio = aucR > 0.5 ? (aucS - 0.5) / (aucR - 0.5) : 1;

    // Paired nonparametric bootstrap over the holdout. Both models are scored
    // on the identical resample, so the shared sampling noise cancels and the
    // interval reflects uncertainty in the comparison rather than in each AUC.
    const B = 300, r = rng((seed || 1) * 7919 + 17), n = yh.length;
    const ratios = [];
    for (let b = 0; b < B; b++) {
      const idx = new Array(n);
      for (let i = 0; i < n; i++) idx[i] = Math.floor(r() * n);
      const ys = idx.map(i => yh[i]);
      let pos = 0; for (const v of ys) pos += v;
      if (pos < 5 || pos > n - 5) continue;
      const as = auc(idx.map(i => pS[i]), ys), ar = auc(idx.map(i => pR[i]), ys);
      if (ar <= 0.5) continue;
      ratios.push((as - 0.5) / (ar - 0.5));
    }
    ratios.sort((a, b) => a - b);
    const ci = ratios.length > 30 ? [quantile(ratios, 0.025), quantile(ratios, 0.975)] : [ratio, ratio];

    // Driver agreement. The sign of a coefficient sitting on top of zero is
    // noise, so only drivers the real model resolves are counted; the interval
    // comes from simulating both coefficient vectors from their sampling
    // distributions (Wald standard errors off the IRLS information matrix).
    // The question a tester cares about is not "is every sign certain" — a
    // coefficient sitting on top of zero in a smaller synthetic sample is
    // merely uninformative, and scoring that would make this check permanently
    // inconclusive. The question is whether the synthetic data would actively
    // MISLEAD: a driver that points the opposite way AND is resolved
    // confidently enough that a tester would believe it.
    const MATERIAL_Z = 2;
    const coefTable = [];
    let agree = 0, material = 0, misleading = 0;
    for (let j = 1; j < tstr.w.length; j++) {
      const isMaterial = Math.abs(trtr.w[j]) >= MATERIAL_Z * trtr.se[j];
      const same = Math.sign(tstr.w[j]) === Math.sign(trtr.w[j]);
      const confident = Math.abs(tstr.w[j]) >= MATERIAL_Z * tstr.se[j];
      const isMisleading = isMaterial && !same && confident;
      if (isMaterial) { material++; if (same) agree++; if (isMisleading) misleading++; }
      coefTable.push({
        name: FEATURE_NAMES[j - 1], synthetic: tstr.w[j], real: trtr.w[j],
        synthetic_se: tstr.se[j], real_se: trtr.se[j],
        agrees: same, material: isMaterial, confident, misleading: isMisleading
      });
    }
    coefTable.sort((a, b) => Math.abs(b.real) - Math.abs(a.real));
    const signAgreement = material ? (material - misleading) / material : 1;

    const r2 = rng((seed || 1) * 104729 + 23);
    const sims = [];
    for (let b = 0; b < 300; b++) {
      let bad = 0, mt = 0;
      for (let j = 1; j < tstr.w.length; j++) {
        if (!(Math.abs(trtr.w[j]) >= MATERIAL_Z * trtr.se[j])) continue;
        mt++;
        const sS = isFinite(tstr.se[j]) ? tstr.se[j] : 0;
        const ws = tstr.w[j] + randn(r2) * sS;
        if (Math.sign(ws) !== Math.sign(trtr.w[j]) && Math.abs(ws) >= MATERIAL_Z * sS) bad++;
      }
      sims.push(mt ? (mt - bad) / mt : 1);
    }
    sims.sort((a, b) => a - b);
    const signCi = [quantile(sims, 0.025), quantile(sims, 0.975)];

    return {
      tstr_auc: aucS, trtr_auc: aucR, ratio, ratio_ci: ci, auc_ratio_raw: aucS / aucR,
      sign_agreement: signAgreement, sign_ci: signCi, material_drivers: material, misleading_drivers: misleading,
      holdout_n: n, holdout_positives: yh.reduce((a, b) => a + b, 0),
      coefficients: coefTable
    };
  }

  /* ---------- 11. Privacy ---------- */
  function gowerFactory(source) {
    const ranges = {};
    for (const f of NUMERIC) {
      let lo = Infinity, hi = -Infinity;
      for (const r of source) { if (r[f] < lo) lo = r[f]; if (r[f] > hi) hi = r[f]; }
      ranges[f] = (hi - lo) || 1;
    }
    const cats = CATEGORICAL.filter(f => f !== 'attendance_outcome');
    const nf = NUMERIC.length + cats.length;
    return function (a, b) {
      let s = 0;
      for (let i = 0; i < NUMERIC.length; i++) { const f = NUMERIC[i]; s += Math.abs(a[f] - b[f]) / ranges[f]; }
      for (let i = 0; i < cats.length; i++) { const f = cats[i]; if (String(a[f]) !== String(b[f])) s += 1; }
      return s / nf;
    };
  }
  function nearestDistance(rec, pool, dist, skipSelf) {
    let best = Infinity;
    for (let i = 0; i < pool.length; i++) {
      if (skipSelf && pool[i] === rec) continue;
      const d = dist(rec, pool[i]);
      if (d < best) { best = d; if (best === 0) break; }
    }
    return best;
  }
  function sampleOf(arr, k, seed) {
    if (arr.length <= k) return arr.slice();
    const r = rng(seed);
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = copy[i]; copy[i] = copy[j]; copy[j] = t; }
    return copy.slice(0, k);
  }
  function median(a) { const s = a.slice().sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
  function percentile(a, p) { const s = a.slice().sort((x, y) => x - y); return s[clamp(Math.floor(p / 100 * (s.length - 1)), 0, s.length - 1)]; }

  function privacy(synth, sourceTrain, sourceHoldout, caps) {
    const c = Object.assign({ syn: 700, src: 1400, mem: 500, outl: 1200 }, caps || {});
    const dist = gowerFactory(sourceTrain);

    // Copying is measured on the FULL synthetic set by hashing, not on a
    // sample: a 10% copy rate that a 700-row sample happens to miss is exactly
    // the failure the QA review found.
    const relKeys = new Set(sourceTrain.map(r => RELEASED_FIELDS.map(f => String(r[f])).join('|')));
    const matchKeys = new Set(sourceTrain.map(r => MATCH_FIELDS.map(f => String(r[f])).join('|')));
    let exact = 0, zeroDist = 0;
    for (const s of synth) {
      if (relKeys.has(RELEASED_FIELDS.map(f => String(s[f])).join('|'))) exact++;
      if (matchKeys.has(MATCH_FIELDS.map(f => String(s[f])).join('|'))) zeroDist++;
    }
    // Across millions of record pairs a handful of exact matches arise by pure
    // coincidence, even between two genuinely independent real samples. The QA
    // review was right that exact matches must be scored, but scoring them
    // against zero would cry wolf on honest data. The bar is therefore what an
    // independent real sample of the same size scores against the same source.
    let nullExact = 0;
    {
      const rr = rng(8191);
      for (let i = 0; i < synth.length; i++) {
        const s = sourceHoldout[Math.floor(rr() * sourceHoldout.length)];
        if (relKeys.has(RELEASED_FIELDS.map(f => String(s[f])).join('|'))) nullExact++;
      }
    }

    const synS = sampleOf(synth, c.syn, 101);
    const srcS = sampleOf(sourceTrain, c.src, 202);
    const holdS = sampleOf(sourceHoldout, c.mem, 303);
    const memS = sampleOf(sourceTrain, c.mem, 404);

    const dcrSyn = synS.map(s => nearestDistance(s, srcS, dist));
    const dcrBase = holdS.map(s => nearestDistance(s, srcS, dist));

    // Isolated source records carry the most identity risk: if the synthesiser
    // has echoed one of them, there is nobody to hide behind.
    const outlPool = sampleOf(sourceTrain, c.outl, 505);
    const nn = outlPool.map(rec => nearestDistance(rec, outlPool, dist, true));
    const outlierCut = percentile(nn, 95);
    const outliers = outlPool.filter((_, i) => nn[i] >= outlierCut);
    const toOutlierSyn = synS.map(s => nearestDistance(s, outliers, dist));
    const toOutlierBase = holdS.map(s => nearestDistance(s, outliers, dist));
    // "Closer than the nearest 1% of strangers" fires on about 1% of honest
    // records by construction, which is noise rather than signal. The bar here
    // is half the distance of the closest stranger seen at all: a synthetic
    // record that close to an isolated real person did not get there by chance.
    const outlierClose = Math.min(...toOutlierBase) * 0.5;
    const outlierHits = toOutlierSyn.filter(d => d <= outlierClose).length;

    const qiCounts = new Map();
    for (const s of synth) {
      const k = QUASI_IDENTIFIERS.map(f => String(s[f])).join('|');
      qiCounts.set(k, (qiCounts.get(k) || 0) + 1);
    }
    let belowK = 0, uniques = 0;
    for (const s of synth) {
      const n2 = qiCounts.get(QUASI_IDENTIFIERS.map(f => String(s[f])).join('|'));
      if (n2 < 5) belowK++;
      if (n2 === 1) uniques++;
    }

    const dMem = memS.map(s => nearestDistance(s, synS, dist));
    const dNon = holdS.map(s => nearestDistance(s, synS, dist));
    const memAuc = auc(dMem.concat(dNon).map(d => -d), dMem.map(() => 1).concat(dNon.map(() => 0)));

    const closeThreshold = percentile(dcrBase, 1);
    let rareAndClose = 0;
    for (let i = 0; i < synS.length; i++) {
      const k = QUASI_IDENTIFIERS.map(f => String(synS[i][f])).join('|');
      if ((qiCounts.get(k) || 0) === 1 && dcrSyn[i] <= closeThreshold) rareAndClose++;
    }

    return {
      exact_match_rate: exact / synth.length, exact_match_count: exact,
      null_exact_count: nullExact,
      excess_exact: Math.max(0, exact - Math.max(2, 3 * nullExact)),
      zero_distance_rate: zeroDist / synth.length, zero_distance_count: zeroDist,
      dcr_syn_median: median(dcrSyn), dcr_syn_p5: percentile(dcrSyn, 5),
      dcr_baseline_median: median(dcrBase),
      dcr_ratio: median(dcrBase) > 0 ? median(dcrSyn) / median(dcrBase) : 1,
      outlier_hit_rate: outlierHits / synS.length, outlier_hits: outlierHits,
      outlier_count: outliers.length, outlier_close_threshold: outlierClose,
      pct_below_k5: belowK / synth.length, unique_qi_rate: uniques / synth.length,
      membership_auc: memAuc, membership_advantage: Math.abs(memAuc - 0.5) * 2,
      rare_and_close_rate: rareAndClose / synS.length, close_threshold: closeThreshold,
      samples: { synthetic: synS.length, source: srcS.length, members: memS.length, non_members: holdS.length, full_synthetic: synth.length }
    };
  }

  /* ---------- 12. Bias / subgroup ---------- */
  function twoProp(x1, n1, x2, n2) {
    if (!n1 || !n2) return { z: 0, diff: 0 };
    const p1 = x1 / n1, p2 = x2 / n2;
    const p = (x1 + x2) / (n1 + n2);
    const se = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
    return { z: se > 0 ? (p1 - p2) / se : 0, diff: p1 - p2, p1, p2, se };
  }
  const BIAS_DIMENSIONS = ['age_band', 'sex', 'deprivation_quintile'];

  // Two gates on purpose. Statistical significance alone fires constantly on a
  // large dataset; an effect-size floor alone misses a real shift in a big
  // subgroup. A subgroup is flagged only when the difference is both unlikely
  // to be chance (Bonferroni across every comparison made) and large enough to
  // change what a tester would conclude.
  function bias(synth, source, opts) {
    const o = Object.assign({ familyAlphaZ: 3.5, minDiffRate: 0.04, minDiffShare: 0.035, minExpected: 25 }, opts || {});
    const groups = [];
    for (const dim of BIAS_DIMENSIONS) {
      const levels = Array.from(new Set(source.map(r => String(r[dim]))));
      for (const lv of levels) {
        const ss = synth.filter(r => String(r[dim]) === lv);
        const rr = source.filter(r => String(r[dim]) === lv);
        const shareT = twoProp(ss.length, synth.length, rr.length, source.length);
        const tooSmall = ss.length < o.minExpected || rr.length < o.minExpected;
        const rateT = tooSmall ? { z: 0, diff: 0, p1: 0, p2: 0 }
          : twoProp(ss.filter(r => r.attendance_outcome === 'No-show').length, ss.length,
                    rr.filter(r => r.attendance_outcome === 'No-show').length, rr.length);
        const shareFlag = Math.abs(shareT.z) > o.familyAlphaZ && Math.abs(shareT.diff) >= o.minDiffShare;
        const rateFlag = !tooSmall && Math.abs(rateT.z) > o.familyAlphaZ && Math.abs(rateT.diff) >= o.minDiffRate;
        groups.push({
          dimension: dim, level: lv, n_syn: ss.length, n_src: rr.length,
          share_syn: shareT.p1, share_src: shareT.p2, share_z: shareT.z,
          rate_syn: rateT.p1, rate_src: rateT.p2, rate_z: rateT.z,
          too_small: tooSmall, flagged: shareFlag || rateFlag,
          reason: shareFlag ? 'representation' : (rateFlag ? 'no-show rate' : null)
        });
      }
    }
    return {
      groups,
      flagged: groups.filter(g => g.flagged),
      too_small: groups.filter(g => g.too_small).length,
      worst: groups.slice().sort((a, b) => Math.abs(b.rate_z) - Math.abs(a.rate_z))[0]
    };
  }

  /* ---------- 13. Edge-case conditional rates ---------- */
  // Two-sided critical z after a Bonferroni correction across k groups, at a
  // family-wise 5%. Exact to two decimals for every k this service can
  // produce (there are seven edge cases in total).
  const Z_CRIT = { 1: 1.96, 2: 2.24, 3: 2.39, 4: 2.50, 5: 2.58, 6: 2.64, 7: 2.69 };

  function edgeRates(synth, source, keys) {
    const ks = (keys || []).filter(k => EDGE_CASES[k]);
    // Testing every group at a flat 2 standard errors looks rigorous and is
    // not: with five groups, pure chance puts at least one outside that band
    // about a fifth of the time, so the check would cry wolf on clean data.
    // The gate therefore corrects for the number of groups tested and also
    // requires the gap to be big enough to change what a tester concludes.
    // `within2se` is kept unchanged alongside it as the raw acceptance measure.
    const zCrit = Z_CRIT[Math.min(Math.max(ks.length, 1), 7)] || 2.69;
    const MIN_GAP = 0.03;
    return ks.map(k => {
      const ec = EDGE_CASES[k];
      const ss = synth.filter(ec.covariate), rr = source.filter(ec.covariate);
      const t = twoProp(ss.filter(r => r.attendance_outcome === 'No-show').length, ss.length,
                        rr.filter(r => r.attendance_outcome === 'No-show').length, rr.length);
      const tooSmall = ss.length < 25 || rr.length < 25;
      return {
        key: k, label: ec.label, n_syn: ss.length, n_src: rr.length,
        rate_syn: t.p1 || 0, rate_src: t.p2 || 0, z: t.z, diff: t.diff || 0,
        within2se: Math.abs(t.z) <= 2,
        flagged: !tooSmall && Math.abs(t.z) > zCrit && Math.abs(t.diff || 0) >= MIN_GAP,
        z_crit: zCrit, too_small: tooSmall
      };
    });
  }

  function coverage(rows, required) {
    return (required || []).filter(k => EDGE_CASES[k]).map(k => {
      const ec = EDGE_CASES[k];
      const m = rows.filter(ec.test);
      return {
        key: k, label: ec.label, count: m.length,
        natural: m.filter(r => r.edge_case_topup === 'No').length,
        topped_up: m.filter(r => r.edge_case_topup === 'Yes').length
      };
    });
  }

  /* ---------- 14. Workflow outcomes (assumptions, clearly labelled) ---------- */
  function workflowOutcomes(res) {
    return {
      disclaimer: 'Every figure in this panel is an ASSUMPTION for a business case, not a measurement. None of it is observed at St. Joseph’s. Validate each one in a pilot before it appears in a budget.',
      items: [
        { metric: 'Days to usable test data, today', range: '15 to 40 working days', basis: 'Assumption. Covers scoping, privacy review, extraction queue and validation — the delay sources the client named in the 22 Oct Q&A. Not measured.' },
        { metric: 'Days to usable test data, with the service', range: '0.5 to 3 working days', basis: 'Assumption. Generation itself is about ' + (res && res.runMs ? (res.runMs / 1000).toFixed(1) + ' seconds' : 'seconds') + '; the range is dominated by the two human approval gates, not by compute.' },
        { metric: 'Analyst hours released per request', range: '4 to 12 hours', basis: 'Assumption. Time no longer spent hand-building and patching test fixtures.' },
        { metric: 'Test-data requests enabled per year, one program', range: '10 to 40', basis: 'Assumption. Requests that are currently not made because the wait is longer than the project.' },
        { metric: 'Defects caught before go-live', range: 'Directionally higher; no credible number', basis: 'Assumption, and deliberately not quantified. The mechanism is edge-case coverage that hand-built fixtures miss, but we have no baseline defect data, and inventing a percentage here would be false precision.' }
      ]
    };
  }

  /* ---------- 15. Thresholds ----------
     Provenance is declared on every one. Two come from published work; the
     rest were chosen from the negative controls in test-qa.js (a naive
     independent-column generator, column shuffling, a destroyed outcome, copy
     injection and an independent real resample) so that a weak generator fails
     and an honest one passes. They were NOT tuned to make a run look green. */
  const THRESHOLDS = {
    tvd_ratio: { pass: 1.45, review: 1.90, provenance: 'project-set (control-calibrated)', note: 'Per-variable distance as a multiple of the noise floor measured on a real sample of the same size. 1.0 means indistinguishable from a second real sample.' },
    pair_ratio: { pass: 1.25, review: 1.60, provenance: 'project-set (control-calibrated)', note: 'Joint-distribution distance as a multiple of the same-size noise floor. Chosen from the control table: honest and real-resample runs sit near 1.0, a naive independent-column generator near 2.0.' },
    c2st_margin: { pass: 0.050, review: 0.068, provenance: 'project-set (control-calibrated)', note: 'How much better than the noise floor a classifier does at telling synthetic from real. 0 means no better than chance.' },
    corr_ratio: { pass: 1.30, review: 1.70, provenance: 'project-set (control-calibrated)' },
    utility_ratio: { pass: 0.80, review: 0.50, provenance: 'project-set (control-calibrated)', note: 'Graded on the lower and upper bounds of a paired bootstrap interval, so a verdict is not read off a point estimate.' },
    sign_agreement: { pass: 0.90, review: 0.70, provenance: 'project-set (control-calibrated)' },
    edge_rate: { z: 2, provenance: 'project-set', note: 'Conditional no-show rate for each edge-case group is compared with the source, Bonferroni-corrected across the groups tested and requiring at least a 3 percentage point gap, so the check does not fire on chance alone.' },
    exact_match: { chance_multiple: 3, fail: 0.005, provenance: 'project-set', note: 'Scored against the number of exact matches an independent real sample of the same size produces by coincidence. More than three times that is REVIEW; above 0.5% of the dataset is FAIL regardless.' },
    membership_auc: { pass: 0.55, review: 0.60, provenance: 'project-set', note: '0.50 is no signal. Read alongside the 0.09 benchmark below.' },
    membership_advantage_benchmark: { value: 0.09, provenance: 'published', note: 'Commonly used threshold for meaningful identity disclosure in fully synthetic health data (El Emam, Mosquera & Bass, JMIR 2020).' },
    identity_proxy: { pass: 0.09, review: 0.15, provenance: 'published benchmark', note: 'Read against the 0.09 threshold above. The quantity computed is a proxy for that risk, not an implementation of their model.' },
    outlier_proximity: { pass: 0.004, review: 0.010, provenance: 'project-set', note: 'Share of synthetic records sitting closer to an isolated source record than half the distance of the closest genuine non-member. Calibrated so honest runs score ~0 and injected near-copies are caught.' },
    dcr_ratio: { pass: 0.90, review: 0.80, provenance: 'project-set' },
    k_anonymity: { k: 5, provenance: 'reported, not scored', note: 'k=5 is a widely used minimum equivalence-class size for de-identified data. Not used as a gate here: it presumes each record belongs to a real person, which is false for fully synthetic data.' },
    rules: { review: 0, fail: 0.005, provenance: 'project-set', note: 'Any domain-logic violation is at least REVIEW; above 0.5% it is FAIL.' },
    bias: { z: 3.5, provenance: 'project-set (control-calibrated)', note: 'Bonferroni-style z across every subgroup comparison, combined with an effect-size floor, so honest runs do not raise false alarms.' }
  };

  /* ---------- 16. Verdicts ---------- */
  function gradeLower(v, pass, review) { return v <= pass ? 'PASS' : (v <= review ? 'REVIEW' : 'FAIL'); }
  function gradeHigher(v, pass, review) { return v >= pass ? 'PASS' : (v >= review ? 'REVIEW' : 'FAIL'); }
  // Interval grading: only claim PASS when the whole interval clears the bar,
  // only claim FAIL when the whole interval is below the review bar, and say
  // "inconclusive" in between rather than reporting noise as a verdict.
  function gradeInterval(ci, pass, review) {
    if (ci[0] >= pass) return { status: 'PASS', inconclusive: false };
    if (ci[1] < review) return { status: 'FAIL', inconclusive: false };
    return { status: 'REVIEW', inconclusive: !(ci[1] < pass) };
  }
  const pct = x => (x * 100).toFixed(1) + '%';

  function verdicts(fid, util, priv, extra) {
    const e = extra || {};
    const v = [];

    const nref = fid.nullRef ? ' Measured against a noise floor of ' : '';
    v.push({
      id: 'fidelity', group: 'Fidelity', label: 'Each variable matches the source',
      value: fid.tvd_ratio, display: fid.tvd_ratio.toFixed(2) + '× floor',
      detail: 'Mean total variation distance across ' + (CATEGORICAL.length + NUMERIC.length) + ' variables is ' + fid.mean_tvd.toFixed(3) + '.'
        + (fid.nullRef ? nref + fid.nullRef.mean_tvd.toFixed(3) + ' — what a genuinely independent sample of real records of the same size scores — so this is ' + fid.tvd_ratio.toFixed(2) + '× the floor; 1.0 would be indistinguishable from real.' : '')
        + ' Largest gap: ' + fid.per_variable[0].field.replace(/_/g, ' ') + ' at ' + fid.per_variable[0].tvd.toFixed(3) + '.',
      status: gradeLower(fid.tvd_ratio, THRESHOLDS.tvd_ratio.pass, THRESHOLDS.tvd_ratio.review),
      cause: fid.natural && fid.tvd_ratio > THRESHOLDS.tvd_ratio.pass && fid.natural.tvd_ratio <= THRESHOLDS.tvd_ratio.pass ? 'edge-cases' : null,
      threshold: '≤ ' + THRESHOLDS.tvd_ratio.pass + '× floor', provenance: THRESHOLDS.tvd_ratio.provenance
    });
    v.push({
      id: 'pairs', group: 'Fidelity', label: 'Combinations of variables match too',
      value: fid.pair_ratio, display: fid.pair_ratio.toFixed(2) + '× floor',
      detail: 'Joint distance across ' + KEY_PAIRS.length + ' key variable pairs is ' + fid.mean_pair_tvd.toFixed(3)
        + (fid.nullRef ? ', against a same-size noise floor of ' + fid.nullRef.mean_pair_tvd.toFixed(3) + '.' : '.')
        + ' Getting every column right one at a time but the combinations wrong is the signature of a generator that samples columns independently, and it is invisible to the per-variable check above. Largest gap: '
        + fid.worst_pair.pair + ' at ' + fid.worst_pair.tvd.toFixed(3) + '.',
      status: gradeLower(fid.pair_ratio, THRESHOLDS.pair_ratio.pass, THRESHOLDS.pair_ratio.review),
      threshold: '≤ ' + THRESHOLDS.pair_ratio.pass + '× floor', provenance: THRESHOLDS.pair_ratio.provenance
    });
    v.push({
      id: 'c2st', group: 'Fidelity', label: 'A classifier cannot tell synthetic from real',
      value: fid.c2st_margin, display: (fid.c2st_margin >= 0 ? '+' : '') + fid.c2st_margin.toFixed(3),
      detail: 'A model trained to separate synthetic records from real ones, using ' + fid.c2st.features + ' features including pairwise interactions, scores AUC '
        + fid.c2st.auc.toFixed(3) + (fid.nullRef ? ' against ' + fid.nullRef.c2st.toFixed(3) + ' for real-against-real at the same size' : '')
        + '. The figure shown is the difference: 0 means the classifier does no better on synthetic data than it does on genuinely real data.',
      status: gradeLower(fid.c2st_margin, THRESHOLDS.c2st_margin.pass, THRESHOLDS.c2st_margin.review),
      cause: fid.natural && fid.c2st_margin > THRESHOLDS.c2st_margin.pass && fid.natural.c2st_margin <= THRESHOLDS.c2st_margin.pass ? 'edge-cases' : null,
      threshold: '≤ +' + THRESHOLDS.c2st_margin.pass, provenance: THRESHOLDS.c2st_margin.provenance
    });
    v.push({
      id: 'correlation', group: 'Fidelity', label: 'Relationships between variables hold',
      value: fid.corr_ratio, display: fid.corr_ratio.toFixed(2) + '× floor',
      detail: 'Mean absolute difference in pairwise correlation is ' + fid.mean_corr_delta.toFixed(3)
        + (fid.nullRef ? ', against a same-size noise floor of ' + fid.nullRef.mean_corr_delta.toFixed(3) + '.' : '.')
        + ' Largest gap: ' + fid.worst_corr_pair.pair + ' (' + fid.worst_corr_pair.delta.toFixed(3) + ').',
      status: gradeLower(fid.corr_ratio, THRESHOLDS.corr_ratio.pass, THRESHOLDS.corr_ratio.review),
      threshold: '≤ ' + THRESHOLDS.corr_ratio.pass + '× floor', provenance: THRESHOLDS.corr_ratio.provenance
    });

    const ug = gradeInterval(util.ratio_ci, THRESHOLDS.utility_ratio.pass, THRESHOLDS.utility_ratio.review);
    v.push({
      id: 'utility', group: 'Utility', label: 'Conclusions survive the swap to real data',
      value: util.ratio, display: pct(util.ratio) + '  [' + pct(util.ratio_ci[0]) + ' – ' + pct(util.ratio_ci[1]) + ']',
      detail: 'A no-show model trained only on synthetic data scores AUC ' + util.tstr_auc.toFixed(3)
        + ' on ' + util.holdout_n + ' held-out real records (' + util.holdout_positives + ' no-shows), against '
        + util.trtr_auc.toFixed(3) + ' for the same model trained on real data. The bracket is a 95% paired bootstrap interval.'
        + (ug.inconclusive ? ' Inconclusive: sampling noise. The interval spans the threshold, so this run cannot tell a good dataset from a marginal one.' : ''),
      status: ug.status, inconclusive: ug.inconclusive,
      threshold: 'lower bound ≥ ' + pct(THRESHOLDS.utility_ratio.pass), provenance: THRESHOLDS.utility_ratio.provenance
    });

    const dg = gradeInterval(util.sign_ci, THRESHOLDS.sign_agreement.pass, THRESHOLDS.sign_agreement.review);
    const flipped = util.coefficients.filter(c => c.material && !c.agrees).map(c => c.name);
    const misleadingNames = util.coefficients.filter(c => c.misleading).map(c => c.name);
    v.push({
      id: 'drivers', group: 'Utility', label: 'Drivers point the same way',
      value: util.sign_agreement, display: pct(util.sign_agreement) + '  [' + pct(util.sign_ci[0]) + ' – ' + pct(util.sign_ci[1]) + ']',
      detail: 'Share of the ' + util.material_drivers + ' drivers the real model resolves that the synthetic data does not actively get backwards. A driver counts against this only if it points the opposite way AND is resolved confidently enough that a tester would believe it; a merely uninformative estimate is not misleading. '
        + (misleadingNames.length ? 'Confidently backwards: ' + misleadingNames.join(', ') + '.' : (flipped.length ? 'Pointing the other way but too uncertain to mislead: ' + flipped.join(', ') + '.' : 'No driver disagrees.'))
        + ' The bracket simulates both coefficient vectors from their sampling distributions.'
        + (dg.inconclusive ? ' Inconclusive: sampling noise.' : ''),
      status: dg.status, inconclusive: dg.inconclusive,
      threshold: 'lower bound ≥ ' + pct(THRESHOLDS.sign_agreement.pass), provenance: THRESHOLDS.sign_agreement.provenance
    });

    if (e.edgeRates && e.edgeRates.length) {
      const off = e.edgeRates.filter(x => x.flagged);
      const small = e.edgeRates.filter(x => x.too_small);
      v.push({
        id: 'edge_rates', group: 'Utility', label: 'Edge-case rates are not distorted',
        value: off.length, display: off.length ? off.length + ' group(s) off' : 'all within 2 SE',
        detail: 'For every edge-case group, the no-show rate in the released data is compared with the same group in the source, at a significance level corrected for the '
          + e.edgeRates.length + ' group(s) tested and requiring a gap of at least 3 percentage points. '
          + (off.length
            ? 'Off: ' + off.map(x => x.label + ' (' + pct(x.rate_syn) + ' against ' + pct(x.rate_src) + ', z=' + x.z.toFixed(1) + ')').join('; ') + '.'
            : 'No group differs by more than chance and a material margin.')
          + (small.length ? ' Too small to judge: ' + small.map(x => x.label).join('; ') + '.' : ''),
        status: off.length ? (off.length > 1 ? 'FAIL' : 'REVIEW') : 'PASS',
        threshold: 'no group off', provenance: THRESHOLDS.edge_rate.provenance
      });
    }

    // --- privacy ---
    const chanceBar = Math.max(2, 3 * priv.null_exact_count);
    const copyStatus = priv.exact_match_rate > THRESHOLDS.exact_match.fail ? 'FAIL'
      : (priv.exact_match_count > chanceBar ? 'REVIEW' : 'PASS');
    v.push({
      id: 'copying', group: 'Privacy',
      label: copyStatus === 'PASS' ? 'No source record was reproduced' : 'Source records were reproduced',
      value: priv.exact_match_rate,
      display: priv.exact_match_count + ' exact / ' + priv.zero_distance_count + ' identical',
      detail: 'Checked by hashing the full ' + priv.samples.full_synthetic + '-record synthetic set against the whole source, not a sample. '
        + priv.exact_match_count + ' records (' + pct(priv.exact_match_rate) + ') reproduce a source record across every released field; '
        + priv.zero_distance_count + ' match on every field an adversary could already know. An independent real sample of the same size hits '
        + priv.null_exact_count + ' by pure coincidence, so the bar for this run is ' + chanceBar + '. '
        + (copyStatus === 'PASS'
          ? 'At or below the coincidence rate, so nothing was copied.'
          : 'Above what coincidence explains. A generator that memorises records leaks the people in them, however good the aggregate statistics look.'),
      status: copyStatus, threshold: '≤ coincidence rate', provenance: THRESHOLDS.exact_match.provenance
    });
    v.push({
      id: 'dcr', group: 'Privacy', label: 'Synthetic records sit no closer than a stranger',
      value: priv.dcr_ratio, display: priv.dcr_ratio.toFixed(2) + '×',
      detail: 'Median distance from a synthetic record to its nearest source record, relative to the same distance for a genuine non-member. Below 1.0 and falling indicates memorisation.',
      status: gradeHigher(priv.dcr_ratio, THRESHOLDS.dcr_ratio.pass, THRESHOLDS.dcr_ratio.review),
      threshold: '≥ 0.90×', provenance: THRESHOLDS.dcr_ratio.provenance
    });
    v.push({
      id: 'outliers', group: 'Privacy', label: 'Isolated source records were not echoed',
      value: priv.outlier_hit_rate, display: pct(priv.outlier_hit_rate),
      detail: 'The ' + priv.outlier_count + ' most isolated records in the source carry the most identity risk, because there is nobody for them to hide behind. '
        + priv.outlier_hits + ' synthetic records sit closer to one of them than half the distance of the closest genuine non-member — a proximity coincidence does not explain.',
      status: gradeLower(priv.outlier_hit_rate, THRESHOLDS.outlier_proximity.pass, THRESHOLDS.outlier_proximity.review),
      threshold: '≤ ' + pct(THRESHOLDS.outlier_proximity.pass), provenance: THRESHOLDS.outlier_proximity.provenance
    });
    v.push({
      id: 'membership', group: 'Privacy', label: 'No trace of who was in the source',
      value: priv.membership_auc, display: priv.membership_auc.toFixed(3),
      detail: 'Membership-disclosure proxy. An adversary scoring records by closeness to the synthetic data separates source members from non-members at AUC '
        + priv.membership_auc.toFixed(3) + '; 0.500 is pure chance. Relative advantage ' + priv.membership_advantage.toFixed(3) + ' against the 0.09 benchmark.',
      status: gradeLower(priv.membership_auc, THRESHOLDS.membership_auc.pass, THRESHOLDS.membership_auc.review),
      threshold: '≤ 0.55', provenance: THRESHOLDS.membership_auc.provenance
    });
    v.push({
      id: 'identity', group: 'Privacy', label: 'No record is both rare and close',
      value: priv.rare_and_close_rate, display: (priv.rare_and_close_rate * 100).toFixed(2) + '%',
      detail: 'Share of synthetic records that are unique on the quasi-identifiers AND sit closer to a real source record than 99% of genuine non-members. Neither condition alone is disclosure. Proxy measure, read against the 0.09 benchmark.',
      status: gradeLower(priv.rare_and_close_rate, THRESHOLDS.identity_proxy.pass, THRESHOLDS.identity_proxy.review),
      threshold: '≤ 0.09', provenance: THRESHOLDS.identity_proxy.provenance
    });
    v.push({
      id: 'kanon', group: 'Privacy', label: 'Sparse quasi-identifier cells',
      value: priv.pct_below_k5, display: pct(priv.pct_below_k5),
      detail: 'Share of records whose combination of ' + QUASI_IDENTIFIERS.join(', ') + ' appears fewer than 5 times; ' + pct(priv.unique_qi_rate)
        + ' are unique. Reported for transparency, not scored: classical k-anonymity presumes every record maps to a real person, which is false for fully synthetic data.',
      status: 'CONTEXT', threshold: 'not scored', provenance: THRESHOLDS.k_anonymity.provenance
    });

    if (e.bias) {
      const fl = e.bias.flagged;
      v.push({
        id: 'bias', group: 'Bias', label: 'No subgroup is misrepresented',
        value: fl.length, display: fl.length ? fl.length + ' subgroup(s) flagged' : 'none flagged',
        detail: 'Representation and no-show rate compared against the source for every level of ' + BIAS_DIMENSIONS.join(', ') + '. '
          + (fl.length
            ? 'Flagged: ' + fl.map(g => g.dimension.replace(/_/g, ' ') + ' ' + g.level + ' — ' + g.reason
                + ' (' + pct(g.reason === 'representation' ? g.share_syn : g.rate_syn) + ' against '
                + pct(g.reason === 'representation' ? g.share_src : g.rate_src) + ')').join('; ') + '.'
            : 'No subgroup differs by more than chance and a material margin.')
          + (e.bias.too_small ? ' ' + e.bias.too_small + ' subgroup(s) too small to judge.' : ''),
        status: fl.length ? (fl.length > 2 ? 'FAIL' : 'REVIEW') : 'PASS',
        threshold: 'none flagged', provenance: THRESHOLDS.bias.provenance
      });
    }

    if (e.rules) {
      const bad = e.rules.per_rule.filter(r => r.count > 0);
      v.push({
        id: 'rules', group: 'Integrity', label: 'Records obey the clinic’s own logic',
        value: e.rules.rate, display: e.rules.total ? e.rules.total + ' violation(s)' : 'none',
        detail: bad.length
          ? 'Violations: ' + bad.map(r => r.id + ' ' + r.label + ' (' + r.count + ')').join('; ') + '. A record that could not happen in the clinic will send a tester chasing a bug that does not exist.'
          : 'All ' + RULES.length + ' rules hold: ' + RULES.map(r => r.id).join(', ') + '.',
        status: e.rules.rate > THRESHOLDS.rules.fail ? 'FAIL' : (e.rules.total > 0 ? 'REVIEW' : 'PASS'),
        threshold: '0 violations', provenance: THRESHOLDS.rules.provenance
      });
    }
    if (fid.natural) {
      for (const item of v) {
        if (item.cause !== 'edge-cases') continue;
        const share = 1 - fid.natural.n / (fid.natural.n + (e.topupCount || 0));
        item.detail += ' This is caused by the edge-case records you asked for, not by the generator: they are '
          + pct(share) + ' of the dataset, and on the naturally generated records alone this measure is '
          + (item.id === 'c2st' ? (fid.natural.c2st_margin >= 0 ? '+' : '') + fid.natural.c2st_margin.toFixed(3) : fid.natural.tvd_ratio.toFixed(2) + '× floor')
          + ', which passes. Raise the record count or lower the edge-case minimum to bring the released set back into line.';
      }
    }
    return v;
  }

  function overall(v) {
    if (v.some(x => x.status === 'FAIL')) return 'FAIL';
    if (v.some(x => x.status === 'REVIEW')) return 'REVIEW';
    return 'PASS';
  }

  /* ---------- 17. Full run ---------- */
  const DEFAULTS = { sourceN: 12000, holdoutFrac: 0.30, sourceSeed: 97531 };

  function makeSplit(opts) {
    const o = Object.assign({}, DEFAULTS, opts || {});
    const source = makeSourceExtract(o.sourceN, o.sourceSeed);
    const cut = Math.floor(source.length * (1 - o.holdoutFrac));
    return { source, train: source.slice(0, cut), holdout: source.slice(cut) };
  }

  function evaluate(rows, split, spec, meta) {
    const seed = (spec && spec.seed) || 1;
    const fid = fidelity(rows, split.train, seed);
    const nul = nullFidelity(split, rows.length, seed);
    const safe = (a, b) => b > 1e-9 ? a / b : 1;
    fid.nullRef = nul;
    fid.tvd_ratio = safe(fid.mean_tvd, nul.mean_tvd);
    fid.pair_ratio = safe(fid.mean_pair_tvd, nul.mean_pair_tvd);
    fid.corr_ratio = safe(fid.mean_corr_delta, nul.mean_corr_delta);
    fid.c2st_margin = fid.c2st.auc - nul.c2st;

    // Deliberately oversampling rare cases makes the released set genuinely
    // unrepresentative, and the checks above must say so. But "you asked for
    // this" and "the generator is broken" are different diagnoses, so the same
    // measurements are repeated on the naturally generated records alone,
    // which tells the user which of the two they are looking at.
    const natural = rows.filter(x => x.edge_case_topup === 'No');
    if (natural.length >= 200 && natural.length < rows.length) {
      const nf = fidelity(natural, split.train, seed + 1);
      const nn = nullFidelity(split, natural.length, seed + 1);
      fid.natural = {
        n: natural.length,
        tvd_ratio: safe(nf.mean_tvd, nn.mean_tvd),
        pair_ratio: safe(nf.mean_pair_tvd, nn.mean_pair_tvd),
        c2st_margin: nf.c2st.auc - nn.c2st
      };
    }
    const util = utility(rows, split.train, split.holdout, seed);
    const priv = privacy(rows, split.train, split.holdout);
    const bi = bias(rows, split.train);
    const ru = ruleViolations(rows);
    const er = edgeRates(rows, split.train, spec && spec.required_edge_cases);
    const v = verdicts(fid, util, priv, { bias: bi, rules: ru, edgeRates: er, topupCount: (meta && meta.topupCount) || 0 });
    return Object.assign({
      spec, rows, fidelity: fid, utility: util, privacy: priv, bias: bi, rules: ru, edgeRates: er,
      verdicts: v, overall: overall(v),
      coverage: coverage(rows, spec && spec.required_edge_cases),
      sourceTrainN: split.train.length, sourceHoldoutN: split.holdout.length,
      seed: spec ? spec.seed : null
    }, meta || {});
  }

  function run(spec, opts) {
    const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const n = spec && Number(spec.n_records);
    if (!isFinite(n) || n < 1) {
      return { infeasible: true, warnings: ['A record count of at least 1 is required (50 or more for the quality checks to mean anything).'], spec, rows: [], verdicts: [], overall: 'FAIL', coverage: [] };
    }
    const o = Object.assign({}, DEFAULTS, opts || {});
    const split = o.split || makeSplit(o);
    const gen = generate(spec, split.train, spec.seed || 42);
    if (gen.infeasible) {
      return { infeasible: true, warnings: gen.warnings, spec, rows: [], verdicts: [], overall: 'FAIL', coverage: [] };
    }
    const res = evaluate(gen.rows, split, spec, {
      topupCount: gen.topupCount, warnings: gen.warnings, plan: gen.plan,
      workflow: null, split: null
    });
    res.runMs = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
    res.workflow = workflowOutcomes(res);
    return res;
  }

  /* ---------- 18. Fact sheet and statement verification ----------
     The reporting agent is the one place a language model's words reach the
     reader. A QA mock that claimed "99.7% fidelity, membership AUC 0.31,
     everything PASSED" on a REVIEW dataset was shown verbatim. So every number
     the model writes is checked back against the fact sheet it was given, and
     every claim about the overall verdict is checked against the measured one.
     Anything unverified is replaced by the deterministic template. */

  function factSheet(res) {
    const lines = [];
    lines.push('Overall verdict: ' + res.overall);
    lines.push('Records: ' + res.rows.length);
    lines.push('Seed: ' + res.seed + ' (the same specification and seed reproduce this dataset exactly in the same browser)');
    lines.push('Intended use: ' + (res.spec ? res.spec.intended_use : 'unspecified'));
    lines.push('Edge-case rows generated: ' + (res.topupCount || 0));
    lines.push('Source extract compared against: ' + res.sourceTrainN + ' records, with ' + res.sourceHoldoutN + ' held back');
    lines.push('Checks: ' + res.verdicts.length + ' in total');
    for (const v of res.verdicts) lines.push('- ' + v.label + ': ' + v.status + ' (' + v.display + '). ' + v.detail);
    for (const w of (res.warnings || [])) lines.push('Warning: ' + w);
    return lines.join('\n');
  }

  function extractNumbers(text) {
    const out = [];
    const re = /-?\d[\d,]*(?:\.\d+)?/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      const raw = m[0];
      const val = parseFloat(raw.replace(/,/g, ''));
      if (!isNaN(val)) {
        const dot = raw.indexOf('.');
        out.push({ raw, val, decimals: dot === -1 ? 0 : raw.length - dot - 1 });
      }
    }
    return out;
  }

  function numberIsAllowed(n, allowed) {
    const tol = Math.max(0.5 * Math.pow(10, -n.decimals), Math.abs(n.val) * 1e-9);
    for (const a of allowed) {
      if (Math.abs(n.val - a) <= tol) return true;              // same number
      if (Math.abs(n.val - a * 100) <= tol) return true;         // proportion quoted as a percentage
      if (Math.abs(n.val * 100 - a) <= Math.max(tol * 100, 0.5)) return true; // and the reverse
    }
    return false;
  }

  const OVERCLAIM = [
    /\b(all|every)\b[^.]{0,60}\b(pass|passed|passes)\b/i,
    /everything\s+(passed|passes|is fine|looks good)/i,
    /\bno\s+(issues|concerns|problems|risks|limitations)\b/i,
    /\bfully\s+(compliant|satisfactory|verified)\b/i,
    /\bwithout\s+reservation\b/i
  ];

  function verifyStatement(text, res) {
    const sheet = factSheet(res);
    const allowed = extractNumbers(sheet).map(n => n.val);
    // Values carried at full precision so a model quoting more decimals than
    // the display string still verifies.
    for (const v of res.verdicts) if (typeof v.value === 'number') { allowed.push(v.value, v.value * 100); }
    allowed.push(res.rows.length, res.seed, res.verdicts.length, res.sourceTrainN, res.sourceHoldoutN, res.topupCount || 0);
    if (res.utility) allowed.push(res.utility.tstr_auc, res.utility.trtr_auc, res.utility.ratio, res.utility.ratio_ci[0], res.utility.ratio_ci[1], res.utility.holdout_n, res.utility.holdout_positives);
    if (res.privacy) allowed.push(res.privacy.membership_auc, res.privacy.dcr_ratio, res.privacy.exact_match_count, res.privacy.zero_distance_count);

    const nums = extractNumbers(text);
    const bad = nums.filter(n => !numberIsAllowed(n, allowed));
    const matched = nums.length - bad.length;

    let contradiction = null;
    if (res.overall !== 'PASS' && OVERCLAIM.some(re => re.test(text))) {
      contradiction = 'it claims everything passed, but the measured verdict is ' + res.overall;
    } else if (res.overall === 'FAIL' && !/fail|not fit|should not be released|cannot be released|do not release/i.test(text)) {
      contradiction = 'the measured verdict is FAIL but the statement never says so';
    } else if (res.overall === 'REVIEW' && !/review|judg|caution|flag|attention|before releas/i.test(text)) {
      contradiction = 'the measured verdict is REVIEW but the statement raises nothing for the reader to weigh';
    }

    const ok = bad.length === 0 && !contradiction && text.trim().length > 120;
    let reason = null;
    if (!ok) {
      if (contradiction) reason = 'The drafted statement contradicted the measurements: ' + contradiction + '.';
      else if (bad.length) reason = 'The drafted statement contained ' + bad.length + ' number(s) that are not in the measured results (' + bad.slice(0, 4).map(b => b.raw).join(', ') + ').';
      else reason = 'The drafted statement was too short to be a usable record.';
    }
    return { ok, checked: nums.length, matched, bad: bad.map(b => b.raw), contradiction, reason };
  }

  function toCSV(rows) {
    const cols = ['record_id', 'pseudo_patient_id'].concat(FIELDS).concat(['edge_case_topup']);
    const esc = x => { const s = String(x); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const lines = [cols.join(',')];
    for (const r of rows) lines.push(cols.map(c => esc(r[c])).join(','));
    return lines.join('\n');
  }

  return {
    REFERENCE, THRESHOLDS, EDGE_CASES, RULES, FIELDS, CATEGORICAL, NUMERIC,
    QUASI_IDENTIFIERS, RELEASED_FIELDS, MATCH_FIELDS, FEATURE_NAMES, KEY_PAIRS,
    BIAS_DIMENSIONS, INTERCEPT, DEFAULTS,
    rng, randn, shuffleInPlace, sampleOf, median, percentile,
    enforceConstraints, ruleViolations, makeSourceExtract, makeSplit,
    buildSynthesiser, synthesiseOne, planEdgeCases, forecast, generate,
    fidelity, nullFidelity, utility, privacy, bias, edgeRates, coverage, workflowOutcomes,
    verdicts, overall, evaluate, run, toCSV, factSheet, verifyStatement, extractNumbers,
    auc, irls, encode, labels, predict, c2st, twoProp
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SDE;
if (typeof window !== 'undefined') window.SDE = SDE;
