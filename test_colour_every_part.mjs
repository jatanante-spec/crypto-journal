/* v9.9 colour every part. John approved A 2026-12-26. */
import fs from 'node:fs';
let pass=0,fail=0;const check=(c,m)=>{(c?pass++:fail++);console.log((c?'PASS ':'FAIL ')+m);};
const app=fs.readFileSync('apps-script/JavaScript.html','utf8');
const css=fs.readFileSync('apps-script/Styles.html','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
const pkg=JSON.parse(fs.readFileSync('package.json','utf8'));
// RSI tone fixtures: 43 soft-green, 50 soft-red, 28 strong green, 72 strong red
const m=app.match(/function rsiTone\(v\)\{return ([^}]+)\}/);
check(!!m,'rsiTone exists');
const rsiTone=new Function('v','return '+m[1]);
check(rsiTone(43)==='soft-green','RSI 43 soft-green');
check(rsiTone(50)==='soft-red','RSI 50 soft-red');
check(rsiTone(28)==='green','RSI 28 strong green');
check(rsiTone(72)==='red','RSI 72 strong red');
check(app.includes("part('RSI '+num(o.rsi,0),rsiTone(o.rsi))"),'RSI chip part coloured');
// BTC MA up MACD down, NEAR opposite: per-part classes
check(app.includes("part('MA'+(o.ma.above?'↑':'↓'),o.ma.above?'green':'red')"),'MA part own colour (BTC green / NEAR red)');
check(app.includes("part('MACD'+(o.ma.bullish?'↗':'↘'),o.ma.bullish?'green':'red')"),'MACD part own colour (BTC red / NEAR green)');
check(!app.includes("o.ma.above&&o.ma.bullish?'green'"),'old both-agree muted rule gone');
check(app.includes("part('MA '+o.alignment.up,o.alignment.up>0?'green':'red')"),'daily fraction up part coloured');
check(app.includes("o.alignment.up<o.alignment.available?'red':'green'"),'daily fraction remainder coloured');
check(app.includes('soft green below 50, soft red at or above 50'),'RSI modal wording matches');
check(app.includes('Each part is coloured on its own'),'MACD modal wording matches');
check(css.includes('.sbr-soft-green-text')&&css.includes('.sbr-soft-red-text'),'soft tint CSS');
check(css.includes('button.sbr-chip{font-weight:650'),'bolder chips');
check(css.includes('sbr-chip.sbr-green{background:rgba(61,220,151,.10)'),'tinted chip bg');
check(app.includes('Colour every part (v9.9)'),'Updates entry');
check(runtime.includes("window.CJ_VERSION = 'v9.11 · 26 Dec 2026'"),'version v9.9');
check(pkg.scripts.test.includes('test_colour_every_part.mjs'),'suite wired');
console.log(`\n${pass} passed, ${fail} failed`);process.exit(fail?1:0);
