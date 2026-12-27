/* QUEUE-WATCHDOG-1 (v9.6) tests. Offline only.
   John's screenshot 2026-12-26: job of 29, 10 done, 0 active,
   19 queued, ATOM next — a lost drain kick nothing re-sent.
   The watchdog must rebuild a desynced queue and drain, respect
   Stop/pause/hidden/auto-resume-off, and the ETA must go quiet
   when no outcome has landed for 60s+. */
import fs from 'node:fs';
let pass=0,fail=0;const check=(c,m)=>{(c?pass++:fail++);console.log((c?'PASS ':'FAIL ')+m);};
const app=fs.readFileSync('apps-script/JavaScript.html','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
const pkg=JSON.parse(fs.readFileSync('package.json','utf8'));

function extract(name){
  const m=app.match(new RegExp('function '+name+'\\([\\s\\S]*?\\n  \\}'));
  if(!m)throw new Error('missing '+name);
  return m[0];
}

/* --- watchdog behaviour with stubbed queue state --- */
function harness(opts){
  const o=Object.assign({items:{},queue:[],stopped:false,paused:false,hidden:false,
    cloud:true,busy:false,pull:false,inflight:0,autoResume:true,owner:'k',key:'k'},opts);
  const ctx={
    triageJob:{items:o.items,stopped:o.stopped,owner:o.owner,startedAt:new Date(Date.now()-3600000).toISOString()},
    triagePaused:o.paused,scoutPeekQueue:o.queue.slice(),
    document:{hidden:o.hidden},busy:o.busy,pullInFlight:o.pull,
    state:{settings:{smartRefreshAutoResume:o.autoResume}},
    canCloud:()=>o.cloud,smartQueueKey:()=>o.key,
    scoutPeekCount:()=>o.inflight,smartQueueSave:()=>{ctx.saved=(ctx.saved||0)+1;},
    drainScoutPeekQueue:()=>{ctx.drained=(ctx.drained||0)+1;},
    triageJobCounts:()=>{const c={total:0,done:0,failed:0,cancelled:0,queued:0,active:0,retrying:0,interrupted:0};
      Object.keys(ctx.triageJob.items).forEach(t=>{c.total++;if(c[ctx.triageJob.items[t]]!=null)c[ctx.triageJob.items[t]]++;});return c;},
    smartLastDrainAt:0,smartOutcomeTimes:[],
  };
  const src=extract('smartQueueWatchdog')+'\n'+extract('smartQueueStalled');
  const fn=new Function('ctx','with(ctx){'+src+';return {watchdog:smartQueueWatchdog,stalled:smartQueueStalled};}');
  return {ctx,...fn(ctx)};
}

/* John's exact stall: queued items, empty queue array (desync) */
let h=harness({items:{QNT:'done',ATOM:'queued',ARB:'queued',BTC:'queued'},queue:[]});
check(h.watchdog()===true&&h.ctx.drained===1,'desync: queued items + empty array -> rebuilt and drained');
check(h.ctx.scoutPeekQueue.join(',')==='ATOM,ARB,BTC','rebuilt queue keeps item order, ATOM next');

/* queue array present but kick lost */
h=harness({items:{ATOM:'queued',ARB:'queued'},queue:['ATOM','ARB']});
check(h.watchdog()===true&&h.ctx.drained===1,'lost kick: array intact -> drain re-kicked');

/* active item with nothing inflight is re-queued, not stuck */
h=harness({items:{ATOM:'active',ARB:'queued'},queue:['ARB']});
h.watchdog();
check(h.ctx.triageJob.items.ATOM==='queued'&&h.ctx.scoutPeekQueue.includes('ATOM'),'orphaned active -> queued and in array');

/* duplicates / settled entries in array are cleaned, non-job peeks kept */
h=harness({items:{ATOM:'queued',QNT:'done'},queue:['QNT','ATOM','ATOM','SOL']});
h.watchdog();
check(h.ctx.scoutPeekQueue.join(',')==='ATOM,SOL','array deduped, done dropped, non-job peek kept');

/* guards: Stop / pause / hidden / inflight never overridden (v23: Market busy no longer blocks) */
for(const [name,opts] of [['stopped',{stopped:true}],['paused',{paused:true}],
  ['hidden',{hidden:true}],['inflight',{inflight:1}],
  ['no cloud',{cloud:false}],['wrong owner',{owner:'other'}]]){
  h=harness({items:{ATOM:'queued'},queue:[],...opts});
  check(h.watchdog()===false&&!h.ctx.drained,'watchdog respects '+name);
}

h=harness({items:{ATOM:'queued'},queue:[],busy:true});
check(h.watchdog()===true&&h.ctx.drained===1,'v23 watchdog drains while Market Fetch busy');

/* interrupted only rejoins with auto-resume on */
h=harness({items:{ATOM:'interrupted'},queue:[],autoResume:true});
check(h.watchdog()===true&&h.ctx.triageJob.items.ATOM==='queued','interrupted rejoins when auto-resume on');
h=harness({items:{ATOM:'interrupted'},queue:[],autoResume:false});
check(h.watchdog()===false&&h.ctx.triageJob.items.ATOM==='interrupted','interrupted left alone when auto-resume off');

/* nothing to do */
h=harness({items:{QNT:'done'},queue:[]});
check(h.watchdog()===false,'all done -> no kick');

/* stalled detection */
h=harness({items:{ATOM:'queued'},queue:['ATOM']});
check(h.stalled(Date.now())===true,'queued + no recent outcome/kick -> stalled');
h.ctx.smartOutcomeTimes=[Date.now()-10000];
check(h.stalled(Date.now())===false,'recent outcome -> not stalled');
h=harness({items:{ATOM:'queued'},queue:['ATOM'],paused:true});
check(h.stalled(Date.now())===false,'provider pause is not a stall');

/* --- ETA honesty --- */
const eta=new Function(extract('fastEtaText')+';return fastEtaText;')();
const now=Date.now();
check(eta(19,[now-300000,now-240000],now)==='','ETA suppressed after 60s without outcome (no ~1 min forever)');
check(eta(2,[now-10000,now-5000],now)==='under a minute left at current pace','fresh pace still shows ETA');

/* --- wiring in source --- */
check(app.includes('setInterval(function(){smartQueueWatchdog();},5000);'),'watchdog ticks every 5s');
check(app.includes("smartScheduleReconcile(5000);return;"),'reconcile reschedules when hidden/not ready instead of dropping');
check(app.includes("data-action=\"triage-watchdog\">Resume now</button>"),'stalled panel offers Resume now');
check(app.includes("a==='triage-watchdog'"),'Resume now handler wired');
check(app.includes("'Stalled · tap Resume now'"),'stalled title shown');
check(app.includes('var nextTicker=scoutPeekQueue.shift();')&&app.includes('try{startScoutPeek(nextTicker);}catch(e){'),
  'drain catches a start throw and keeps the chain');
check(app.includes('pair/book setup threw before inflight was'),'start setup throw recorded, queue continues');

/* version + What's new */
check(runtime.includes("window.CJ_VERSION = 'v25 · 27 Dec 2026'"),'version v9.6');
check(app.indexOf('Queue watchdog (v9.6)')>0&&
  app.indexOf('Queue watchdog (v9.6)')<app.indexOf('Bigger text, same boxes (v9.5)'),
  "What's new v9.6 newest");
check(pkg.scripts.test.includes('test_queue_watchdog.mjs'),'npm test runs watchdog suite');

console.log('\n'+pass+' passed, '+fail+' failed');
process.exit(fail?1:0);
