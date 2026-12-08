/* =====================================================================
   test-e2e.js — the demo click path in a real headless Chromium.
   Fallback mode (no language model), ?demo=1, 1920x1080.
   Writes the five slide screenshots to docs/screenshots/ and the numbers
   the deck quotes to docs/demo-numbers.json.

   node test-e2e.js                 demo path + screenshots + numbers
   node test-e2e.js --stability     also seeds 1-20 of the demo spec

   Needs Playwright (npm i -D playwright, or a global install) and a
   Chromium. Set CHROME_PATH to use an installed Chrome.
   ===================================================================== */
const fs = require('fs');
const path = require('path');
let pw;
try { pw = require('playwright'); } catch (e) {
  try { pw = require(path.join(process.env.NODE_GLOBAL || '/opt/node22/lib/node_modules', 'playwright')); }
  catch (e2) { console.error('Playwright is not installed: npm i -D playwright'); process.exit(2); }
}
const exe = process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(p => fs.existsSync(p));

let fails = 0;
const check = (n, c, d) => { if (!c) fails++; console.log((c ? '  PASS  ' : '  FAIL  ') + n + (d !== undefined ? '   [' + d + ']' : '')); };
const shot = (page, name) => page.screenshot({ path: path.join('docs', 'screenshots', name) });

(async () => {
  const browser = await pw.chromium.launch(exe ? { executablePath: exe } : {});
  const version = browser.version();
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('file://' + path.resolve('index.html') + '?demo=1');
  await page.waitForFunction(() => /fallback|live/.test(document.querySelector('#modeChip').textContent));
  console.log('Chromium ' + version + (exe ? ' (' + exe + ')' : ' (bundled)'));
  check('fallback mode is shown', /deterministic fallback/.test(await page.textContent('#modeChip')));

  // 1. request and scoping
  await page.click('#runScope');
  await page.waitForSelector('#card2:not(.hidden)');
  await page.evaluate(() => document.querySelector('#card1').scrollIntoView({ block: 'start' }));
  await page.evaluate(() => window.scrollBy(0, -90));
  await page.waitForTimeout(300);
  await shot(page, '1-request-and-scoping.png');
  check('demo spec: 5,000 records, seed 42', await page.inputValue('#nrec') === '5000' && await page.inputValue('#seed') === '42');

  // generate
  const t0 = Date.now();
  await page.click('#approveSpec');
  await page.waitForSelector('#card3:not(.hidden)', { timeout: 60000 });
  const wall = Date.now() - t0;
  const ms = parseInt(await page.getAttribute('#runMeta', 'data-ms'), 10);
  check('generation + 15 checks under 8 s in Chromium', ms < 8000, ms + ' ms');

  // 2. agent timeline, 3. summary for Priya
  await page.evaluate(() => document.querySelector('#card3').scrollIntoView({ block: 'start' }));
  await page.evaluate(() => window.scrollBy(0, -90));
  await page.waitForTimeout(300);
  await shot(page, '3-summary-for-priya.png');
  await shot(page, '2-agent-timeline.png');

  const res = await page.evaluate(() => {
    const v = Array.from(document.querySelectorAll('#verdicts .v')).map(x => ({
      status: x.querySelector('.badge').textContent.replace(/[^A-Z]/g, ''),
      label: x.querySelector('.lbl span').textContent,
      value: x.querySelector('.val').textContent }));
    return { verdict: document.querySelector('#hlVerdict').textContent, checks: v };
  });
  const passCount = res.checks.filter(c => c.status === 'PASS').length;
  check('demo verdict is a pass', /Fit for the stated use/.test(res.verdict), res.verdict);

  // report + gate 2
  await page.click('#runReport');
  await page.waitForFunction(() => document.querySelector('#verifyLine').textContent.length > 10);
  check('statement verifies', /verified/.test(await page.textContent('#verifyLine')));
  await page.evaluate(() => document.querySelector('#card4').scrollIntoView({ block: 'start' }));
  await page.evaluate(() => window.scrollBy(0, -90));
  await page.waitForTimeout(300);
  await shot(page, '4-release-gate.png');
  await page.click('#approveRelease');
  await page.waitForSelector('#card5:not(.hidden)');

  // 5. workflow test
  await page.click('#runWf');
  await page.waitForSelector('#wfResult .bars');
  const bars = await page.$$eval('#wfResult .bar b', b => b.map(x => x.textContent).join('/'));
  check('workflow test 0/5/6', bars === '0/5/6', bars);
  await page.evaluate(() => document.querySelector('#card5').scrollIntoView({ block: 'start' }));
  await page.evaluate(() => window.scrollBy(0, -90));
  await page.waitForTimeout(400);
  await shot(page, '5-workflow-test.png');

  // the numbers exactly as the page shows them for the demo run
  const val = label => (res.checks.find(c => c.label === label) || {}).value || '';
  const util = val('Conclusions survive the swap to real data').match(/([\d.]+)%\s*\[([\d.]+)%\s*–\s*([\d.]+)%\]/);
  const topup = parseInt((await page.textContent('#runMeta')).replace(/,/g, '').match(/(\d+) records added/)[1], 10);
  const scored = res.checks.filter(c => c.status !== 'CONTEXT').length;
  const out = {
    date: new Date().toISOString().slice(0, 10), engine: 'Chromium ' + version, mode: 'deterministic fallback',
    spec: '5,000 records, 5 named edge cases, minimum 25 each, seed 42 (?demo=1)',
    in_page_generation_ms: ms, verdict: res.verdict, checks_passed: passCount + ' of ' + scored + ' scored (' + res.checks.length + ' incl. ' + (res.checks.length - scored) + ' context)',
    utility_pct: +util[1], utility_ci_pct: [+util[2], +util[3]],
    membership_auc: +val('No trace of who was in the source'), copying: val('No source record was reproduced'),
    edge_case_rows: topup, edge_case_share_pct: +(topup / 5000 * 100).toFixed(1), workflow_defects_found: bars
  };
  console.log(JSON.stringify(out, null, 2));

  if (process.argv.includes('--stability')) {
    const tab = await page.evaluate(() => {
      const base = Object.assign(AGENTS.Guardrail.parse(document.querySelector('#req').value), {
        required_edge_cases: Array.from(document.querySelectorAll('#ecList input:checked')).map(i => i.value) });
      const split = SDE.makeSplit(); const rows = [];
      for (let s = 1; s <= 20; s++) {
        const r = SDE.run(Object.assign({}, base, { seed: s }), { split });
        rows.push({ seed: s, overall: r.overall, flagged: r.verdicts.filter(v => v.status === 'REVIEW' || v.status === 'FAIL').map(v => v.label + ' ' + v.status) });
      }
      return rows;
    });
    out.stability = { seeds: '1-20', pass: tab.filter(r => r.overall === 'PASS').length, review: tab.filter(r => r.overall === 'REVIEW').length, fail: tab.filter(r => r.overall === 'FAIL').length, rows: tab };
    console.log('stability: ' + out.stability.pass + ' PASS, ' + out.stability.review + ' REVIEW, ' + out.stability.fail + ' FAIL');
  } else if (fs.existsSync('docs/demo-numbers.json')) {
    const prev = JSON.parse(fs.readFileSync('docs/demo-numbers.json', 'utf8'));
    if (prev.stability) out.stability = prev.stability;
  }
  fs.writeFileSync('docs/demo-numbers.json', JSON.stringify(out, null, 2) + '\n');

  check('no console errors on the demo path', errors.length === 0, errors.join(' | ') || 'clean');

  // guided tour: every Next performs the real step
  console.log('\n-- guided tour (?tour=1) --');
  const tp = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const terr = [];
  tp.on('pageerror', e => terr.push(String(e)));
  tp.on('console', m => { if (m.type() === 'error') terr.push(m.text()); });
  await tp.goto('file://' + path.resolve('index.html') + '?tour=1');
  await tp.waitForSelector('#tour:not(.hidden)');
  const steps = await tp.evaluate(() => parseInt(document.querySelector('#tourStep').textContent.match(/of (\d+)/)[1], 10));
  const seen = [];
  for (let i = 1; i <= steps; i++) {
    await tp.waitForFunction(() => !document.querySelector('#tourNext').disabled, null, { timeout: 120000 });
    await tp.waitForTimeout(700);
    const st = await tp.evaluate(() => ({ step: document.querySelector('#tourStep').textContent, title: document.querySelector('#tourTitle').textContent,
      hi: !!document.querySelector('.tour-hi'), busy: document.querySelector('#tourBusy').textContent }));
    seen.push(st);
    if (/Gate 1|Step 5|Agent 5/.test(st.title)) await tp.screenshot({ path: path.join('docs', 'screenshots', 'tour-' + String(i).padStart(2, '0') + '.png') });
    if (i < steps) await tp.click('#tourNext');
  }
  check('tour has ' + steps + ' steps and highlights each target', seen.length === steps && seen.every(x => x.hi), seen.filter(x => !x.hi).map(x => x.title).join(', ') || 'all');
  check('no step reported an error', seen.every(x => !/could not run/.test(x.busy)), seen.map(x => x.busy).filter(Boolean).join(' | ') || 'clean');
  const remedy = await tp.evaluate(() => document.querySelectorAll('#remedy .cand').length);
  const scope = await tp.evaluate(() => (document.querySelector('#scopeDecision .scope') || {}).className || '');
  check('tour ends on a declined out-of-scope request', /decline/.test(scope), scope);
  await tp.click('#tourNext');
  await tp.waitForTimeout(300);
  check('Finish closes the tour and resets', await tp.evaluate(() => document.querySelector('#tour').classList.contains('hidden') && document.querySelectorAll('#timeline .st-i').length === 0));
  check('no console errors during the tour', terr.length === 0, terr.join(' | ') || 'clean');
  seen.forEach(x => console.log('   ' + x.step + ' · ' + x.title));
  await browser.close();
  console.log('\n' + (fails === 0 ? 'ALL E2E CHECKS PASSED' : fails + ' E2E CHECK(S) FAILED'));
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
