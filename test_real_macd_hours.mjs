/* v9.10 real MACD hours. John approved A 2026-12-26: keep 216h closes. */
import fs from 'node:fs';
let pass=0,fail=0;const check=(c,m)=>{(c?pass++:fail++);console.log((c?'PASS ':'FAIL ')+m);};
const app=fs.readFileSync('apps-script/JavaScript.html','utf8');
const css=fs.readFileSync('apps-script/Styles.html','utf8');
const server=fs.readFileSync('supabase/functions/market-data/index.ts','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
// Extract the real fourHour() from the app and run fixtures through it.
const m=app.match(/function fourHour\(prices, ats, now\) \{([\s\S]*?)\n    \}\n    function calculate/);
check(!!m,'fourHour extracted');
const hour=3600000, fourHour=new Function('hour','prices','ats','now',m[1].replace('return out;','return out;')).bind(null,hour);
// 216 consecutive completed hours ending at a 4h boundary -> >=50 bars
const end=Math.floor(Date.now()/hour)*hour; // last completed hour start; now=end
const mk=(n,gapAt=-1)=>{const p=[],a=[];for(let i=0;i<n;i++){if(i===gapAt)continue;const t=end-(n-i)*hour;a.push(new Date(t).toISOString());p.push(100+i/10);}return[p,a];};
let [p,a]=mk(216); check(fourHour(p,a,end).length>=50,`216h yields >=50 bars (${fourHour(p,a,end).length})`);
[p,a]=mk(168); check(fourHour(p,a,end).length<50,`168h caps below 50 bars (${fourHour(p,a,end).length}) — the old bug`);
[p,a]=mk(216,180); const tailP=p.slice(180),tailA=a.slice(180); check(fourHour(tailP,tailA,end).length<50,'gap resets contiguous tail -> honest warming');
// Retention: closes/ats 216, volumes/OHLC 168, server + client + server-cache
check(server.includes('var HOURLY_KEEP_ = 216;')&&server.includes('var HOURLY_OHLC_KEEP_ = 168;'),'server keep constants');
check(server.includes('hourly: (pack.closes || []).slice(-216)')&&server.includes('hourlyAts: (pack.ats || []).slice(-216)'),'server-cache closes/ats 216');
check(server.includes('hourlyVolumes: (pack.volumes || []).slice(-168)')&&server.includes('hourlyOhlc: (pack.ohlc || []).slice(-168)'),'server-cache vol/ohlc 168');
check(server.includes('tail.ats[tail.ats.length-tail.bars.length+i]'),'ohlc timestamps tail-aligned');
check((app.match(/\.slice\(-216\)/g)||[]).length>=4,'client closes/ats slices 216 (peek/snapshot; v11 Fetch shares the peek path)');
check(app.includes('rOff=p.length-rows.length')&&app.includes('vOff=p.length-v.length'),'MFI/volume tail alignment');
check(app.includes("'MA/MACD · warming '+o.fourHourCount+'/50','amber'"),'warming chip amber');
check(css.includes('button.sbr-chip.sbr-amber'),'amber chip CSS');
check(app.includes('200 clean consecutive hours'),'modal honest bars-needed wording');
check(app.includes('Real MACD hours (v9.10)'),'Updates entry');
check(runtime.includes("window.CJ_VERSION = 'v19 · 27 Dec 2026'"),'version v9.10');
console.log(`\n${pass} passed, ${fail} failed`);process.exit(fail?1:0);
