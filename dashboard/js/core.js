/* HQ dashboard: kern. Helpers, opslag (deze browser of je Claude-opslag), router en events. */
(() => {
'use strict';
const HQ = window.HQ = window.HQ || {};
HQ.IN_CLAUDE = !!(window.claude && typeof window.claude.use === 'function');

/* ---------- helpers ---------- */
const ESC = {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);
const uid = (p = '') => p + Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 7);
const clone = o => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const parseD = s => {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s));
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
};
const addDays = (s, n) => { const d = parseD(s) || new Date(); d.setDate(d.getDate() + n); return ymd(d); };
const diffDays = (a, b) => { const x = parseD(a), y = parseD(b); return x && y ? Math.round((y - x) / 864e5) : null; };
const fmtD = (s, o = {day: 'numeric', month: 'short'}) => { const d = parseD(s); return d ? d.toLocaleDateString('nl-BE', o) : ''; };
const fmtDay = s => fmtD(s, {weekday: 'short', day: 'numeric', month: 'short'});
const fmtLong = s => fmtD(s, {weekday: 'long', day: 'numeric', month: 'long'});
const monthKey = s => String(s || today()).slice(0, 7);
const fmtMonth = (k, o = {month: 'long', year: 'numeric'}) => new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, 1).toLocaleDateString('nl-BE', o);
const addMonths = (k, n) => { const d = new Date(+k.slice(0, 4), +k.slice(5, 7) - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const NF2 = new Intl.NumberFormat('nl-BE', {style: 'currency', currency: 'EUR'});
const NF0 = new Intl.NumberFormat('nl-BE', {style: 'currency', currency: 'EUR', maximumFractionDigits: 0, minimumFractionDigits: 0});
const eur = (n, dec = 2) => (dec === 0 ? NF0 : NF2).format(+n || 0);
const num = (n, d = 0) => new Intl.NumberFormat('nl-BE', {maximumFractionDigits: d}).format(+n || 0);
const toNum = v => {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  let s = String(v ?? '').replace(/[€\s]/g, '');
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = parseFloat(s);
  return isFinite(n) ? n : 0;
};
const sum = (arr, f = x => x) => arr.reduce((a, x) => a + (+f(x) || 0), 0);
const debounce = (fn, ms = 300) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const safeUrl = u => (/^https:\/\//i.test(String(u || '').trim()) ? String(u).trim() : '');
const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
HQ.u = {esc, uid, clone, pad, ymd, today, parseD, addDays, diffDays, fmtD, fmtDay, fmtLong, monthKey, fmtMonth, addMonths,
  eur, num, toNum, sum, debounce, clamp, norm, safeUrl, plural};

/* ---------- events ---------- */
const subs = {};
HQ.on = (ev, fn) => { (subs[ev] = subs[ev] || []).push(fn); };
HQ.emit = (ev, info) => (subs[ev] || []).slice().forEach(fn => { try { fn(info); } catch (e) { console.error(e); } });

/* ---------- opslag ---------- */
const DOCS = HQ.DOCS = ['settings', 'keycity', 'shop', 'crm', 'atlas', 'content', 'home'];
const LS = 'hq.v1.';
HQ.S = {};
function lsGet(k) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
function lsDel(k) { try { localStorage.removeItem(k); } catch (e) { /* geen opslag */ } }
HQ.lsGet = lsGet; HQ.lsSet = lsSet; HQ.lsDel = lsDel;

function withDefaults(doc, data) {
  const d = (HQ.DEFAULTS && HQ.DEFAULTS[doc]) || {};
  const out = Object.assign(clone(d), data || {});
  for (const k of Object.keys(d)) {
    const dv = d[k], ov = out[k];
    if (dv && typeof dv === 'object' && !Array.isArray(dv)) {
      out[k] = ov && typeof ov === 'object' && !Array.isArray(ov) ? Object.assign(clone(dv), ov) : clone(dv);
    } else if (Array.isArray(dv) && !Array.isArray(ov)) out[k] = clone(dv);
  }
  return out;
}
HQ.withDefaults = withDefaults;

/* In de Claude-versie staan je echte gegevens in de Claude-opslag: zonder lokale kopie starten we leeg
   (geen flits van verzonnen voorbeelden) en tonen we pas voorbeelden als die opslag zegt dat er niets is. */
const pristine = new Set();
HQ.loadLocal = function () {
  for (const doc of DOCS) {
    const stored = lsGet(LS + doc);
    if (!stored && HQ.IN_CLAUDE) { HQ.S[doc] = withDefaults(doc, {}); pristine.add(doc); continue; }
    HQ.S[doc] = withDefaults(doc, stored || clone((HQ.SEED || {})[doc] || {}));
  }
};

/* Claude-opslag (alleen in de Claude-versie) */
const sync = HQ.sync = {mode: 'local', state: 'ok', msg: ''};
let db = null;
const last = {}, pend = {}, wq = {}, remoteEmpty = {};
HQ.remoteEmpty = remoteEmpty;
function setSync(state, msg = '') { sync.state = state; sync.msg = msg; HQ.emit('sync'); }
function dbMsg(e) {
  const c = e && e.code;
  if (c === 'quota_exceeded') return 'De opslag bij Claude zit vol. Verwijder oude items om verder te bewaren.';
  if (c === 'invalid_argument') return 'Bewaren bij Claude werd geweigerd (geen schrijfrechten of te veel data).';
  if (c === 'resource_exhausted') return 'Even te veel opslagacties. Je wijziging wordt bij de volgende aanpassing bewaard.';
  if (c === 'revoked') return 'De toegang tot je Claude-opslag is ingetrokken. Je ziet een lokale kopie.';
  return 'Bewaren bij Claude lukt nu niet; je wijzigingen staan wel in deze browser.';
}
HQ.initRemote = async function () {
  if (!HQ.IN_CLAUDE) return;
  try { db = await window.claude.use('db'); } catch (e) { db = null; }
  if (!db) return;
  sync.mode = 'claude';
  setSync('laden');
  const seen = new Set();
  const timer = setTimeout(() => {
    if (sync.state === 'laden') setSync('traag', 'Je gegevens bij Claude zijn nog niet bereikbaar; je ziet de laatst bekende versie.');
  }, 10000);
  for (const doc of DOCS) {
    let ref;
    try { ref = db.doc('hq/' + doc); } catch (e) { console.error(e); continue; }
    ref.onSnapshot(snap => {
      if (!snap.metadata.fromCache) {
        seen.add(doc);
        if (seen.size === DOCS.length) { clearTimeout(timer); if (sync.state === 'laden' || sync.state === 'traag') setSync('ok'); }
      }
      if (!snap.exists) {
        remoteEmpty[doc] = true;
        if (!snap.metadata.fromCache && pristine.has(doc) && HQ.SEED && HQ.SEED[doc]) {
          pristine.delete(doc);
          HQ.S[doc] = withDefaults(doc, clone(HQ.SEED[doc]));
          HQ.emit('change', {doc, origin: 'remote'});
        }
        return;
      }
      pristine.delete(doc);
      remoteEmpty[doc] = false;
      if (snap.metadata.hasPendingWrites || pend[doc]) return;
      const data = snap.data();
      const json = JSON.stringify(data);
      if (json === last[doc]) return;
      last[doc] = json;
      HQ.S[doc] = withDefaults(doc, clone(data));
      lsSet(LS + doc, HQ.S[doc]);
      HQ.emit('change', {doc, origin: 'remote'});
    }, err => { clearTimeout(timer); setSync('fout', dbMsg(err)); });
  }
};
function queueRemote(doc) {
  if (!db) return;
  pend[doc] = true;
  const q = wq[doc] || (wq[doc] = {});
  clearTimeout(q.t);
  q.t = setTimeout(() => flush(doc), 650);
}
async function flush(doc) {
  const q = wq[doc];
  if (q.busy) { q.again = true; return; }
  q.busy = true;
  setSync('opslaan');
  const json = JSON.stringify(HQ.S[doc]);
  if (json.length > 245000) HQ.toast && HQ.toast('Het onderdeel "' + doc + '" wordt groot. Ruim wat oude items op.');
  try {
    await db.doc('hq/' + doc).set(JSON.parse(json));
    last[doc] = json;
    q.retry = false;
    setSync('ok');
  } catch (e) {
    if (e && e.code === 'unavailable' && !q.retry) {
      q.retry = true; q.busy = false;
      setTimeout(() => flush(doc), 1200 + Math.random() * 900);
      return;
    }
    q.retry = false;
    setSync('fout', dbMsg(e));
  }
  q.busy = false;
  if (q.again) { q.again = false; flush(doc); } else pend[doc] = false;
}
HQ.flushAll = () => DOCS.forEach(d => { if (wq[d] && wq[d].t) { clearTimeout(wq[d].t); flush(d); } });

HQ.save = function (doc, opts = {}) {
  pristine.delete(doc);
  HQ.S[doc]._updated = Date.now();
  lsSet(LS + doc, HQ.S[doc]);
  queueRemote(doc);
  HQ.emit('change', {doc, origin: 'local', quiet: !!opts.quiet});
};
HQ.mutate = function (doc, fn, opts) {
  const r = fn(HQ.S[doc]);
  HQ.save(doc, opts);
  return r;
};
HQ.replaceDoc = function (doc, data) {
  HQ.S[doc] = withDefaults(doc, clone(data));
  HQ.save(doc);
};

/* ---------- tabs en router ---------- */
HQ.TABS = [
  {id: 'overzicht', label: 'Overzicht'},
  {id: 'keycity', label: 'KeyCity'},
  {id: 'speelkot', label: "'t Speelkot"},
  {id: 'hiveflow', label: 'HiveFlow Media'},
  {id: 'atlas', label: 'Hidden Atlas'},
  {id: 'content', label: 'Content'},
  {id: 'thuis', label: 'Thuis'},
  {id: 'instellingen', label: 'Instellingen', sep: true},
];
HQ.views = {};
HQ.view = (id, def) => { HQ.views[id] = Object.assign({docs: [], live: false, dirty: true, el: null}, def); };
HQ.current = null;

function typingIn(el) {
  const a = document.activeElement;
  return !!(a && el && el.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
}
/* Tijdens slepen (kaart op een bord, pin op de kaart) wacht elke automatische hertekening tot het slepen klaar is. */
HQ.dragging = false;
HQ.dragEnd = function () {
  HQ.dragging = false;
  setTimeout(() => { const cur = HQ.views[HQ.current]; if (!HQ.dragging && cur && cur.dirty) HQ.renderView(HQ.current); }, 0);
};
HQ.renderView = function (id, force) {
  const v = HQ.views[id];
  if (!v || !v.el) return;
  if (!force && HQ.dragging) return;   /* blijft dirty; HQ.dragEnd tekent opnieuw */
  if (!force && typingIn(v.el)) {
    if (!v.waiting) {
      v.waiting = true;
      v.el.addEventListener('focusout', function later() {
        setTimeout(() => {
          if (typingIn(v.el)) return;
          v.el.removeEventListener('focusout', later);
          v.waiting = false;
          if (v.dirty && HQ.current === id) HQ.renderView(id, true);
        }, 0);
      });
    }
    return;
  }
  v.dirty = false;
  try { v.render(v.el); } catch (e) {
    console.error(e);
    v.el.innerHTML = `<div class="vb"><div class="in"><p class="err-box">Dit tabblad kon niet laden: ${esc(e.message || e)}</p></div></div>`;
  }
};
HQ.show = function (id) {
  if (!HQ.views[id]) id = 'overzicht';
  const prev = HQ.current;
  if (prev && prev !== id && HQ.views[prev] && HQ.views[prev].hidden) HQ.views[prev].hidden();
  HQ.current = id;
  for (const [vid, v] of Object.entries(HQ.views)) if (v.el) v.el.classList.toggle('on', vid === id);
  document.querySelectorAll('#nav a').forEach(a => { if (a.dataset.id === id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  const v = HQ.views[id];
  if (v.dirty) HQ.renderView(id, true);
  if (v.shown) v.shown(v.el);
  const tab = HQ.TABS.find(t => t.id === id);
  document.title = (tab && id !== 'overzicht' ? tab.label + ' · ' : '') + 'HQ Dashboard';
  if (prev !== id) window.scrollTo(0, 0);
};
HQ.go = id => { if (location.hash !== '#' + id) location.hash = id; else HQ.show(id); };
HQ.routeFromHash = () => {
  const h = (location.hash || '').replace(/^#/, '');
  HQ.show(/^[a-z0-9-]+$/.test(h) && HQ.views[h] ? h : 'overzicht');
};

function markDirty(pred) {
  for (const [id, v] of Object.entries(HQ.views)) {
    if (!pred(v)) continue;
    v.dirty = true;
  }
}
HQ.on('change', ({doc, quiet}) => {
  markDirty(v => v.docs.includes(doc) || v.docs.includes('*'));
  const cur = HQ.views[HQ.current];
  if (cur && cur.dirty && !quiet) HQ.renderView(HQ.current);
  if (cur && quiet && (cur.docs.includes(doc) || cur.docs.includes('*'))) cur.dirty = false;
  HQ.renderNav && HQ.renderNav();
});
HQ.on('live', () => {
  markDirty(v => v.live);
  const cur = HQ.views[HQ.current];
  if (cur && cur.dirty) HQ.renderView(HQ.current);
  HQ.renderNav && HQ.renderNav();
});

/* ---------- kleine bouwstenen voor tabbladen ---------- */
HQ.head = function ({title, sub = '', acts = '', kpis = [], extra = ''}) {
  const k = kpis.filter(Boolean).map(x => {
    const tagName = x.href ? 'a' : 'div';
    const href = x.href ? ` href="${esc(x.href)}"` : '';
    return `<${tagName} class="kpi"${href}><b class="${x.cls || ''}">${x.v}</b><span>${x.l}</span>${x.s ? `<small>${x.s}</small>` : ''}</${tagName}>`;
  }).join('');
  return `<header class="vh"><div class="in">
    <div class="vh-top"><div><h1>${title}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</div>${acts ? `<div class="acts">${acts}</div>` : ''}</div>
    ${extra}${k ? `<div class="kpis">${k}</div>` : ''}
  </div></header>`;
};
HQ.sampleNote = function (doc, what) {
  const d = HQ.S[doc];
  if (!d || !d._sample) return '';
  return `<div class="sample" data-sample="${esc(doc)}"><span>${esc(what || 'Dit zijn voorbeelden zodat je ziet hoe het werkt.')} Wat je zelf toevoegt of bewerkt, blijft staan als je wist.</span>
    <span class="sample-acts"><button class="btn sm" data-sample-act="keep">Behouden</button>
    <button class="btn sm" data-sample-act="clear">Voorbeelden wissen</button></span></div>`;
};
/* Voorbeelden: elk verzonnen item draagt _s. "Voorbeelden wissen" haalt alleen die weg;
   wat je zelf maakte of in een venster bewerkte, blijft staan. */
const eachItem = (d, f) => Object.keys(d).forEach(k => {
  const v = d[k];
  if (k[0] === '_' || !v || typeof v !== 'object') return;
  (Array.isArray(v) ? v : Object.values(v)).forEach(x => { if (x && typeof x === 'object' && !Array.isArray(x)) f(x); });
});
const isItemMap = v => v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).some(x => x && typeof x === 'object');
HQ.clearSamples = function (doc, opts) {
  const cur = HQ.S[doc], seed = (HQ.SEED || {})[doc] || {}, keep = (HQ.KEEP_ON_CLEAR || {})[doc] || [];
  const own = x => !(x && x._s);
  const fresh = withDefaults(doc, clone(HQ.DEFAULTS[doc] || {}));
  let n = 0;
  eachItem(cur, x => { if (x._s) n++; });
  Object.keys(cur).forEach(k => {
    const v = cur[k];
    if (k[0] === '_') return;
    if (keep.includes(k)) fresh[k] = clone(v);
    else if (Array.isArray(v)) fresh[k] = clone(v.filter(own));
    else if (isItemMap(v)) fresh[k] = clone(Object.fromEntries(Object.entries(v).filter(([, x]) => own(x))));
    else if (JSON.stringify(v) !== JSON.stringify(seed[k])) fresh[k] = clone(v);   /* zelf aangepast */
  });
  fresh._sample = false;
  HQ.S[doc] = fresh;
  HQ.save(doc, opts);
  return n;
};
HQ.keepSamples = doc => HQ.mutate(doc, d => { d._sample = false; eachItem(d, x => { delete x._s; }); });
document.addEventListener('click', e => {
  const b = e.target.closest('[data-sample-act]');
  if (!b) return;
  const doc = b.closest('[data-sample]').dataset.sample;
  if (b.dataset.sampleAct === 'keep') HQ.keepSamples(doc);
  else {
    const n = HQ.clearSamples(doc);
    HQ.toast && HQ.toast(n ? `${n} ${n === 1 ? 'voorbeeld' : 'voorbeelden'} gewist.` : 'Voorbeelden gewist.');
  }
});
})();
