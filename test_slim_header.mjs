/* SLIM-HEADER-1 (v8.1) tests. Offline only.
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
  if (/:hover|:focus/.test(sel)) return false; /* interaction states not modelled */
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


const strip = el('div', ['cmd-strip']);
check(winner(strip,'background').value==='transparent','cascade: nav no box background');
check(winner(strip,'border-radius').value==='0','cascade: nav no box radius');
check(winner(strip,'border-bottom').value==='1px solid var(--line)','cascade: nav hairline token');
const tab=el('button',['cmd-btn'],{ancestors:[{tag:'div',classes:['cmd-strip']}]});
check(winner(tab,'min-height').value==='34px','cascade: tab squeezed 34px (v9.11)');
check(winner(tab,'background').value==='transparent','cascade: tab plain text');
check(winner(tab,'color').value==='var(--muted)','cascade: inactive tab muted token');
const on=el('button',['cmd-btn','on'],{ancestors:[{tag:'div',classes:['cmd-strip']}]});
check(winner(on,'color').value==='var(--text)','cascade: active tab text token');
check(winner(on,'border-bottom').value==='2px solid var(--accent)','cascade: active tab accent underline');
const badge=el('i',['al-badge'],{ancestors:[{tag:'div',classes:['cmd-strip']},{tag:'button',classes:['cmd-btn']}]});
check(winner(badge,'background').value==='transparent','cascade: count superscript no pill');
check(winner(badge,'vertical-align').value==='super','cascade: count superscript');
const bar=el('div',['budget-bar','OPEN']);
check(winner(bar,'background').value==='transparent','cascade: money line transparent');
check(winner(bar,'font-size').value==='11px','cascade: money micro-line 11px (v9.11)');
check(winner(bar,'min-height').value==='0','cascade: money micro-line squeezed height (v9.11)');
const strong=el('strong',[],{ancestors:[{tag:'div',classes:['budget-bar','STOP']}]});
check(winner(strong,'color').value==='var(--red)','cascade: STOP day-left red token');
const tight=el('strong',[],{ancestors:[{tag:'div',classes:['budget-bar','TIGHT']}]});
check(winner(tight,'color').value==='var(--yellow)','cascade: TIGHT day-left amber token');
const chip=el('span',['ticket-chip','down'],{ancestors:[{tag:'div',classes:['budget-bar']}]});
check(winner(chip,'color').value==='var(--red)','cascade: negative ticket red token');
check(winner(chip,'background').value==='transparent','cascade: ticket no pill');
const train=el('button',['train-mini'],{ancestors:[{tag:'div',classes:['budget-bar']}]});
check(winner(train,'min-height').value==='0','cascade: Train micro target (v9.11)');
const budget={tag:'div',id:'budget',classes:[],ancestors:[body]};
check(winner(budget,'display').value==='none','cascade: old budget strip hidden');

const layer=styles.slice(styles.indexOf('/* SLIM-HEADER-1'));
check(layer.length>0 && styles.indexOf('SLIM-HEADER-1')>styles.indexOf('UNIFY-8'),'slim layer last');
check(!/#[0-9a-fA-F]{3,8}\b/.test(layer.replace(/\/\*[\s\S]*?\*\//g,'')),'slim layer no hex colours');
check(app.includes("tab('scout','SCOUT',alBadgeHtml())"),'nav tabs rendered');
check(app.indexOf('budgetBar(computeSession')<app.indexOf("tab('settings','MORE')"),'money line at very top before tabs (v9.11)');
check(app.includes('aria-current="page"'),'aria-current on active tab');
check(app.includes('id="cj-account-slot"'),'account slot in More');
check(app.includes('budget.innerHTML = ""'),'old budget strip emptied');
check(!app.includes('budget-track'),'budget track removed');
check(runtime.includes("getElementById('cj-account-slot')"),'runtime mounts account in More');
check(runtime.includes('cj-account-signout') && runtime.includes('signOut()'),'sign out preserved');
check(!runtime.includes('cj-account-avatar') && !runtime.includes('>CT<'),'CT circle gone');
check(runtime.includes("window.CJ_VERSION = 'v9.11 · 26 Dec 2026'"),'version v8.1');
check(app.includes('Slim header (v8.1)'),"What's new v8.1");
check(pkg.scripts.test.includes('test_slim_header.mjs'),'suite wired into npm test');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
