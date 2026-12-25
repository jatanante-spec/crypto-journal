/* MONEY-SAFETY-1 (v9.1): cap, fees in risk, Sell sign, session close date, net PF. */
import fs from 'node:fs';
let pass=0,fail=0;const check=(c,m)=>{(c?pass++:fail++);console.log((c?'PASS ':'FAIL ')+m);};
const app=fs.readFileSync('apps-script/JavaScript.html','utf8');
const grab=(name)=>app.match(new RegExp('  function '+name+'\\([\\s\\S]*?\\n  \\}'))[0];
const tradeSetupError=()=>null;
const feeLegs=eval('('+grab('feeLegs').trim()+')');
const computeSizer=eval('('+grab('computeSizer').trim()+')');
const computeTrade=eval('('+grab('computeTrade').trim()+')');
const todayISO=()=>new Date().toISOString().slice(0,10);
const gbp=n=>'£'+Number(n).toFixed(2); const pct=(n,d)=>Number(n).toFixed(d)+'%';
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
const breakEvenWinPct=()=>null;
const computeSession=eval('('+grab('computeSession').trim()+')');
const computeStats=eval('('+grab('computeStats').trim()+')');

/* fee legs */
check(JSON.stringify(feeLegs({}))==='{"buy":0,"sell":0.09}','missing legs default Revolut 0/0.09');
check(JSON.stringify(feeLegs({buyFeePct:0,sellFeePct:0}))==='{"buy":0,"sell":0}','true 0/0 allowed');
check(JSON.stringify(feeLegs({buyFeePct:-1,sellFeePct:-2}))==='{"buy":0,"sell":0}','negative fees clamp to 0');

/* cap: £1000, 1% risk, stop 0.1% away -> was £10,000, now capped £1,000 */
let out=computeSizer({capitalGbp:1000,riskPct:1,buyFeePct:0,sellFeePct:0.09},{entry:100,stop:99.9,target:101},2,0,0);
check(out.capped===true && Math.abs(out.positionGbp-1000)<0.01,'position capped at 100% capital (got '+out.positionGbp+')');
check(out.amountAtRisk<10 && out.amountAtRisk>0,'capped actual risk shown smaller (got '+out.amountAtRisk.toFixed(2)+')');
/* fees in risk: uncapped stop-out incl fees = planned £10 */
out=computeSizer({capitalGbp:1000,riskPct:1,buyFeePct:0,sellFeePct:0.09},{entry:100,stop:98,target:103},4,0,0);
check(Math.abs(out.amountAtRisk-10)<0.02,'amountAtRisk incl fees = planned risk (got '+out.amountAtRisk.toFixed(3)+')');
check(out.positionGbp<500,'position shrinks to fit fees (got '+out.positionGbp.toFixed(2)+')');
check(out.netRewardRisk!=null && out.netRewardRisk<out.rewardRisk,'net R below gross R');

/* Sell sign: sell 100 -> 97, 5 units = +£15 gross */
let c=computeTrade({side:'Sell',entry:100,stop:102,exit:97,units:5,sizeGbp:500},{buyFeePct:0,sellFeePct:0});
check(Math.abs(c.plGbp-15)<1e-9 && Math.abs(c.netPlGbp-15)<1e-9,'Sell profit positive (got '+c.plGbp+')');
check(Math.abs(c.rMultiple-1.5)<1e-9,'Sell R positive');
c=computeTrade({side:'Buy',entry:100,stop:98,exit:98,units:5,sizeGbp:500},{buyFeePct:0,sellFeePct:0.09});
check(c.rMultiple===-1 && c.netRMultiple<-1,'stop-out net R beyond -1 after fees (got '+c.netRMultiple.toFixed(3)+')');
c=computeTrade({side:'Buy',entry:100,stop:98,exit:103,units:5,sizeGbp:500},{buyFeePct:-5,sellFeePct:-5});
check(c.feeGbp===0,'negative fees never add profit');

/* session by close date: opened yesterday, closed today at loss counts today */
const today=todayISO(); const yest=new Date(Date.now()-86400000).toISOString().slice(0,10);
let sess=computeSession([{id:'a',date:yest,closedAt:new Date().toISOString(),side:'Buy',entry:100,stop:98,exit:90,units:1,sizeGbp:100}],
  {capitalGbp:1000,dailyLossCapPct:2,profitTargetPct:3,stopAfterLosses:2,buyFeePct:0,sellFeePct:0});
check(sess.closed===1 && sess.netPl===-10,'overnight close counts today (closed '+sess.closed+', net '+sess.netPl+')');
sess=computeSession([{id:'a',date:today,closedAt:new Date(Date.now()-86400000).toISOString(),side:'Buy',entry:100,stop:98,exit:90,units:1,sizeGbp:100}],
  {capitalGbp:1000,dailyLossCapPct:2,profitTargetPct:3,stopAfterLosses:2,buyFeePct:0,sellFeePct:0});
check(sess.closed===0,'closed yesterday does not count today');

/* PF net: gross win 10, gross loss -5, fees make net negative overall */
let stats=computeStats([
 {side:'Buy',entry:100,stop:98,exit:110,units:1,sizeGbp:100},
 {side:'Buy',entry:100,stop:98,exit:95,units:1,sizeGbp:100}],
 {buyFeePct:10,sellFeePct:10});
check(stats.profitFactor===0,'PF net of fees (got '+stats.profitFactor+')');

/* insights wiring */
check(app.includes('}).slice(0, 10);'),'Smart Insights newest 10');
check(app.includes('small sample, treat as noise'),'small-sample warning');
check(app.includes('capped at 100% of capital'),'capped note in ticket');
console.log(pass+' passed, '+fail+' failed');process.exit(fail?1:0);
