/* Tabblad Instellingen: profiel, AI, koppelingen, snelkoppelingen en je gegevens. */
(() => {
'use strict';
const HQ = window.HQ;
const {esc, uid, clone} = HQ.u;
let showKey = false;

const sheetId = v => { const m = /\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/.exec(v || ''); return m ? m[1] : (/^[a-zA-Z0-9_-]{20,}$/.test((v || '').trim()) ? v.trim() : ''); };

HQ.view('instellingen', {
  docs: ['settings'], live: true,
  render(el) {
    const s = HQ.S.settings;
    const cities = HQ.CITIES.map(c => c[0]);
    const live = s.live || {};
    const sync = HQ.sync;
    const head = HQ.head({title: 'Instellingen', sub: HQ.IN_CLAUDE ? 'Je gegevens staan in je eigen Claude-opslag; alleen jij kan ze zien.' : 'Je gegevens staan in deze browser. Maak af en toe een export.'});
    el.innerHTML = head + `<div class="vb"><div class="in"><div class="grid">
      <section class="p s6"><div class="p-h"><h2>Profiel</h2></div>
        <form data-f="profile" class="fg">
          <label>Je naam<input name="name" value="${esc(s.name)}" autocomplete="given-name"></label>
          <label>Stad voor weer en kaart<select name="city">${cities.map(c => `<option${c === s.city ? ' selected' : ''}>${esc(c)}</option>`).join('')}${cities.includes(s.city) ? '' : `<option selected>${esc(s.city)}</option>`}</select></label>
          <label>Thema<select name="theme"><option value="auto"${s.theme === 'auto' ? ' selected' : ''}>Volgt je toestel</option><option value="light"${s.theme === 'light' ? ' selected' : ''}>Licht</option><option value="dark"${s.theme === 'dark' ? ' selected' : ''}>Donker</option></select></label>
          <label>Weekfocus<input name="focus" value="${esc(s.focus)}" placeholder="Waar draait deze week om?"></label>
          <div class="full"><button class="btn pri">Bewaren</button></div></form></section>
      <section class="p s6"><div class="p-h"><h2>AI</h2></div>
        ${HQ.IN_CLAUDE ? `<p style="margin-top:0">In deze versie gebruikt het dashboard ${HQ.ai.sample && !HQ.ai.claudeOff ? '<b>Claude</b>' : 'geen ingebouwde AI'} voor plekken, ideeën en berichten. ChatGPT kan altijd via kopiëren en plakken: je krijgt de vraag, plakt ze in ChatGPT en plakt het antwoord terug.</p>`
          : `<form data-f="ai" class="fg">
            <label class="full">OpenAI API-sleutel<span style="display:flex;gap:6px"><input name="key" type="${showKey ? 'text' : 'password'}" value="${esc(HQ.ai.getKey())}" placeholder="sk-…" autocomplete="off" spellcheck="false"><button type="button" class="btn" data-act="showkey">${showKey ? 'Verberg' : 'Toon'}</button></span>
              <span class="note">Alleen bewaard in deze browser en rechtstreeks naar OpenAI gestuurd. Dezelfde sleutel als in de Eisenhower-app.</span></label>
            <label>Model<input name="model" value="${esc(s.aiModel || 'gpt-4o-mini')}" spellcheck="false"></label>
            <div class="full"><button class="btn pri">Bewaren</button></div></form>
            <p class="note" style="margin-top:10px">Zonder sleutel kan het ook: kies "ChatGPT (kopiëren en plakken)" in een AI-venster.</p>`}</section>
      <section class="p s6"><div class="p-h"><h2>Live koppelingen</h2></div>
        ${HQ.IN_CLAUDE ? `<form data-f="live" class="fg">
            <label class="full">CEO Register (link of ID van je Google Sheet)<input name="sheet" value="${esc(s.ceoSheetId)}" placeholder="https://docs.google.com/spreadsheets/d/…" spellcheck="false">
              <span class="note">Het dashboard leest de tabbladen Taken en Projecten. Wijzigen doe je in het register zelf.</span></label>
            <label class="cb"><input type="checkbox" name="shopify"${live.shopify !== false ? ' checked' : ''}> Shopify ('t Speelkot)</label>
            <label class="cb"><input type="checkbox" name="sheets"${live.sheets !== false ? ' checked' : ''}> Google Sheets (CEO Register)</label>
            <label class="cb"><input type="checkbox" name="calendar"${live.calendar !== false ? ' checked' : ''}> Google Agenda</label>
            <div class="full"><button class="btn pri">Bewaren</button></div></form>
            <div style="margin-top:10px">${HQ.liveLine('shop', 'Shopify')}${HQ.liveLine('taken', 'CEO Register')}${HQ.liveLine('cal', 'Agenda')}</div>
            ${HQ.live.mcp ? '' : '<p class="note">Koppelingen zijn niet beschikbaar in deze weergave.</p>'}`
          : `<p style="margin-top:0">Live cijfers uit Shopify, je CEO Register en je agenda werken in de Claude-versie van dit dashboard. Hier kan je bij 't Speelkot een Shopify-export importeren.</p>
            <p class="note">Het weer komt van Open-Meteo, voor de stad die je bij Profiel kiest.</p>`}</section>
      <section class="p s6"><div class="p-h"><h2>Snelkoppelingen</h2></div>
        ${(s.links || []).length ? `<ul class="rows">${s.links.map(l => `<li class="row"><span class="dot" style="color:var(--mute)"></span><span class="t">${HQ.ext(l.url, l.label)}</span><button class="btn ghost ic sm" data-dellink="${esc(l.id)}" aria-label="Verwijder ${esc(l.label)}">${HQ.icon('trash')}</button></li>`).join('')}</ul>` : '<p class="empty">Nog geen snelkoppelingen.</p>'}
        <form data-f="link" class="fg" style="margin-top:10px"><label>Naam<input name="label" placeholder="Bijvoorbeeld: Drive KeyCity"></label><label>Link (https)<input name="url" type="url" placeholder="https://…"></label><div class="full"><button class="btn">Toevoegen</button></div></form></section>
      <section class="p s12"><div class="p-h"><h2>Je gegevens</h2><span class="m">${sync.mode === 'claude' ? 'Bewaard bij Claude' : 'Bewaard in deze browser'}${sync.msg ? ' · ' + esc(sync.msg) : ''}</span></div>
        <div class="bar"><button class="btn" data-act="export">${HQ.icon('down')} Exporteer alles</button><button class="btn" data-act="import">${HQ.icon('up')} Importeer een export</button>
          <button class="btn danger" data-act="empty">Alles leegmaken</button><button class="btn" data-act="samples">Voorbeelden terugzetten</button></div>
        <p class="note">Exporteren geeft één JSON-bestand met alle tabbladen. Importeren vervangt wat er nu staat. Je OpenAI-sleutel zit nooit in een export.</p></section>
    </div></div></div>`;

    const $ = q => el.querySelector(q);
    $('[data-f=profile]').onsubmit = e => {
      e.preventDefault();
      const f = e.target, c = HQ.CITIES.find(x => x[0] === f.city.value);
      HQ.mutate('settings', d => { d.name = f.name.value.trim(); d.theme = f.theme.value; d.focus = f.focus.value.trim(); if (c) { d.city = c[0]; d.lat = c[1]; d.lng = c[2]; } });
      HQ.toast('Bewaard.');
    };
    const ai = $('[data-f=ai]');
    if (ai) {
      ai.onsubmit = e => { e.preventDefault(); HQ.ai.setKey(ai.key.value.trim()); HQ.mutate('settings', d => { d.aiModel = ai.model.value.trim() || 'gpt-4o-mini'; }); HQ.toast('Bewaard.'); };
      $('[data-act=showkey]').onclick = () => { showKey = !showKey; HQ.renderView('instellingen', true); };
    }
    const lf = $('[data-f=live]');
    if (lf) lf.onsubmit = e => {
      e.preventDefault();
      const raw = lf.sheet.value.trim(), id = sheetId(raw);
      if (raw && !id) { HQ.toast('Dat lijkt geen link naar een Google Sheet.'); return; }
      HQ.mutate('settings', d => { d.ceoSheetId = id; d.live = {shopify: lf.shopify.checked, sheets: lf.sheets.checked, calendar: lf.calendar.checked}; });
      HQ.toast('Bewaard.');
    };
    $('[data-f=link]').onsubmit = e => {
      e.preventDefault();
      const f = e.target, url = HQ.u.safeUrl(f.url.value);
      if (!url) { HQ.toast('Gebruik een link die met https:// begint.'); return; }
      HQ.mutate('settings', d => { d.links = (d.links || []).concat({id: uid('k'), label: f.label.value.trim() || url.replace(/^https:\/\//, '').slice(0, 40), url}); });
    };
    el.querySelectorAll('[data-dellink]').forEach(b => b.onclick = () => HQ.removeWithUndo('settings', d => d.links, b.dataset.dellink, 'Snelkoppeling'));
    $('[data-act=export]').onclick = () => {
      const out = {app: 'HQ Dashboard', version: 1, exported: new Date().toISOString(), docs: {}};
      HQ.DOCS.forEach(d => { out.docs[d] = HQ.S[d]; });
      HQ.download(`hq-export-${HQ.u.today()}.json`, JSON.stringify(out, null, 1));
    };
    $('[data-act=import]').onclick = () => HQ.pickFile('.json,application/json', async text => {
      let j;
      try { j = JSON.parse(text); } catch (e) { HQ.toast('Dit bestand kon ik niet lezen.'); return; }
      const docs = j && j.docs;
      if (!docs || !HQ.DOCS.some(d => docs[d])) { HQ.toast('Dit is geen export van dit dashboard.'); return; }
      if (!(await HQ.confirm('Importeren vervangt je huidige gegevens in de onderdelen die in het bestand zitten.', {ok: 'Importeren', danger: true}))) return;
      HQ.DOCS.forEach(d => { if (docs[d] && typeof docs[d] === 'object') HQ.replaceDoc(d, docs[d]); });
      HQ.toast('Geïmporteerd.');
    });
    $('[data-act=empty]').onclick = async () => {
      if (!(await HQ.confirm('Alle tabbladen worden leeggemaakt. Recepten, activiteiten en budgetcategorieën blijven. Maak eerst een export als je twijfelt.', {ok: 'Alles leegmaken', danger: true}))) return;
      HQ.DOCS.filter(d => d !== 'settings').forEach(d => { const x = clone(HQ.DEFAULTS[d]); x._sample = false; HQ.replaceDoc(d, x); });
      HQ.toast('Alles is leeg. Veel plezier met je eigen gegevens.');
    };
    $('[data-act=samples]').onclick = async () => {
      if (!(await HQ.confirm('De voorbeelden vervangen je huidige gegevens in alle tabbladen (behalve Instellingen).', {ok: 'Voorbeelden terugzetten', danger: true}))) return;
      HQ.DOCS.filter(d => d !== 'settings').forEach(d => HQ.replaceDoc(d, clone(HQ.SEED[d])));
    };
  }
});
})();
