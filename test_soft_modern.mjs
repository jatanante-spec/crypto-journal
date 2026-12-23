/* SOFT-MODERN-1 (v5) regression tests. Offline only: no network, no Supabase.
   Asserts the Soft Modern consistency layer, version marker and What's new.
   Run: node test_soft_modern.mjs */
import fs from 'node:fs';

let pass = 0, fail = 0;
const check = (c, m) => { (c ? pass++ : fail++); console.log((c ? 'PASS ' : 'FAIL ') + m); };

const styles = fs.readFileSync('apps-script/Styles.html', 'utf8');
const app = fs.readFileSync('apps-script/JavaScript.html', 'utf8');
const runtime = fs.readFileSync('dev/supabase_runtime.js', 'utf8');
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));

const layer = styles.split('/* SOFT-MODERN-1')[1]?.split('</style>')[0] || '';
check(layer.length > 0, 'Soft Modern layer present in Styles.html');
check(styles.indexOf('SOFT-MODERN-1') > styles.indexOf('INSIGHT-1'), 'layer appended after v4 Insight styles so it wins ties');

/* one radius scale */
check(layer.includes('--sm-radius-card:20px'), 'card radius token 20px');
check(layer.includes('--sm-radius-panel:18px'), 'panel radius token 18px');
check(layer.includes('--sm-radius-control:14px'), 'control radius token 14px');
check(layer.includes('--sm-radius-pill:999px'), 'pill radius token');
check(layer.includes('--radius:var(--sm-radius-card)'), 'legacy --radius mapped onto the scale');

/* applied across screens */
for (const sel of ['.card', '.insight-panel', '.trust-banner', '.market-hybrid-card',
  '.polish-sticky-bar', '.scout-unified-minimal', '.nav button', '.sec-pill',
  '.more-palette-option', '[role="dialog"]'])
  check(layer.includes(sel), 'soft radius applied to ' + sel);
check(layer.includes('.btn{border-radius:var(--sm-radius-pill)'), 'primary buttons are pills');
check(layer.includes('min-height:44px'), '44px tap targets kept on buttons');
check(layer.includes('input,select,textarea{border-radius:var(--sm-radius-control)}'), 'inputs softened');

/* type + numbers */
check(layer.includes('--sm-text:15px'), 'base type 15px');
check(layer.includes('--sm-secondary:13px'), 'secondary text 13px (above 12.5px floor)');
check(layer.includes('font-variant-numeric:tabular-nums'), 'tabular numbers retained');
check(layer.includes('@media(max-width:760px)') && layer.includes('font-size:16px'), 'phone inputs 16px (no focus zoom)');

/* all 8 looks untouched underneath: layer uses tokens, no hard-coded verdict colours */
check(!/#[0-9a-fA-F]{3,8}/.test(layer), 'layer hard-codes no colours (each look keeps its own)');
for (const look of ['signal', 'electric', 'graphite', 'obsidian', 'amberNight', 'nightVision', 'paper', 'mono'])
  check(styles.includes(`data-color-theme="${look}"`), 'existing look retained: ' + look);
check(layer.includes('background:var(--panel)') && layer.includes('border:1px solid var(--line)'),
  'panels use per-look tokens (Paper light + Night Vision inherit correctly)');
check(layer.includes(':focus-visible{outline:2px solid var(--accent)'), 'visible focus ring in every look');

/* v3/v4 features not removed */
check(styles.includes('.market-accordion .market-hybrid-body[hidden]{display:none}'), 'Market accordions intact');
check(styles.includes('.polish-sticky-bar{display:none}'), 'phone sticky bar intact');
check(styles.includes('.insight-panel{border:1px solid'), 'Insight panel base styles intact');

/* sign-in card softened in runtime */
check(runtime.includes('border-radius:24px'), 'sign-in card radius 24px');
check(runtime.includes('border-radius:999px'), 'sign-in buttons are pills');
check(runtime.includes('border-radius:14px;font-size:16px'), 'sign-in inputs soft, 16px');

/* version + What's new */
check(runtime.includes("window.CJ_VERSION = 'v8.6.1 · 23 Dec 2026'"), 'version marker v7 · 22 Dec 2026');
check(app.includes('22 Dec 2026 — Soft Modern (v5)'), "What's new entry for v5");
check(app.indexOf('Soft Modern (v5)') < app.indexOf('Insight (v4)'), "What's new newest first");
check(pkg.scripts.test.includes('test_soft_modern.mjs'), 'suite wired into npm test');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
