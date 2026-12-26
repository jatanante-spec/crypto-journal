/* CLEAN-BUILD-1 (v8.3) tests. Offline only. */
import fs from 'node:fs';
let pass=0,fail=0;const check=(c,m)=>{(c?pass++:fail++);console.log((c?'PASS ':'FAIL ')+m);};
const app=fs.readFileSync('apps-script/JavaScript.html','utf8');
const styles=fs.readFileSync('apps-script/Styles.html','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
const build=fs.readFileSync('build_frontend.mjs','utf8');
for (const [name,src] of [['JavaScript.html',app],['Styles.html',styles]]) {
  check(!src.includes('/cdn-cgi/challenge-platform/'),name+' has no copied challenge-platform script');
  check(!src.includes('__CF$cv$params'),name+' has no copied browser-check parameters');
}
check(build.includes("'/cdn-cgi/challenge-platform/'")&&build.includes("'__CF$cv$params'"),'build guard names both copied artefacts');
check(build.includes('Copied browser-check artefact remains in the static output'),'build fails if a copied artefact returns');
check(runtime.includes("window.CJ_VERSION = 'v9.11 · 26 Dec 2026'"),'version v8.3');
check(app.includes('Clean build (v8.3)')&&app.indexOf('Clean build (v8.3)')<app.indexOf('Visible refresh (v8.2)'),"What's new v8.3 newest");
/* v8.6.1: CSS appended after </style> leaked as visible text. */
check(styles.trimStart().startsWith('<style>'),'Styles.html starts with <style>');
check(styles.trimEnd().endsWith('</style>'),'Styles.html ends with </style> (nothing after it)');
check((styles.match(/<style[\s>]/g)||[]).length===1&&(styles.match(/<\/style>/g)||[]).length===1,'Styles.html is one intact style element');
check(styles.indexOf('COIN-PROGRESS-4')<styles.lastIndexOf('</style>'),'COIN-PROGRESS-4 CSS is inside the style element');
check(!styles.includes('COIN-PROGRESS-3')&&!styles.includes('scout-refreshing-section'),'v8.6 section CSS removed, not leaked');
check(build.includes('single intact <style> element'),'build guard refuses leaked CSS');
check(app.includes('Updating coin at the top (v8.8)')&&app.indexOf('Updating coin at the top (v8.8)')<app.indexOf('Progress inside the coin (v8.7)'),"What's new v8.8 newest");
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
