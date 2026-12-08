import re, sys
t = open('app.template.html').read()
bad = ':root[data-theme="dark"] .chip.det,@media (prefers-color-scheme:dark){.chip.det{color:var(--warning)}}'
good = ':root[data-theme="dark"] .chip.det{color:var(--warning)}\n@media (prefers-color-scheme:dark){:root:where(:not([data-theme="light"])) .chip.det{color:var(--warning)}}'
if bad in t: t = t.replace(bad, good)
t = t.replace('.audit .e{display:flex;gap:10px', '.audit .e{display:flex;gap:10px;align-items:baseline')
engine = open('engine.js').read().replace(
  "if (typeof module !== 'undefined' && module.exports) module.exports = SDE;", "")
assert '/*__ENGINE__*/' in t, 'engine placeholder missing'
out = t.replace('/*__ENGINE__*/', engine)
open('index.html','w').write(out)
print('built index.html', len(out), 'bytes')
scripts = re.findall(r'<script>(.*?)</script>', out, re.S)
for i, sc in enumerate(scripts): open('/tmp/chk%d.js' % i, 'w').write(sc)
print('inline scripts:', len(scripts))
