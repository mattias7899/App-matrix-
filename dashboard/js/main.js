/* HQ dashboard: opstarten. Zijbalk, views aanmaken, router, opslag en live bronnen. */
(() => {
'use strict';
const HQ = window.HQ;
const {esc} = HQ.u;

/* Bij "Volgt je toestel" blijft het thema dat de omgeving (bv. claude.ai) op <html> zet onaangeroerd. */
let themeByMe = null, themeBefore = null;
function applyTheme() {
  const t = (HQ.S.settings && HQ.S.settings.theme) || 'auto', root = document.documentElement;
  if (t === 'light' || t === 'dark') {
    if (themeByMe === null) themeBefore = root.getAttribute('data-theme');
    root.dataset.theme = t;
    themeByMe = t;
  } else if (themeByMe !== null) {
    if (themeBefore) root.dataset.theme = themeBefore; else delete root.dataset.theme;
    themeByMe = null;
  }
}

/* zijbalk */
function buildNav() {
  const nav = document.getElementById('nav');
  nav.innerHTML = HQ.TABS.map(t => `${t.sep ? '<div class="sep" role="presentation"></div>' : ''}<a href="#${t.id}" data-id="${t.id}" data-tab="${t.id}"><span class="tabmark" aria-hidden="true"></span>${esc(t.label)}<span class="cnt hide"></span></a>`).join('');
}
let navT = 0;
HQ.renderNav = function () {
  cancelAnimationFrame(navT);
  navT = requestAnimationFrame(() => {
    const counts = HQ.navCounts ? HQ.navCounts() : {};
    document.querySelectorAll('#nav a').forEach(a => {
      const c = a.querySelector('.cnt');
      const n = counts[a.dataset.id] || 0;
      c.textContent = n ? String(n) : '';
      c.classList.toggle('hide', !n);
      c.title = n ? (a.dataset.id === 'speelkot' ? `${n} te versturen` : `${n} te laat of vandaag`) : '';
    });
    renderFoot();
  });
};
function renderFoot() {
  const f = document.getElementById('side-foot');
  if (!f) return;
  const s = HQ.sync;
  let st = 'ok', txt = 'Bewaard in deze browser';
  if (s.mode === 'claude') {
    txt = {ok: 'Bewaard bij Claude', laden: 'Gegevens laden…', traag: 'Claude-opslag traag', opslaan: 'Bewaren…', fout: 'Bewaren mislukt'}[s.state] || 'Bewaard bij Claude';
    st = s.state === 'fout' ? 'err' : (s.state === 'traag' ? 'warn' : 'ok');
  }
  const L = HQ.live || {};
  const live = ['shop', 'taken', 'cal'].filter(k => L[k] && L[k].st !== 'off');
  const bad = live.filter(k => L[k].st === 'fout');
  f.innerHTML = `<span class="st ${st}" title="${esc(s.msg || '')}"><i></i>${esc(txt)}</span>${live.length ? `<span class="st ${bad.length ? 'warn' : ''}"><i></i>${bad.length ? `${bad.length} koppeling(en) met een probleem` : 'Live koppelingen actief'}</span>` : ''}`;
}
function renderDate() {
  const d = document.getElementById('brand-date');
  if (d) d.textContent = new Date().toLocaleDateString('nl-BE', {weekday: 'short', day: 'numeric', month: 'short'});
}

function boot() {
  HQ.loadLocal();
  applyTheme();
  buildNav();
  renderDate();
  const main = document.getElementById('main');
  const bootEl = document.getElementById('boot');
  if (bootEl) bootEl.remove();
  for (const t of HQ.TABS) {
    const v = HQ.views[t.id];
    if (!v) continue;
    const el = document.createElement('section');
    el.className = 'view';
    el.id = 'v-' + t.id;
    el.dataset.tab = t.id;
    el.setAttribute('aria-label', t.label);
    main.appendChild(el);
    v.el = el;
  }
  HQ.routeFromHash();
  window.addEventListener('hashchange', HQ.routeFromHash);
  HQ.renderNav();
  HQ.on('sync', renderFoot);
  HQ.on('change', ({doc}) => { if (doc === 'settings') applyTheme(); });
  HQ.initRemote();
  HQ.ai.init();
  HQ.liveInit();
  HQ.on('ai', () => { for (const v of Object.values(HQ.views)) v.dirty = true; });
  let day = HQ.u.today();
  setInterval(() => {
    if (HQ.u.today() !== day) {
      day = HQ.u.today();
      renderDate();
      for (const v of Object.values(HQ.views)) v.dirty = true;
      HQ.renderView(HQ.current);
      HQ.renderNav();
    }
  }, 60e3);
  window.addEventListener('pagehide', () => HQ.flushAll());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') HQ.flushAll(); });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
})();
