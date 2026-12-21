/* HARD-LOCK-1 regression tests. Offline only: no network, no Supabase.
   Run: node test_hard_lock.mjs */
import fs from 'node:fs';

let pass = 0, fail = 0;
const check = (c, m) => { (c ? pass++ : fail++); console.log((c ? 'PASS ' : 'FAIL ') + m); };

/* ---- runtime: signed-out hard lock ---- */
const runtime = fs.readFileSync('dev/supabase_runtime.js', 'utf8');
const els = {};
const handlers = {};
class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.nodeType = 1;
    this.children = [];
    this.style = {};
    this.attrs = {};
    this.disabled = false;
  }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') { this.id = v; els[v] = this; } }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  addEventListener() {}
  appendChild(c) { c.parentNode = this; this.children.push(c); if (c.id) els[c.id] = c; return c; }
  remove() {}
  contains(node) { return node === this || this.children.includes(node); }
  focus() { document.activeElement = this; }
  querySelector() { return null; }
  querySelectorAll() {
    return ['cj-sb-email', 'cj-sb-password', 'cj-sb-signin', 'cj-sb-signup']
      .map(id => els[id]).filter(Boolean);
  }
  set innerHTML(v) {
    this._h = v;
    for (const m of v.matchAll(/id="([^"]+)"/g)) {
      if (!els[m[1]]) els[m[1]] = new El(/email|password/.test(m[1]) ? 'input' : 'button');
      els[m[1]].id = m[1];
    }
  }
  get innerHTML() { return this._h; }
}
const app = new El('div'); app.id = 'app';
const document = {
  body: new El('body'), head: new El('head'), activeElement: null,
  createElement: tag => new El(tag),
  getElementById: id => els[id] || null,
  querySelector: () => null,
  addEventListener: (type, fn, capture) => { (handlers[type] ||= []).push({ fn, capture }); },
};
document.body.appendChild(app);
const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
};
const window = { location: { reload() {} }, confirm: () => true };
new Function('window', 'document', 'localStorage', 'fetch', 'Headers', 'MutationObserver', runtime)(
  window, document, localStorage, async () => { throw new Error('no network in test'); }, Headers, undefined);

const auth = els['cj-supabase-dev-auth'];
check(!!auth, 'sign-in dialog shown signed out');
check(auth && auth.getAttribute('role') === 'dialog' && auth.getAttribute('aria-modal') === 'true',
  'dialog is modal for assistive tech');
check(window.CJ_SIGNED_OUT === true, 'signed-out flag set');
check(app.inert === true && app.getAttribute('aria-hidden') === 'true',
  'app behind dialog is inert + aria-hidden');
check(document.activeElement === els['cj-sb-email'], 'focus starts on Email');

const keydown = (handlers.keydown || []).find(h => h.capture);
check(!!keydown, 'capture keydown guard registered before app loads');
function key(k, shiftKey = false) {
  const e = { key: k, shiftKey, prevented: false, stopped: false,
    preventDefault() { this.prevented = true; },
    stopImmediatePropagation() { this.stopped = true; } };
  keydown.fn(e);
  return e;
}
document.activeElement = els['cj-sb-signup'];
let e = key('Tab');
check(e.prevented && document.activeElement === els['cj-sb-email'], 'Tab wraps from last control to Email');
e = key('Tab', true);
check(e.prevented && document.activeElement === els['cj-sb-signup'], 'Shift+Tab wraps back to last control');
e = key('Escape');
check(e.prevented && e.stopped, 'Escape cannot dismiss the lock');
e = key('a');
check(e.stopped && !e.prevented, 'typing keys never reach app handlers, but still type');

/* ---- app source regressions ---- */
const appSrc = fs.readFileSync('apps-script/JavaScript.html', 'utf8');
check(appSrc.includes("closest('[role=\"button\"][tabindex]')"),
  'span role=button controls activate by keyboard (plan style, chips)');
check(appSrc.includes('must be a positive price — previous value kept'),
  'clearing/negative ticket price keeps previous value with a message');
check(appSrc.includes("inputmode=\"decimal\"") && appSrc.includes('min="0"'),
  'ticket price fields get decimal keyboard + positive floor');
check(appSrc.includes('focusBind') && appSrc.includes('uncommitted typing'),
  're-render preserves uncommitted ticket typing instead of truncating it');
check(appSrc.includes('Market unknown · not fetched') && appSrc.includes('fetched up'),
  'Scout market strength counts fetched coins only');
check(appSrc.includes('BIAS UNAVAILABLE') && !appSrc.includes('price * 1.05'),
  'weekly bias is unavailable, never invented from price ±5%');
check(!appSrc.includes('id: "example-1"'),
  'fresh journal has no example open trade reading as a real holding');
/* TRUST-1 superseded the repeated set-target hint with one stale banner. */
check(appSrc.includes('Fetch before trusting Stop, Target or P/L') &&
  !appSrc.includes('Sample/stale prices — Fetch first'),
  'single stale banner warns under sample/stale prices');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
