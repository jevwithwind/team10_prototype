"""Build the single self-contained index.html from the template, the engine
and the agent layer. No network, no dependencies beyond Python 3."""
import re

t = open('app.template.html', encoding='utf-8').read()
strip = lambda src, name: src.replace(
    "if (typeof module !== 'undefined' && module.exports) module.exports = %s;" % name, "")
engine = strip(open('engine.js', encoding='utf-8').read(), 'SDE')
agents = strip(open('agents.js', encoding='utf-8').read(), 'AGENTS')
for ph in ('/*__ENGINE__*/', '/*__AGENTS__*/'):
    assert ph in t, ph + ' placeholder missing'
out = t.replace('/*__ENGINE__*/', engine).replace('/*__AGENTS__*/', agents)
assert 'http://' not in re.sub(r'http://www\.w3\.org/2000/svg', '', out), 'external http reference'
assert 'fonts.googleapis' not in out, 'no web fonts: the page must render offline'
open('index.html', 'w', encoding='utf-8').write(out)
print('built index.html', len(out), 'bytes,', len(re.findall(r'<script>', out)), 'inline scripts')

# ---- HTML slide deck: deck/slides.src.html -> deck/index.html (self-contained)
import base64, os
d = open('deck/slides.src.html', encoding='utf-8').read()
img = base64.b64encode(open('deck/assets/priya-summary.jpg', 'rb').read()).decode()
demo_url = os.environ.get('DEMO_URL', 'https://jevwithwind.github.io/team10_prototype/?tour=1')
demo_label = os.environ.get('DEMO_LABEL', 'jevwithwind.github.io/team10_prototype')
d = d.replace('{{PRIYA_IMG}}', 'data:image/jpeg;base64,' + img).replace('{{DEMO_URL}}', demo_url).replace('{{DEMO_LABEL}}', demo_label)
assert '{{' not in d, 'unfilled deck placeholder'
open('deck/index.html', 'w', encoding='utf-8').write(d)
print('built deck/index.html', len(d), 'bytes')
