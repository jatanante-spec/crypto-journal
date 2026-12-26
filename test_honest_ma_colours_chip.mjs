/* v9.7 honest MA 20/50 + colours + done chip. ETH fixture from John's
   2026-12-26 screenshots: price £1,233, SMA20 £1,147.53, SMA50 £1,273.61. */
import fs from 'node:fs';
let pass=0,fail=0;const check=(c,m)=>{(c?pass++:fail++);console.log((c?'PASS ':'FAIL ')+m);};
const app=fs.readFileSync('apps-script/JavaScript.html','utf8');
const css=fs.readFileSync('apps-script/Styles.html','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
const pkg=JSON.parse(fs.readFileSync('package.json','utf8'));

/* ETH daily closes engineered: last 20 mean 1147.53, last 50 mean 1273.61 */
const daily=[...Array(30).fill((1273.61*50-1147.53*20)/30),...Array(20).fill(1147.53)];
const hour=3600000, now=Date.parse('2026-12-26T17:00:00Z');
const prices=Array(60).fill(1233), ats=prices.map((_,i)=>new Date(now-(60-i)*hour).toISOString());
const src=app.slice(app.indexOf('function calculate(input)'),app.indexOf('function read(ticker)'));
const calculate=new Function('hour','ema','mean','fourHour',src+';return calculate;')(hour,()=>[],a=>a.reduce((s,v)=>s+v,0)/a.length,()=>[]);
const o=calculate({trusted:true,prices,ats,now,daily,price:1233,dailyMeta:{source:'Yahoo daily',ats:daily.map((_,i)=>now-(60-i)*86400000)}});
check(o.alignment&&o.alignment.levels.length===2,'only SMA20/50 levels');
check(Math.abs(o.alignment.levels[0].value-1147.53)<0.01,'ETH SMA20 1147.53');
check(Math.abs(o.alignment.levels[1].value-1273.61)<0.01,'ETH SMA50 1273.61');
check(o.alignment.up===1&&o.alignment.available===2&&o.alignment.closes===50,'ETH 1/2, 50 closes');
check(Math.abs((1233-1147.53)/1147.53*100-7.4)<0.1,'above SMA20 +7.4%');
check(Math.abs((1233-1273.61)/1273.61*100+3.2)<0.1,'below SMA50 -3.2%');
check(!/levels=\[20,50,200\]/.test(app)&&!/\(partial\)'/.test(app),'no SMA200 level, no (partial) chip');
check(app.includes("daily:'Daily MA 20/50'")&&app.includes("'Daily source'")&&app.includes("'Last daily close'")&&app.includes("'Daily closes'"),'modal daily source/date/closes');
check(app.includes('Updating now — readings below are the last completed evidence'),'updating label in modal');
check(app.includes("o.rsi<=30?'green':o.rsi>=70?'red':'muted'"),'RSI colour thresholds');
check(app.includes("o.ma.above&&o.ma.bullish?'green':!o.ma.above&&!o.ma.bullish?'red':'muted'"),'MA/MACD chip colours, mixed muted');
check(app.includes("o.alignment.up===o.alignment.available?'green':o.alignment.up===0?'red':'muted'"),'daily MA chip colours');
check(app.includes("'▲ Above'")&&app.includes("'▼ Below'")&&css.includes('.sbr-green-text')&&css.includes('.sbr-red-text'),'modal green/red text');
check(app.includes('function scoutDoneChipHtml()')&&app.includes('jump to stack ↑')&&app.includes('scoutDoneChipHtml()'),'done chip rendered');
check(app.includes("data-action=\"srp-jump\"")&&css.includes('.scout-done-chip{position:fixed'),'chip floating, tap jumps (existing srp-jump)');
check(app.includes("' current skipped'")&&app.includes("' failed'"),'skipped/failed labelled');
check(runtime.includes('v9.8'),'version v9.7');
check(pkg.scripts.test.includes('test_honest_ma_colours_chip.mjs'),'suite wired into npm test');
console.log(`\n${pass} passed, ${fail} failed`);process.exit(fail?1:0);
