/* POLISH-1 regression tests. Offline only: no network, no Supabase.
   Run: node test_polish.mjs */
import fs from 'node:fs';

let pass = 0, fail = 0;
const check = (c, m) => { (c ? pass++ : fail++); console.log((c ? 'PASS ' : 'FAIL ') + m); };

const app = fs.readFileSync('apps-script/JavaScript.html', 'utf8');
const styles = fs.readFileSync('apps-script/Styles.html', 'utf8');
const runtime = fs.readFileSync('dev/supabase_runtime.js', 'utf8');
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));

/* ---- 1. Market accordion ---- */
check(/var marketAccOpen = \{ 0: true \}/.test(app), 'first Market section open by default, rest collapsed');
check(app.includes('market-accordion'), 'Market renders as accordion');
check(app.includes('aria-expanded="\' + (open ? \'true\' : \'false\') + \'"'), 'accordion headers carry aria-expanded');
check(app.includes('aria-controls="market-body-\' + i + \'"'), 'accordion headers control their body');
check(/<button type="button" class="market-hybrid-header"/.test(app), 'accordion headers are native buttons (keyboard operable)');
check(!app.includes('<div class="market-hybrid-header" onclick='), 'old non-keyboard header divs gone');
check(app.includes('market-hybrid-summary'), 'collapsed sections show a summary value');
check(app.includes('weeklySummary') && app.includes('climateSummary'), 'summaries derived from existing data');
check(/marketAccOpen\[index\] = !marketAccOpen\[index\]/.test(app), 'toggle flips session open state');
check(!/localStorage[^\n]*marketAccOpen|marketAccOpen[^\n]*localStorage/.test(app), 'accordion state is session-only, not persisted/synced');
check(app.includes('marketHybridScrollTo('), 'Market tabs still wired (open + scroll to section)');
check(app.includes("sectionNavHtml('market')"), 'Market section rail untouched');
check(styles.includes('.market-accordion .market-hybrid-body[hidden]{display:none}'), 'collapsed accordion bodies hidden');
check(styles.includes('.market-accordion .market-hybrid-swipe{display:flex;flex-direction:column'), 'accordion is vertical, no horizontal swipe');

/* ---- 2. sticky verdict + Fetch bar (phone) ---- */
check(/function polishStickyBar\(master,tone\)/.test(app), 'sticky bar helper exists');
check(app.includes('cdStrip(f)+polishStickyBar(master,tone)'), 'sticky bar rendered with the decision on Sizer and Market');
check(/polish-sticky-fetch" data-action="fetch-market"/.test(app), 'sticky Fetch reuses existing fetch-market handler');
check(app.includes('data-action="fetch-market"\'+(busy?\' disabled\':\'\')'), 'sticky Fetch disabled state mirrors busy (no double-submit)');
check((app.match(/runLiveFetch\(\)/g) || []).length >= 1 && !app.includes('polishFetch'), 'no duplicate fetch logic added');
check(styles.includes('.polish-sticky-bar{display:none}'), 'sticky bar hidden by default (desktop/tablet)');
check(/@media\(max-width:760px\)\{\s*\n\s*\.polish-sticky-bar\{display:flex;[^}]*position:sticky/.test(styles),
  'sticky bar only under phone breakpoint, position sticky');
check(styles.includes('top:var(--polish-sticky-top,120px)'), 'sticky bar pins below nav/budget/rail offset');
check(app.includes('--polish-sticky-top'), 'sticky offset measured in syncStickyRailsTop');
check(/\.polish-sticky-fetch\{margin-left:auto;min-height:44px/.test(styles), 'sticky Fetch is a 44px target');

/* ---- 3. desktop width ---- */
check(/@media\(min-width:1024px\)\{[^}]*max-width:920px!important/.test(styles), 'desktop >=1024 widens Sizer/Market');
check(/@media\(min-width:1180px\)\{[^}]*max-width:1100px!important/.test(styles), 'existing 1180 breakpoint widens further');
check(/\.cd-more\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/.test(styles), 'Sizer fold stack two-column on desktop');
check(/\.market-accordion \.market-hybrid-swipe\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/.test(styles),
  'Market accordion two-column on desktop');
check(styles.includes('overflow-x: clip'), 'horizontal overflow guard kept');

/* ---- 4. calmer cards / secondary text ---- */
check(/\.muted,\.cd-small,\.coin-hint\{font-size:12\.5px!important;color:#a7b4cf\}/.test(styles),
  'secondary text >=12.5px with higher-contrast colour');
check(/\.cd-decision small\{font-size:12\.5px/.test(styles), 'verdict subline larger');
check(styles.includes('.sizer-screen,.market-screen{gap:10px}'), 'consistent screen gap');

/* ---- 5. version v3 + What's new ---- */
check((runtime.match(/window\.CJ_VERSION = 'v9\.10 · 26 Dec 2026'/g) || []).length === 1, 'version bumped to v4, single source');
check(app.includes('Polish (v3)'), "What's new entry for v3 present");
check(app.indexOf('Polish (v3)') < app.indexOf('Trust & clarity (v2)'), "What's new newest first");
check(pkg.scripts.test.includes('test_polish.mjs'), 'npm test runs polish suite');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
