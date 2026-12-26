/* UNIFY-8 (v8) tests. Offline only.
   Unlike the v5 suite (which only asserted the layer text existed — how Soft
   Modern silently lost the cascade), this suite parses Styles.html and
   computes the WINNING declaration for representative elements using
   !important > specificity > source order, ignoring @media blocks
   (desktop assumption; phone input size is asserted separately). */
import fs from 'node:fs';

let pass = 0, fail = 0;
const check = (c, m) => { (c ? pass++ : fail++); console.log((c ? 'PASS ' : 'FAIL ') + m); };

const styles = fs.readFileSync('apps-script/Styles.html', 'utf8');
const app = fs.readFileSync('apps-script/JavaScript.html', 'utf8');
const runtime = fs.readFileSync('dev/supabase_runtime.js', 'utf8');
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));

/* ---------- mini cascade ---------- */
const css = styles.replace(/<\/?style>/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
function parseRules(text) {
  const rules = []; let i = 0, order = 0;
  while (i < text.length) {
    const open = text.indexOf('{', i); if (open < 0) break;
    const prelude = text.slice(i, open).trim();
    let depth = 1, j = open + 1;
    while (j < text.length && depth) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
    const body = text.slice(open + 1, j - 1);
    if (prelude.startsWith('@')) { /* skip @media/@keyframes etc. */ }
    else if (prelude) rules.push({ selectors: splitTop(prelude, ','), body, order: order++ });
    i = j;
  }
  return rules;
}
function splitTop(s, sep) {
  const out = []; let d = 0, cur = '';
  for (const ch of s) {
    if (ch === '(' || ch === '[') d++;
    if (ch === ')' || ch === ']') d--;
    if (ch === sep && d === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
const rules = parseRules(css);
function specificity(sel) {
  let a = 0, b = 0, c = 0;
  const noNot = sel.replace(/:not\(([^)]*)\)/g, (_, inner) => { const s = specificity(inner); a += s[0]; b += s[1]; c += s[2]; return ' '; });
  a += (noNot.match(/#/g) || []).length;
  b += (noNot.match(/\./g) || []).length + (noNot.match(/\[/g) || []).length +
       (noNot.match(/:(?!:)[a-z-]+/g) || []).length;
  c += (noNot.match(/::[a-z-]+/g) || []).length;
  for (const tok of noNot.split(/[\s>+~]+/)) if (/^[a-z][a-z0-9-]*$/i.test(tok)) c++;
  return [a, b, c];
}
/* element descriptor: {tag, id, classes:[], attrs:{}, ancestors:[descriptor...]} */
function compoundMatches(comp, el) {
  const nots = [...comp.matchAll(/:not\(([^)]*)\)/g)].map(m => m[1]);
  for (const n of nots) if (compoundMatches(n, el)) return false;
  const clean = comp.replace(/:not\([^)]*\)/g, '').replace(/::?[a-z-]+(\([^)]*\))?/g, '');
  const tag = clean.match(/^[a-z][a-z0-9-]*/i);
  if (tag && tag[0].toLowerCase() !== el.tag) return false;
  for (const m of clean.matchAll(/#([\w-]+)/g)) if (el.id !== m[1]) return false;
  for (const m of clean.matchAll(/\.([\w-]+)/g)) if (!el.classes.includes(m[1])) return false;
  for (const m of clean.matchAll(/\[([\w-]+)(?:=["']?([^"'\]]*)["']?)?\]/g)) {
    if (!(m[1] in (el.attrs || {}))) return false;
    if (m[2] !== undefined && String(el.attrs[m[1]]) !== m[2]) return false;
  }
  return true;
}
function selectorMatches(sel, el) {
  if (/[+~]/.test(sel)) return false; /* sibling selectors: not modelled */
  const parts = sel.split(/\s*>\s*|\s+/).filter(Boolean);
  if (!compoundMatches(parts[parts.length - 1], el)) return false;
  const anc = el.ancestors || [];
  let ai = anc.length - 1;
  for (let pi = parts.length - 2; pi >= 0; pi--) {
    let found = false;
    while (ai >= 0) { if (compoundMatches(parts[pi], anc[ai])) { found = true; ai--; break; } ai--; }
    if (!found) return false;
  }
  return true;
}
function winner(el, prop) {
  let best = null;
  for (const r of rules) {
    for (const decl of splitTop(r.body, ';')) {
      const m = decl.match(/^\s*([\w-]+)\s*:\s*([\s\S]+)$/);
      if (!m || m[1] !== prop) continue;
      const important = /!important\s*$/.test(m[2]);
      const value = m[2].replace(/!important\s*$/, '').trim();
      for (const sel of r.selectors) {
        if (!selectorMatches(sel, el)) continue;
        const cand = { value, important, spec: specificity(sel), order: r.order, sel };
        if (!best || beats(cand, best)) best = cand;
      }
    }
  }
  return best;
}
function beats(x, y) {
  if (x.important !== y.important) return x.important;
  for (let k = 0; k < 3; k++) if (x.spec[k] !== y.spec[k]) return x.spec[k] > y.spec[k];
  return x.order > y.order;
}
const body = { tag: 'body', classes: ['command-strip-mode'], attrs: { 'data-color-theme': 'paper' } };
const main = { tag: 'main', id: 'main', classes: [] };
const el = (tag, classes, extra = {}) => ({ tag, classes, ...extra, ancestors: [body, main, ...(extra.ancestors || [])] });

/* ---------- winning declarations ---------- */
const card = el('section', ['card']);
check(winner(card, 'border-radius').value === 'var(--sm-radius-panel)', 'cascade: card radius wins Soft Modern panel radius');
check(winner(card, 'padding').value === '16px', 'cascade: card padding 16px (not legacy 8px)');
check(winner(card, 'background').value === 'var(--panel)', 'cascade: card surface is look token');

const title = el('h2', [], { ancestors: [{ tag: 'div', classes: ['page-head'] }] });
check(winner(title, 'font-size').value === '26.9px', 'cascade: page title 26.9px shared header (v9.5 text +12%, not 16px dense)');
const jTitle = el('h2', [], { ancestors: [{ tag: 'div', classes: ['journal-mega'] }] });
check(winner(jTitle, 'font-size').value === '26.9px', 'cascade: Journal header matches page header');

const btn = el('button', ['btn']);
check(winner(btn, 'min-height').value === '44px', 'cascade: primary button 44px target');
check(winner(btn, 'border-radius').value === 'var(--sm-radius-pill)', 'cascade: primary button pill');
check(winner(btn, 'font-size').value === '15.7px', 'cascade: primary button 15.7px type (v9.5)');
const btn2 = el('button', ['btn', 'secondary']);
check(winner(btn2, 'border-radius').value === 'var(--sm-radius-control)', 'cascade: secondary button soft control radius');

const input = el('input', [], { ancestors: [{ tag: 'div', classes: ['field'] }] });
check(winner(input, 'border-radius').value === 'var(--sm-radius-control)', 'cascade: ticket input soft radius (not 3px)');
check(winner(input, 'font-size').value === '16.8px', 'cascade: ticket input 16.8px desktop (v9.5, not 11px)');
check(winner(input, 'min-height').value === '44px', 'cascade: ticket input 44px');
check(winner(input, 'background').value === 'var(--input)', 'cascade: ticket input look token surface');
const label = el('label', [], { ancestors: [{ tag: 'div', classes: ['field'] }] });
check(winner(label, 'font-size').value === '14.6px', 'cascade: field label 14.6px (v9.5)');

const navBtn = el('button', ['cmd-btn'], { ancestors: [{ tag: 'nav', classes: ['cmd-strip'] }] });
check(winner(navBtn, 'min-height').value === '34px', 'cascade: main nav squeezed 34px (v9.11 ultra-minimal top)');
check(winner(navBtn, 'border-radius').value === '0', 'cascade: main nav plain text (v8.1 slim header)');

const weekly = el('section', ['weekly-structure-panel']);
check(winner(weekly, 'background').value === 'var(--panel)', 'cascade: Market weekly panel follows look (not hard-coded dark)');
check(winner(weekly, 'border-radius').value === 'var(--sm-radius-panel)', 'cascade: Market weekly panel radius unified');
for (const cls of ['derivatives-panel', 'prediction-dashboard', 'mfe-mae-panel', 'setup-score-panel',
                   'pattern-library-panel', 'market-section', 'market-hybrid-card', 'market-climate'])
  check(winner(el('section', [cls]), 'background').value === 'var(--panel)', 'cascade: Market ' + cls + ' token surface');
const mTab = el('button', ['market-tab', 'active']);
check(winner(mTab, 'background').value === 'var(--accent)', 'cascade: active Market tab accent token');
check(winner(mTab, 'color').value === 'var(--on-accent)', 'cascade: active Market tab on-accent text');
check(winner(mTab, 'min-height').value === '44px', 'cascade: Market tab 44px target');
const metric = el('div', ['deriv-metric']);
check(winner(metric, 'background').value === 'var(--panel-2)', 'cascade: Market metric box token surface');

const dlg = { tag: 'dialog', id: 'cd-dialog', classes: [], ancestors: [body] };
check(winner(dlg, 'border-radius').value === 'var(--sm-radius-card)', 'cascade: Cue Deck dialog card radius');
check(winner(dlg, 'background').value === 'var(--panel)', 'cascade: Cue Deck dialog look surface');
const trend = { tag: 'div', classes: ['trend-dialog'], ancestors: [body] };
check(winner(trend, 'border-radius').value === 'var(--sm-radius-card)', 'cascade: trend dialog radius unified');

const insightLine = el('path', ['insight-line'], { ancestors: [{ tag: 'div', classes: ['insight-panel'] }] });
check(winner(insightLine, 'stroke').value === 'var(--green)', 'cascade: Insight equity line token green');
const insightLabel = el('div', ['insight-bar-label']);
check(winner(insightLabel, 'color').value === 'var(--muted)', 'cascade: Insight label token muted');

/* Scout one-line bar must stay ultra-minimal under the new layer */
const srp = el('button', ['srp-line'], { ancestors: [{ tag: 'div', id: 'scout-refresh-progress-host', classes: [] }] });
check(winner(srp, 'background').value === 'transparent', 'cascade: Scout one-line stays transparent');
check(winner(srp, 'min-height').value === '44px', 'cascade: Scout one-line 44px target kept');

/* ---------- layer hygiene ---------- */
const layer = styles.slice(styles.indexOf('/* UNIFY-8'));
check(layer.length > 0, 'UNIFY-8 layer present');
check(styles.indexOf('UNIFY-8') > styles.indexOf('SCOUT-ONE-LINE-1'), 'layer is last so it wins ties');
check(!/#[0-9a-fA-F]{3,8}\b/.test(layer.replace(/\/\*[\s\S]*?\*\//g, '')), 'layer hard-codes no hex colours');
check(layer.includes('@media(max-width:760px)') && layer.includes('font-size:16px!important'),
  'phone inputs 16px (no focus zoom)');
for (const look of ['signal', 'electric', 'graphite', 'obsidian', 'amberNight', 'nightVision', 'paper', 'mono']) {
  const block = styles.match(new RegExp(`data-color-theme="${look}"\\]\\{([\\s\\S]*?)\\}`));
  check(!!block && ['--panel:', '--panel-2:', '--input:', '--line:', '--text:', '--muted:',
    '--accent:', '--on-accent:', '--green:', '--yellow:', '--red:'].every(t => block[1].includes(t)),
    'look ' + look + ' defines every token the layer uses');
}

/* ---------- sign-in / account badge tokenised ---------- */
for (const hex of ['#172024', '#4dd797', '#143a30', '#54dfa1', '#eef3f3'])
  check(!runtime.includes(hex), 'runtime no longer hard-codes ' + hex);
check(runtime.includes('crypto-scalping-journal-v1-color-theme-v1'), 'runtime reads stored look key');
check(runtime.includes("document.body.setAttribute('data-color-theme', look)"), 'runtime applies stored look before paint');
check(runtime.includes('background:var(--panel,#151a23)'), 'sign-in card look surface');
check(runtime.includes('background:var(--accent,#ffbd4a);color:var(--on-accent,#241a00)'),
  'sign-in primary button accent/on-accent');
check(!runtime.includes('cj-account-avatar'), 'account circle removed from header (v8.1)');
check(runtime.includes('cj-account-slot'), 'account detail mounts in More (v8.1)');
check(runtime.includes('border-radius:24px') && runtime.includes('border-radius:999px'),
  'sign-in soft shapes kept');

/* ---------- version + What's new ---------- */
check(runtime.includes("window.CJ_VERSION = 'v9.11 · 26 Dec 2026'"), 'version v8');
check(app.includes('One unified look (v8)'), "What's new v8");
check(app.indexOf('Slim header (v8.1)') < app.indexOf('One unified look (v8)'),
  "What's new newest first");
check(pkg.scripts.test.includes('test_unify.mjs'), 'suite wired into npm test');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
