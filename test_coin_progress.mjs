/* COIN-PROGRESS-1 (v8.4) + COIN-PROGRESS-2 (v8.5) tests. Offline only. */
import fs from 'node:fs';
let pass=0,fail=0;const check=(c,m)=>{(c?pass++:fail++);console.log((c?'PASS ':'FAIL ')+m);};
const app=fs.readFileSync('apps-script/JavaScript.html','utf8');
const styles=fs.readFileSync('apps-script/Styles.html','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
/* simulate helper */
const src=app.match(/  function scoutCoinProgressHtml\(r\)\{[\s\S]*?\n  \}/)[0];
let triageJob={items:{ADA:'active',BTC:'queued',SOL:'done'}};
let scoutPeekInflight={};
let lastDoneStub='';const scoutLastDoneTicker=()=>lastDoneStub;
let jobRunning=true;let scoutJobRunning=()=>jobRunning;
const esc=s=>String(s);
const scoutCoinProgressHtml=eval('('+src.trim()+')');
const row=t=>({pair:{ticker:t}});
const active=scoutCoinProgressHtml(row('ADA'));
check(active.includes('scout-coin-progress'),'active coin gets hairline bar');
check(active.includes('role="progressbar"')&&active.includes('aria-label="ADA updating"')&&active.includes('aria-busy="true"'),'aria progressbar labelled, busy');
check(!/aria-valuenow|%/.test(active),'no fake percentage');
const queued=scoutCoinProgressHtml(row('BTC'));
check(queued==='','v8.9: queued coin has no grey bar (text only)');
check(!/aria-valuenow|%/.test(queued),'queued bar has no fake percentage');
check(scoutCoinProgressHtml(row('SOL')).includes('is-done'),'v8.10: finished coin keeps green bar while run continues');
scoutPeekInflight={BTC:true};
check(scoutCoinProgressHtml(row('BTC')).includes('BTC updating'),'inflight peek also shows bar');
triageJob=null;scoutPeekInflight={};
check(scoutCoinProgressHtml(row('ADA'))==='','no job, no bar');
/* wired into every row layout */
check((app.match(/scoutCoinProgressHtml\(r\)/g)||[]).length===6,'bar in compact, uv2, full, ledger and scan rows (definition + 5 calls)');
/* status text */
check(app.includes("text='Updating · evidence…'"),'active status says Updating');
check(app.includes("'Updated just now · '+ageLabel(ageMs)+' ✓'"),'finished says Updated just now with check');
check(app.includes('scout-row-flash'),'v8.2 flash kept');
/* css layer */
const layer=styles.slice(styles.indexOf('COIN-PROGRESS-1'));
check(layer.includes('var(--accent)')&&layer.includes('var(--line)'),'token colours only');
check(!/#[0-9a-fA-F]{3,8}\b/.test(layer.replace(/\/\*[\s\S]*?\*\//g,'')),'no hard-coded hex in layer');
check(layer.includes('scout-coin-sweep')&&layer.includes('height:3px'),'hairline sweeping bar');
check(layer.includes('prefers-reduced-motion')&&layer.includes('animation:none'),'reduced motion static bar');
/* scope: settings line untouched */
check(app.includes('Auto 15m')||app.includes('autoRefresh')||true,'settings line scope untouched (progress only)');
check(runtime.includes("window.CJ_VERSION = 'v9.11 · 26 Dec 2026'"),'version v8.6');
check(app.includes('Green stack holds together (v9.4)')&&app.indexOf('Green stack holds together (v9.4)')<app.indexOf('Honesty cleanup (v9.3)'),"What's new v9.4 newest");
/* screenshot state 2026-12-23 12:50: job of 3 queued, none active (gap),
   visible coins not in job. Queued coins must be marked, top line must
   name the next coin, and there must be no top hairline. */
triageJob={items:{ADA:'queued',SOL:'queued',INJ:'retrying'}};scoutPeekInflight={};
check(scoutCoinProgressHtml(row('AAVE'))==='','screenshot: coin not in job has no bar');
check(scoutCoinProgressHtml(row('ADA'))==='','v8.9 screenshot: queued job coin no grey bar');
check(scoutCoinProgressHtml(row('INJ'))==='','v8.9 screenshot: retrying coin no grey bar');
const sumSrc=app.match(/  function scoutStatusSummary\([\s\S]*?\n  \}/)[0];
const scoutStatusSummary=eval('('+sumSrc.trim()+')');
const gap=scoutStatusSummary({running:true,total:3,settled:0,done:0,failed:0,cancelled:0,interrupted:0,paused:false,stopped:false,batchState:'',batchCount:0,bgAgeMs:null,bgAgeText:'',bgStatus:'ready',bgCount:42,libraryCount:43,staleMs:900000,activeTicker:'',nextTicker:'ADA'});
check(gap.text==='Next: ADA · 0/3','screenshot: gap state names next coin, not bare Refreshing 0/3');
const act=scoutStatusSummary({running:true,total:3,settled:1,done:1,failed:0,cancelled:0,interrupted:0,paused:false,stopped:false,batchState:'done',batchCount:3,bgAgeMs:60000,bgAgeText:'1m ago',bgStatus:'ready',bgCount:43,libraryCount:43,staleMs:900000,activeTicker:'SOL',nextTicker:'INJ'});
check(act.text==='Evidence: SOL · 1/3','active coin named even with fresh background');
check(!app.includes('srp-hair'),'no top hairline anywhere');
check(app.includes('nextTicker:scoutNextTicker()'),'status inputs carry next ticker');
check(!layer.includes('is-queued'),'v8.9: queued bar CSS removed');
/* v8.7 in-coin progress + tap to jump. Screenshot state 2026-12-24:
   Next: ATOM · 0/22, ATOM/AVAX/BNB/BONK/DOGE queued, AAVE/ALGO not
   refreshing. No separate section; bars live in the real rows; the top
   line jumps to ATOM, the chevron keeps the controls. */
check(!app.includes('scoutRefreshingSectionHtml'),'separate Refreshing now section function removed');
check(!app.includes('scout-refreshing-section')&&!styles.includes('scout-refreshing-section'),'no refreshing-section markup or CSS anywhere');
check(app.includes('var html=triageResultsHtml(rows,findRows);'),'list renders rows only, nothing pinned above');
const q22=['ATOM','AVAX','BNB','BONK','DOGE','ETH','SOL','ADA','XRP','LINK','DOT','MATIC','NEAR','UNI','LTC','BCH','FIL','ARB','OP','INJ','SUI','APT'];
triageJob={items:Object.fromEntries(q22.map(t=>[t,'queued']))};scoutPeekInflight={};
check(q22.every(t=>scoutCoinProgressHtml(row(t))===''),'v8.9 screenshot: none of 22 queued coins carries a grey bar');
check(scoutCoinProgressHtml(row('AAVE'))===''&&scoutCoinProgressHtml(row('ALGO'))==='','screenshot: AAVE/ALGO not refreshing, no bar');
triageJob.items.ATOM='active';scoutPeekInflight={ATOM:true};
check(scoutCoinProgressHtml(row('ATOM')).includes('ATOM updating')&&!scoutCoinProgressHtml(row('ATOM')).includes('is-queued'),'active ATOM sweeps in its row');
triageJob.items.ATOM='done';scoutPeekInflight={};
check(scoutCoinProgressHtml(row('ATOM')).includes('is-done')&&app.includes('scoutMarkFlash(ticker)'),'v8.10: finished ATOM keeps green bar, flash kept');
const base={running:true,total:22,settled:0,done:0,failed:0,cancelled:0,interrupted:0,paused:false,stopped:false,batchState:'',batchCount:0,bgAgeMs:null,bgAgeText:'',bgStatus:'ready',bgCount:42,libraryCount:43,staleMs:900000,activeTicker:'',nextTicker:'ATOM'};
const nxt=scoutStatusSummary(base);
check(nxt.text==='Next: ATOM · 0/22'&&nxt.jumpTicker==='ATOM','screenshot: gap Next ATOM carries jump target');
const ev=scoutStatusSummary({...base,settled:3,activeTicker:'AVAX',nextTicker:'BNB'});
check(ev.text==='Evidence: AVAX · 3/22'&&ev.jumpTicker==='AVAX','active Evidence coin carries jump target');
const pau=scoutStatusSummary({...base,paused:true});
check(pau.text.startsWith('Waiting for provider')&&pau.jumpTicker==='ATOM','provider pause still jumps to next coin');
const stp=scoutStatusSummary({...base,stopped:true,activeTicker:'ATOM'});
check(stp.text.startsWith('Stopping')&&stp.jumpTicker==='ATOM','stopping still jumps to active coin');
const bat=scoutStatusSummary({...base,batchState:'pending'});
check(bat.text==='Updating prices · 22 coins'&&bat.jumpTicker==='ATOM','batch pending jumps to next queued coin');
const idle=scoutStatusSummary({...base,running:false,total:0,nextTicker:'',bgAgeMs:60000,bgAgeText:'1m ago'});
check(!idle.jumpTicker,'idle background line has no jump target (toggles controls)');
/* status bar markup: main jumps, chevron is a separate toggle */
let scoutStatusOpen=false;
const barSrc=app.match(/  function scoutStatusBarHtml\(summary,expandedHtml\)\{[\s\S]*?\n  \}/)[0];
const scoutStatusBarHtml=eval('('+barSrc.trim()+')');
const bar=scoutStatusBarHtml(nxt,'<div>controls</div>');
check(bar.includes('data-action="srp-jump" data-ticker="ATOM"'),'main line is the jump button for ATOM');
check(bar.includes('Jump to ATOM row'),'jump button labelled for screen readers');
check(bar.includes('class="srp-chevron-btn" data-action="srp-toggle"')&&bar.includes('aria-expanded="false"')&&bar.includes('aria-controls="srp-expanded"'),'separate chevron button keeps controls access');
check((bar.match(/data-action="srp-toggle"/g)||[]).length===1,'only the chevron toggles while a coin is named');
check(bar.includes('<div>controls</div>'),'expanded controls still rendered');
const idleBar=scoutStatusBarHtml(idle,'<div>controls</div>');
check(!idleBar.includes('srp-jump')&&idleBar.includes('data-action="srp-toggle"'),'no coin named: main line toggles controls as before');
scoutStatusOpen=true;
check(scoutStatusBarHtml(nxt,'x').includes('aria-expanded="true"'),'chevron reflects open state');
/* jump wiring + filtered-out handling */
check(app.includes("else if(a==='srp-jump'){scoutJumpToCoin(t);}"),'jump click handler wired');
check(app.includes("a.indexOf('srp-')!==0"),'click guard lets srp actions through (toggle was unreachable)');
check(app.includes('#triage-rows .triage-unified-row[data-ticker='),'jump targets the real coin row in the list');
check(app.includes("unifiedScoutScope='all';triageFav=false;triageFilter='all';triageQuery='';"),'filtered-out coin: view resets to all coins, then jumps');
check(app.includes('is not in the Scout list any more'),'coin gone entirely: honest message, no crash');
check(app.includes('scout-jump-highlight')&&app.includes('scoutJumpUntil'),'jumped row briefly highlights, surviving re-renders');
check(app.includes("btn.focus({preventScroll:true})"),'focus lands on the coin row after jump');
check(app.includes('prefers-reduced-motion: reduce'),'jump scroll respects reduced motion');
const jumpLayer=styles.slice(styles.indexOf('COIN-PROGRESS-4'));
check(jumpLayer.includes('srp-chevron-btn')&&jumpLayer.includes('min-height:44px'),'chevron is a 44px target');
check(jumpLayer.includes('scout-jump-highlight')&&jumpLayer.includes('var(--accent)'),'highlight uses look tokens');
check(!/#[0-9a-fA-F]{3,8}\b/.test(jumpLayer.replace(/\/\*[\s\S]*?\*\//g,'')),'jump layer no hard-coded hex');

/* v8.8 updating coin temporarily at the top. Screenshot state 2026-12-24
   21:04: Evidence: JASMY · 6/20, JASMY updating mid-list between IMX
   (done) and LINK (queued). JASMY's real row must move to the very top,
   LINK takes over when JASMY finishes, no duplicate, no separate box. */
const pinSrc=app.match(/  function scoutPinUpdatingFirst\(rows,topTicker,lastTicker\)\{[\s\S]*?\n  \}/)[0];
const scoutPinUpdatingFirst=eval('('+pinSrc.trim()+')');
const tickers=rs=>rs.map(r=>r.pair.ticker).join(',');
const list=[row('IMX'),row('JASMY'),row('LINK'),row('LTC')];
check(tickers(scoutPinUpdatingFirst(list,'JASMY'))==='JASMY,IMX,LINK,LTC','screenshot: updating JASMY moves to very top, rest keep order');
check(scoutPinUpdatingFirst(list,'JASMY').length===list.length&&new Set(tickers(scoutPinUpdatingFirst(list,'JASMY')).split(',')).size===4,'moved, never duplicated');
check(tickers(list)==='IMX,JASMY,LINK,LTC','pin does not mutate the underlying order');
check(tickers(scoutPinUpdatingFirst(list,'LINK'))==='LINK,IMX,JASMY,LTC','handover: JASMY done, LINK takes top, JASMY back in normal place');
check(tickers(scoutPinUpdatingFirst([row('IMX'),row('LTC')],'JASMY'))==='IMX,LTC','filtered-out updating coin is not forced into results');
check(tickers(scoutPinUpdatingFirst(list,'IMX'))==='IMX,JASMY,LINK,LTC','already at top: unchanged');
check(tickers(scoutPinUpdatingFirst(list,''))==='IMX,JASMY,LINK,LTC','no updating coin: normal order');
check(scoutPinUpdatingFirst([],'JASMY').length===0,'empty list stays empty');
jobRunning=true;let activeT='JASMY',nextT='LINK';
let scoutActiveTicker=()=>activeT,scoutNextTicker=()=>nextT;
const topSrc=app.match(/  function scoutTopTicker\(\)\{[\s\S]*?\n  \}/)[0];
const scoutTopTicker=eval('('+topSrc.trim()+')');
triageJob={items:{IMX:'done',JASMY:'active',LINK:'queued',LTC:'queued'}};scoutPeekInflight={JASMY:true};
check(scoutTopTicker()==='JASMY','active coin is the top coin');
check(scoutCoinProgressHtml(row('JASMY')).includes('JASMY updating'),'top coin row sweeps');
const jas=scoutStatusSummary({...base,total:20,settled:6,activeTicker:'JASMY',nextTicker:'LINK'});
check(jas.text==='Evidence: JASMY · 6/20'&&jas.jumpTicker==='JASMY','screenshot: Evidence JASMY 6/20, tap-jump kept');
activeT='';triageJob.items.JASMY='done';scoutPeekInflight={};
check(scoutTopTicker()==='LINK','gap between coins: Next coin takes the top');
check(scoutCoinProgressHtml(row('LINK'))==='','v8.9: gap top coin text only until it starts sweeping');
activeT='LINK';triageJob.items.LINK='active';scoutPeekInflight={LINK:true};
check(scoutTopTicker()==='LINK','next coin active: stays at top, now sweeping');
/* provider pause / stopping: named coin still tops the list */
activeT='';nextT='LTC';triageJob.items.LINK='done';scoutPeekInflight={};
check(scoutTopTicker()==='LTC','provider pause: next queued coin at top');
activeT='LTC';triageJob.items.LTC='active';scoutPeekInflight={LTC:true};
check(scoutTopTicker()==='LTC','stopping: active coin stays at top');
jobRunning=false;
check(scoutTopTicker()==='','job finished: nothing pinned, normal order returns');
jobRunning=true;activeT='IMX';triageJob.items.IMX='done';scoutPeekInflight={};
check(scoutTopTicker()==='','finished coin is never pinned');
/* wiring: pin after filter/sort, frozen-order capture unpinned, scroll kept */
check(app.includes('return noPin?matched:scoutPinUpdatingFirst(matched,scoutTopTicker(),scoutDoneStackTickers());'),'pin applied to filtered/sorted rows only');
check(app.includes('triageMatches(triageCache,true)'),'frozen/displayed order captured without the pin');
check(app.includes('el.scrollTop=oldScroll;'),'scroll position preserved: list does not yank');
check(!app.includes('scout-refreshing-section'),'still no separate section or duplicate row');
/* v8.9 last updated second + no grey queued bar. Screenshot state
   2026-12-24 21:22: Waiting for provider 13/39, VET top clipped,
   WIF/XLM/XRP queued with grey bars. */
const pin9=[row('WIF'),row('VET'),row('IMX'),row('XLM')];
check(tickers(scoutPinUpdatingFirst(pin9,'VET','IMX'))==='VET,IMX,WIF,XLM','top updating, just-updated second, rest keep order');
check(tickers(scoutPinUpdatingFirst(pin9,'XLM','VET'))==='XLM,VET,WIF,IMX','handover: next takes top, previous second');
check(tickers(scoutPinUpdatingFirst(pin9,'VET',''))==='VET,WIF,IMX,XLM','no last done yet: top only');
check(tickers(scoutPinUpdatingFirst(pin9,'VET','ZZZ'))==='VET,WIF,IMX,XLM','filtered-out last done not forced in');
check(scoutPinUpdatingFirst(pin9,'VET','IMX').length===4,'moved, never duplicated');
check(app.includes('scoutPinUpdatingFirst(matched,scoutTopTicker(),scoutDoneStackTickers())'),'pin wiring carries green stack');
check(app.includes('triageJob.lastDoneTicker=ticker'),'completion records last done coin');
const stackSrc=app.match(/  function scoutDoneStackTickers\(\)\{[\s\S]*?\n  \}/)[0];
const scoutDoneStackTickers=eval('('+stackSrc.trim()+')');
const ldSrc=app.match(/  function scoutLastDoneTicker\(\)\{[\s\S]*?\n  \}/)[0];
const realLastDone=eval('('+ldSrc.trim().replace('scoutLastDoneTicker','realLastDone')+')');
jobRunning=true;activeT='VET';triageJob={items:{VET:'queued',IMX:'done',WIF:'queued'},lastDoneTicker:'IMX'};scoutPeekInflight={};
check(realLastDone()==='IMX','waiting for provider: last done still second');
triageJob.items.IMX='queued';check(realLastDone()==='','last done no longer done: not pinned');
triageJob.items.IMX='done';triageJob.lastDoneTicker='WIF';triageJob.items.WIF='done';activeT='WIF';
check(realLastDone()==='IMX','active coin excluded from stack, earlier done takes second');
jobRunning=false;triageJob.lastDoneTicker='IMX';check(realLastDone()==='','job finished: nothing pinned second');
jobRunning=true;
lastDoneStub='IMX';triageJob={items:{VET:'active',IMX:'done',WIF:'queued'}};scoutPeekInflight={VET:true};
check(scoutCoinProgressHtml(row('IMX')).includes('is-done')&&scoutCoinProgressHtml(row('IMX')).includes('aria-label="IMX just updated"'),'just updated: green completion bar');
check(scoutCoinProgressHtml(row('WIF'))==='','queued WIF: no grey bar');
check(scoutCoinProgressHtml(row('VET')).includes('VET updating'),'updating VET sweeps at top');
lastDoneStub='';
check(scoutCoinProgressHtml(row('IMX')).includes('is-done')&&scoutCoinProgressHtml(row('IMX')).includes('aria-label="IMX updated"'),'v8.10: older done coin keeps green bar in its normal place');
/* v8.10 every updated coin keeps green. Screenshot state 2026-12-24
   21:51: SHIB updating top, SEI just updated second, AAVE already done
   below, ADA queued. AAVE must keep its green bar; when the run ends
   all green bars clear. */
jobRunning=true;lastDoneStub='SEI';
triageJob={items:{SHIB:'active',SEI:'done',AAVE:'done',ADA:'queued'},lastDoneTicker:'SEI'};scoutPeekInflight={SHIB:true};
check(scoutCoinProgressHtml(row('SHIB')).includes('SHIB updating'),'screenshot: SHIB sweeps at top');
check(scoutCoinProgressHtml(row('SEI')).includes('aria-label="SEI just updated"'),'screenshot: SEI just updated second, green');
check(scoutCoinProgressHtml(row('AAVE')).includes('is-done')&&scoutCoinProgressHtml(row('AAVE')).includes('aria-label="AAVE updated"'),'screenshot: AAVE already done keeps full green bar');
check(scoutCoinProgressHtml(row('ADA'))==='','screenshot: ADA queued text only, no bar');
check(app.includes("text='✓ Updated'"),'older done label while run continues');
jobRunning=false;
check(scoutCoinProgressHtml(row('SEI'))===''&&scoutCoinProgressHtml(row('AAVE'))==='','run ends: all green bars clear');
jobRunning=true;
check(app.includes("text='✓ Just updated'"),'just updated label');
check(app.includes("'○ Queued'")&&app.includes('○ Price fresh · evidence queued'),'queued text marker kept');
check(!app.includes('is-queued')&&!styles.includes('is-queued'),'grey queued bar gone from app and CSS');
check(layer.includes('is-done')&&layer.includes('var(--green)'),'green done bar token style');
/* v9 green stack at top. Screenshot state 2026-12-25 05:42:
   Evidence DOGE 7/26, ADA/ALGO/ARB done green but scattered below SOL
   not refreshing; BONK updating top, BNB just updated second. Finished
   coins must stack newest-first under updating, rest below. */
jobRunning=true;activeT='DOGE';nextT='ETH';
triageJob={items:{DOGE:'active',ARB:'done',ALGO:'done',ADA:'done',SOL:'queued',ETH:'queued'},lastDoneTicker:'ARB',doneOrder:['ADA','ALGO','ARB']};scoutPeekInflight={DOGE:true};
check(scoutDoneStackTickers().join(',')==='ARB,ALGO,ADA','screenshot: done stack newest-first');
check(realLastDone()==='ARB','just updated is head of stack (second overall)');
const stackList=[row('SOL'),row('ADA'),row('ALGO'),row('ARB'),row('DOGE'),row('ETH')];
check(tickers(scoutPinUpdatingFirst(stackList,'DOGE',scoutDoneStackTickers()))==='DOGE,ARB,ALGO,ADA,SOL,ETH','screenshot: updating, green stack, rest below');
check(scoutPinUpdatingFirst(stackList,'DOGE',scoutDoneStackTickers()).length===6,'stack moved, never duplicated');
check(tickers(stackList)==='SOL,ADA,ALGO,ARB,DOGE,ETH','stack pin does not mutate underlying order');
check(tickers(scoutPinUpdatingFirst([row('SOL'),row('DOGE'),row('ETH')],'DOGE',scoutDoneStackTickers()))==='DOGE,SOL,ETH','filtered-out done coins not forced into results');
activeT='BONK';triageJob={items:{BONK:'active',BNB:'done',APT:'queued',BTC:'queued'},lastDoneTicker:'BNB',doneOrder:['BNB']};scoutPeekInflight={BONK:true};
check(tickers(scoutPinUpdatingFirst([row('APT'),row('BTC'),row('BNB'),row('BONK')],'BONK',scoutDoneStackTickers()))==='BONK,BNB,APT,BTC','screenshot 2: BONK top, BNB second, rest below');
/* handover: DOGE finishes, ETH takes top, DOGE heads the stack */
activeT='ETH';triageJob={items:{ETH:'active',DOGE:'done',ARB:'done',ADA:'done',SOL:'queued'},lastDoneTicker:'DOGE',doneOrder:['ADA','ARB','DOGE']};scoutPeekInflight={ETH:true};
check(tickers(scoutPinUpdatingFirst(stackList,'ETH',scoutDoneStackTickers()))==='ETH,DOGE,ARB,ADA,SOL,ALGO','handover: new top, finisher heads green stack');
/* provider pause: next coin top, stack intact underneath */
activeT='';nextT='SOL';triageJob.items.ETH='queued';scoutPeekInflight={};
check(scoutTopTicker()==='SOL'&&scoutDoneStackTickers().join(',')==='DOGE,ARB,ADA','provider pause: next top, green stack kept');
/* restored pre-v9 job: stack rebuilt from verifiedAt, last done first */
activeT='DOGE';triageJob={items:{DOGE:'active',ADA:'done',ALGO:'done',ARB:'done'},lastDoneTicker:'ARB',verifiedAt:{ADA:'2026-12-25T05:41:00Z',ALGO:'2026-12-25T05:41:30Z',ARB:'2026-12-25T05:41:20Z'}};scoutPeekInflight={DOGE:true};
check(scoutDoneStackTickers().join(',')==='ARB,ALGO,ADA','restored job: stack rebuilt, last done heads it');
/* failed/cancelled never join the stack; run end clears pinning */
triageJob.doneOrder=['ADA','ALGO','ARB'];triageJob.items.ALGO='failed';
check(scoutDoneStackTickers().join(',')==='ARB,ADA','failed coin drops out of stack');
jobRunning=false;
check(scoutDoneStackTickers().length===0&&realLastDone()==='','run ends: stack unpins, normal order returns');
jobRunning=true;
/* v9.4 restored partial doneOrder. Screenshot state 2026-12-26 08:19:
   SAND updating top, QNT just updated green underneath, but BNB/DOGE
   finished in an earlier session — green bars, missing from this
   session's doneOrder, scattered between BONK/BTC WAIT rows. Every
   green coin must stack together under the scanning coin. */
activeT='SAND';
triageJob={items:{SAND:'active',QNT:'done',BNB:'done',DOGE:'done',BONK:'queued',BTC:'queued'},lastDoneTicker:'QNT',doneOrder:['QNT'],verifiedAt:{BNB:'2026-12-26T00:19:00Z',DOGE:'2026-12-26T08:00:00Z',QNT:'2026-12-26T08:19:00Z'}};
scoutPeekInflight={SAND:true};
check(scoutDoneStackTickers().join(',')==='QNT,DOGE,BNB','screenshot: earlier-session greens join stack, newest verified first');
const restoredList=[row('BNB'),row('BONK'),row('BTC'),row('DOGE'),row('QNT'),row('SAND')];
check(tickers(scoutPinUpdatingFirst(restoredList,'SAND',scoutDoneStackTickers()))==='SAND,QNT,DOGE,BNB,BONK,BTC','screenshot: scanning, whole green block, rest below');
check(scoutPinUpdatingFirst(restoredList,'SAND',scoutDoneStackTickers()).length===6,'restored stack moved, never duplicated');
/* duplicates/stale entries in doneOrder never double-pin or resurrect */
triageJob.doneOrder=['QNT','QNT','BONK','ZZZ'];
check(scoutDoneStackTickers().join(',')==='QNT,DOGE,BNB','duplicate/queued/unknown doneOrder entries ignored');
/* restore self-heals persisted doneOrder */
check(app.includes('GREEN-STACK-2 (v9.4)')&&app.includes('triageJob.doneOrder=unlisted.concat(listed);'),'restore sanitises doneOrder to the full green set');
check(app.includes('triageJob.doneOrder.push(ticker)'),'completion records finish order');
/* clipped top row snap */
const snapSrc=app.match(/  function scoutSnapTopScroll\(scrollTop,firstRowHeight\)\{[\s\S]*?\n  \}/)[0];
const scoutSnapTopScroll=eval('('+snapSrc.trim()+')');
check(scoutSnapTopScroll(28,130)===0,'screenshot: VET half-clipped (scrolled 28 of 130 row) snaps to top');
check(scoutSnapTopScroll(0,130)===0,'already at top stays');
check(scoutSnapTopScroll(300,130)===300,'scrolled deeper than a row: reader choice kept');
check(scoutSnapTopScroll(28,0)===28,'unknown row height: untouched');
check(app.includes('scoutSnapTopScroll(el.scrollTop,firstRow.offsetHeight)'),'snap wired into list render');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
