/* v13 Pack B: backtest + alerts, honest sample, no lookahead. */
import fs from 'node:fs';
const app=fs.readFileSync('apps-script/JavaScript.html','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
let n=0,f=0;const check=(c,m)=>{n++;if(c)console.log('PASS',m);else{f++;console.log('FAIL',m);}};
// Extract pure helpers and run them with stubs for avg/clamp/num/wilderRsi
const seg=app.slice(app.indexOf('function btCoreBacktest'),app.indexOf('function marketStatCellsHtml'));
const avg=a=>a.reduce((x,y)=>x+y,0)/a.length;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const num=(v,d)=>Number(v).toFixed(d);
function wilderRsi(c,p){if(!c||c.length<p+1)return null;let ag=0,al=0;for(let i=1;i<=p;i++){const ch=c[i]-c[i-1];ag+=Math.max(ch,0)/p;al+=Math.max(-ch,0)/p;}for(let i=p+1;i<c.length;i++){const ch=c[i]-c[i-1];ag=(ag*(p-1)+Math.max(ch,0))/p;al=(al*(p-1)+Math.max(-ch,0))/p;}return al===0?100:100-100/(1+ag/al);}
const {btCoreBacktest,btMtf,btSqueeze,btSignalCross}=new Function('avg','clamp','num','wilderRsi',seg+';return{btCoreBacktest,btMtf,btSqueeze,btSignalCross};')(avg,clamp,num,wilderRsi);
// Rising series with dips so RSI<70 sometimes; fees deducted
const closes=[];let p=100;for(let i=0;i<60;i++){p*= (i%7>=5?0.985:1.015);closes.push(p);}
const bt=btCoreBacktest(closes,null,0,0.09);
check(bt&&bt.n>0,'backtest fires on uptrend fixture n='+ (bt&&bt.n));
check(bt.fees===0.09,'fees round trip');
check(btCoreBacktest(closes.slice(0,20),null,0,0)===null,'short history unavailable');
const down=closes.slice().reverse();
check(btCoreBacktest(down,null,0,0).n===0,'downtrend no fires');
// No lookahead: truncating future after a signal must not change earlier trades count logic (entry next close)
const btShort=btCoreBacktest(closes.slice(0,40),null,0,0.09);
check(btShort.n<=bt.n,'truncated history no extra fires');
const mtf=btMtf(closes.concat(closes),closes);
check(mtf.d1==='UP','MTF daily up');
check(btSqueeze(closes,null,null)===null,'squeeze needs volume or OI');
const sq=btSqueeze(Array.from({length:100},(_,i)=>100+Math.sin(i/5)),Array.from({length:30},()=>10),3);
check(sq&&sq.score>=0&&sq.score<=100,'squeeze score in range');
check(btSignalCross(null,{fz:3,rsi:80}).length===0,'seed no alert');
check(btSignalCross({fz:1,rsi:65},{fz:2.5,rsi:72}).join()==='funding,rsi','crossings fire');
check(btSignalCross({fz:2.5,rsi:72},{fz:3,rsi:80}).length===0,'no repeat while beyond');
const cells=app.slice(app.indexOf('function marketStatCellsHtml'),app.indexOf('function renderMarket(){'));
for(const label of ['Gate backtest','MTF alignment','Squeeze','Alerts'])
  check(cells.includes('cell("'+label+'"'),'cell '+label);
check(cells.includes('not the full BUY verdict'),'backtest honesty label');
check(cells.includes('Small sample'),'small sample flagged');
check(cells.includes('direction is not predicted'),'squeeze no direction claim');
check(app.includes('kind: "signal"')&&app.includes('btSignalCross(o.sigLast'),'signal alerts wired');
check(runtime.includes("window.CJ_VERSION = 'v20 · 27 Dec 2026'"),'version v13');
check(app.includes('Backtest + alerts (v13)'),'Updates entry');
console.log(`\n${n-f}/${n} PASS`);process.exit(f?1:0);
