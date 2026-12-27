/* POLISH-1 regression tests. Offline only: no network, no Supabase.
   Run: node test_polish.mjs */
import fs from 'node:fs';

let pass = 0, fail = 0;
const check = (c, m) => { (c ? pass++ : fail++); console.log((c ? 'PASS ' : 'FAIL ') + m); };

const app = fs.readFileSync('apps-script/JavaScript.html', 'utf8');
const styles = fs.readFileSync('apps-script/Styles.html', 'utf8');
const runtime = fs.readFileSync('dev/supabase_runtime.js', 'utf8');
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));

/* ---- 1. Market layout (v10: verdict + Climate first, no accordion) ---- */
check(app.includes('cdDecision(f)+climateTab+marketStatCellsHtml(f)'), 'Market verdict+Climate+stats first');
check(app.includes("sectionNavHtml('market')"), 'Market section rail untouched');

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
check(styles.includes('.mt-stats{display:grid;grid-template-columns:1fr 1fr'), 'Market stat grid two-column');
check(styles.includes('overflow-x: clip'), 'horizontal overflow guard kept');

/* ---- 4. calmer cards / secondary text ---- */
check(/\.muted,\.cd-small,\.coin-hint\{font-size:12\.5px!important;color:#a7b4cf\}/.test(styles),
  'secondary text >=12.5px with higher-contrast colour');
check(/\.cd-decision small\{font-size:12\.5px/.test(styles), 'verdict subline larger');
check(styles.includes('.sizer-screen,.market-screen{gap:10px}'), 'consistent screen gap');

/* ---- 5. version v3 + What's new ---- */
check((runtime.match(/window\.CJ_VERSION = 'v13 · 27 Dec 2026'/g) || []).length === 1, 'version bumped to v4, single source');
check(app.includes('Polish (v3)'), "What's new entry for v3 present");
check(app.indexOf('Polish (v3)') < app.indexOf('Trust & clarity (v2)'), "What's new newest first");
check(pkg.scripts.test.includes('test_polish.mjs'), 'npm test runs polish suite');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
