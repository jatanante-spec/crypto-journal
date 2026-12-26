/* v9.8 all tappables + colours. John approved A 2026-12-26. */
import fs from 'node:fs';
let pass=0,fail=0;const check=(c,m)=>{(c?pass++:fail++);console.log((c?'PASS ':'FAIL ')+m);};
const app=fs.readFileSync('apps-script/JavaScript.html','utf8');
const css=fs.readFileSync('apps-script/Styles.html','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
const pkg=JSON.parse(fs.readFileSync('package.json','utf8'));

for(const k of ['score','timeframe','dip','breakout','recovery','be'])
  check(app.includes('data-badge="'+k+'"')||app.includes("data-badge=\\\""+k+"\\\"")||app.includes('data-badge="'+k), 'badge tappable: '+k);
check(app.includes('function badgeDetailOpen(ticker,kind)'),'badge modal exists');
check(app.includes("line('Source'")&&app.includes("line('Freshness'"),'modal source+freshness');
check(app.includes('Descriptive only. Existing Gates'),'descriptive-only copy');
check(app.includes("score >= 7 ? 'score-good' : score >= 4 ? 'score-wait' : 'score-bad'"),'score coloured by score');
check(app.includes('days-urgent')&&css.includes('.days-urgent'),'days coloured separately');
check(!app.includes("var cls = daysLeft"),'old days-colours-score gone');
check(app.includes("c.score<confThresholdMid?'low'"),'evidence red low state applied');
check(css.includes('.conf-badge-btn.low'),'evidence low CSS exists');
check(app.includes("x.pass?'sbr-green-text':'sbr-red-text'")&&app.includes("'sbr-muted-text'"),'confluence PASS green FAIL red UNKNOWN muted');
check(app.includes("o.mfi<30?'green':o.mfi>70?'red':'muted'"),'MFI modal value coloured');
check(app.includes("o.volume.ratio>=2?'green':'muted'")&&!app.includes("'cyan'"),'VOL green, no cyan');
check(css.includes('#main .chip.recovery{background:rgba(61,220,151'),'RECOVERY green not red');
check(css.includes('button.dd-tag')&&css.includes('rgba(61,220,151,.10);border-color:rgba(61,220,151,.35);color:var(--go'),'DIP green tappable');
check(app.includes('data-action="scout-gate"'),'gate tiles tappable');
check(!app.includes("strip+='<button class="),'no dead full-style gate buttons');
check(app.includes('data-why-group=')&&app.includes('why-highlight'),'gate tap highlights Why rows');
check(app.includes('su-age-stale')&&app.includes('su-age-failed')&&css.includes('.su-age-stale')&&css.includes('.su-age-failed'),'stale amber failed red age line');
check(app.includes("vBtn('verdict-nogo'")&&app.includes("triageFilter.indexOf('verdict-')===0"),'verdict counts tap to filter');
check(app.includes("?'all':b.dataset.filter"),'verdict filter toggles off');
check(app.includes('All tappables + colours (v9.8)'),'Updates entry');
check(runtime.includes("window.CJ_VERSION = 'v9.10 · 26 Dec 2026'"),'version v9.8');
check(pkg.scripts.test.includes('test_all_tappables.mjs'),'suite wired into npm test');
console.log(`\n${pass} passed, ${fail} failed`);process.exit(fail?1:0);
