/* SCOUT-ONE-LINE-1 (v7.2) tests. Offline only.
   One-line summary honesty across states + collapsed-by-default markup,
   existing controls/handlers preserved in expanded area, token colours. */
import fs from 'node:fs';
let pass=0,fail=0;const check=(c,m)=>{(c?pass++:fail++);console.log((c?'PASS ':'FAIL ')+m);};
const app=fs.readFileSync('apps-script/JavaScript.html','utf8');
const styles=fs.readFileSync('apps-script/Styles.html','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
const m=app.match(/  function scoutStatusSummary\([\s\S]*?\n  \}/);
check(!!m,'scoutStatusSummary exists');
const scoutStatusSummary=eval('('+m[0].trim()+')');
const base={running:false,total:0,settled:0,done:0,failed:0,cancelled:0,interrupted:0,paused:false,stopped:false,batchState:'',batchCount:0,bgAgeMs:null,bgAgeText:'',bgStatus:'unknown',bgCount:0,libraryCount:43,staleMs:900000};
const S=(o)=>scoutStatusSummary({...base,...o});
let r=S({bgAgeMs:180000,bgAgeText:'3m ago',bgStatus:'ready',bgCount:43});
check(r.text==='Background 3m ago · 43/43'&&r.tone==='ok'&&r.pct===100,'fresh background one line');
r=S({running:true,total:43,settled:5,done:4,failed:1,batchState:'done',batchCount:42,bgAgeMs:180000,bgAgeText:'3m ago',bgStatus:'ready',bgCount:43});
check(r.text==='Background 3m ago · 42/43'&&r.pct===12,'running with batch+fresh bg matches demo line, pct from settled');
r=S({running:true,total:43,settled:5,batchState:'done',batchCount:42,bgStatus:'unavailable'});
check(r.text==='Prices 42/43 · evidence refreshing'&&r.tone==='run','batch done without bg never claims background');
r=S({running:true,total:43,batchState:'pending'});
check(r.text==='Updating prices · 43 coins','batch pending honest');
r=S({running:true,total:43,settled:10,paused:true});
check(r.text==='Waiting for provider · 10/43'&&r.tone==='warn','provider pause shown');
r=S({running:true,total:43,settled:10,stopped:true});
check(r.text==='Stopping · 10/43','stopping shown');
r=S({bgAgeMs:3600000,bgAgeText:'1h ago',bgStatus:'ready',bgCount:43});
check(r.text==='Background stale · 1h ago'&&r.tone==='warn','stale background amber');
r=S({bgStatus:'unavailable'});
check(r.text==='Background not set up · phone queue'&&r.tone==='warn','not set up honest');
r=S({total:43,settled:43,done:40,failed:3});
check(r.text==='Refresh finished · 40/43 · 3 failed'&&r.tone==='bad','failures not hidden');
r=S({total:43,settled:10,done:10,interrupted:33});
check(r.text==='Interrupted · 10/43 · tap to resume'&&r.tone==='warn','interrupted honest');
r=S({total:43,settled:20,done:20,cancelled:23});
check(r.text==='Stopped by you · 20/43','stopped honest');
r=S({});
check(r.text==='Background checking…'&&r.tone==='muted','checking state');
r=S({total:43,settled:43,done:43});
check(r.text==='Refresh complete · 43/43'&&r.tone==='ok','complete without bg');
/* markup / behaviour wiring */
check(app.includes('var scoutStatusOpen=false;'),'collapsed by default, session-only var');
check(app.includes('data-action="srp-toggle"')&&app.includes('aria-expanded=')&&app.includes('aria-controls="srp-expanded"'),'toggle button with aria-expanded/controls');
check(app.includes("else if(a==='srp-toggle')"),'toggle handler wired');
check(app.includes('srpBtn.focus({preventScroll:true})'),'focus restored after toggle re-render');
check(app.includes('role="progressbar"')&&app.includes('srp-hair'),'hairline progressbar');
for(const a of ['triage-all','triage-force','triage-cancel','triage-priority','triage-auto-resume','triage-smart-resume','triage-retry'])
  check(app.includes('data-action="'+a+'"'),'existing control preserved: '+a);
check(app.includes('smartRefreshControlsHtml(running,c)')&&app.includes('smartRefreshControlsHtml(false,c)'),'expanded area reuses existing controls both states');
check(app.includes('Stop is never undone automatically.'),'server-cache/stop note kept in expanded');
check(!app.includes('<progress max='),'old big progress element gone');
/* CSS */
const layer=styles.slice(styles.indexOf('SCOUT-ONE-LINE-1'));
check(layer.includes('min-height:44px'),'44px targets');
check(!/#[0-9a-fA-F]{3,8}\b/.test(layer.replace(/\/\*[\s\S]*?\*\//g,'')),'no hard-coded hex in one-line layer');
for(const t of ['--green','--yellow','--red','--accent','--muted'])check(layer.includes('var('+t+')'),'token colour '+t);
check(runtime.includes("window.CJ_VERSION = 'v8.2 · 22 Dec 2026'"),'version v7.2');
check(app.includes('One-line Scout status (v7.2)'),"What's new v7.2");
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
