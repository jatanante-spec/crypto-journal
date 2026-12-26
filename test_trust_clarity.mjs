/* TRUST-1 regression tests. Offline only: no network, no Supabase.
   Run: node test_trust_clarity.mjs */
import fs from 'node:fs';

let pass = 0, fail = 0;
const check = (c, m) => { (c ? pass++ : fail++); console.log((c ? 'PASS ' : 'FAIL ') + m); };

const app = fs.readFileSync('apps-script/JavaScript.html', 'utf8');
const styles = fs.readFileSync('apps-script/Styles.html', 'utf8');
const index = fs.readFileSync('apps-script/Index.html', 'utf8');
const runtime = fs.readFileSync('dev/supabase_runtime.js', 'utf8');
const workflow = fs.readFileSync('.github/workflows/test.yml', 'utf8');

/* ---- 1. one stale/sample banner, repeated hints trimmed ---- */
check(/function staleBannerHtml\(\)/.test(app), 'single stale banner helper exists');
check((app.match(/trustBannersHtml\(\) \+ render/g) || []).length === 4,
  'banner rendered once on Sizer, Journal, Market and Trend (v9.3)');
check(!app.includes('Sample/stale prices — Fetch first'), 'ticket hint no longer repeats sample warning');
check(!app.includes("'Cached · fetch first'") && !app.includes("'Cached · Fetch first'"),
  'cue values no longer repeat fetch-first');
check(/go: "NO-GO"/.test(app), 'NO-GO verdict itself kept');
check(app.includes('Fetch before trusting Stop, Target or P/L'), 'banner carries the safety line');

/* ---- 2. version marker + What's new, single source ---- */
check((runtime.match(/window\.CJ_VERSION = 'v9\.10 · 26 Dec 2026'/g) || []).length === 1,
  'version constant defined once in runtime');
check(runtime.includes("window.CJ_VERSION + '</p>'"), 'version shown on sign-in card');
check(app.includes('window.CJ_VERSION'), 'app reads the same version constant');
check(app.includes('Trust & clarity (v2)'), "What's new entry present in Updates");
check(app.includes('You are on <b>'), 'Updates header shows current version');

/* ---- 3. draft restored banner with safe clear ---- */
check(app.includes('Draft restored'), 'draft restored banner copy present');
check(app.includes("data-action=\"draft-keep\"") && app.includes("data-action=\"draft-clear\""),
  'Keep and Start fresh actions present');
check(/coinHadLocal && \(ticketDiffers/.test(app), 'banner only when local draft actually restored');
const clearBlock = app.slice(app.indexOf("action==='draft-clear'"), app.indexOf("action==='plans-jump'"));
check(clearBlock.includes('sampleBook(pairByTicker'), 'clear resets ticket to sample defaults');
check(clearBlock.includes('trainingMode = false'), 'clear turns Training off');
check(clearBlock.includes('removeItem(LAST_PRIMARY_PAGE_KEY)'), 'clear forgets last tab');
check(!/state\.trades\s*=|state\.plans\s*=|deleted/.test(clearBlock),
  'clear never touches trades, plans or deletions');

/* ---- 4. set-target stays on ticket ---- */
const rrBlock = app.slice(app.indexOf('action === "use-rr"'), app.indexOf('action === "use-adapted"'));
check(rrBlock.includes('state.sizer.target = nextTarget'), 'use-rr sets target');
check(rrBlock.includes('page = keepPage'), 'use-rr pins the current page');
check(!/page\s*=\s*"(scout|sizer|journal|market)"/.test(rrBlock), 'use-rr never navigates');
check(rrBlock.includes('trustNotice = "Target set to "'), 'use-rr announces result');
check(rrBlock.includes('rrBtn.focus'), 'use-rr restores focus to the R button');
check(rrBlock.includes('window.scrollTo(0, keepScroll)'), 'use-rr preserves scroll');

/* ---- 5. tap targets ---- */
check(/\.train-mini,\.tip-btn,\.triage-whisper-c-icon/.test(styles), 'small controls grouped for tap targets');
check(/min-height:44px;min-width:44px/.test(styles), '44px minimum hit area');
check(styles.includes('.trust-banner'), 'banner styles present');

/* ---- 6. CI + lang ---- */
check(workflow.includes('pull_request:'), 'tests run on every PR');
check(workflow.includes('branches: [supabase-development]'), 'tests run on production-branch pushes');
check(workflow.includes('npm test') && !/secrets\.|deploy/i.test(workflow.replace(/no deploy[^\n]*/i, '')),
  'CI runs npm test with no secrets or deploy');
check(index.includes('<html lang="en">'), 'html lang set');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
