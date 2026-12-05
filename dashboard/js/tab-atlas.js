/* Tabblad Hidden Atlas: kaart van België met interessante plekken. Toevoegen via de kaart, manueel of met AI (ChatGPT of Claude). */
(() => {
'use strict';
const HQ = window.HQ;
const {esc, uid, today, norm, num, fmtD} = HQ.u;
HQ.calc = HQ.calc || {};
HQ.opener = HQ.opener || {};
let q = '', cats = new Set(), status = '', prov = '', sort = 'naam', selId = null, adding = false, focusSel = false, rendering = false;
const PROVS = ['West-Vlaanderen', 'Oost-Vlaanderen', 'Antwerpen', 'Limburg', 'Vlaams-Brabant', 'Brussel', 'Waals-Brabant', 'Henegouwen', 'Namen', 'Luik', 'Luxemburg'];
const cat = id => HQ.ATLAS_CATS.find(c => c.id === id) || HQ.ATLAS_CATS[0];
const stl = id => (HQ.ATLAS_STATUS.find(s => s.id === id) || HQ.ATLAS_STATUS[0]).l;
const visited = l => l.status === 'bezocht' || l.status === 'gepost';
const inBE = (lat, lng) => isFinite(lat) && isFinite(lng) && lat > 49.4 && lat < 51.6 && lng > 2.45 && lng < 6.45;

HQ.calc.atlas = function () {
  const ls = HQ.S.atlas.locations || [];
  return {total: ls.length, visited: ls.filter(visited).length, posted: ls.filter(l => l.status === 'gepost').length,
    todo: ls.filter(l => l.status === 'idee').length, planned: ls.filter(l => l.status === 'gepland').length,
    provs: new Set(ls.filter(visited).map(l => l.prov).filter(Boolean)).size};
};
HQ.calc.placeOfDay = () => HQ.hashPick((HQ.S.atlas.locations || []).filter(l => l.status === 'idee' || l.status === 'gepland'), 'atlas');

function home() { const s = HQ.S.settings; return isFinite(s.lat) && isFinite(s.lng) ? [+s.lat, +s.lng] : null; }
function filtered() {
  const nq = norm(q), h = home();
  let ls = (HQ.S.atlas.locations || []).filter(l => (!cats.size || cats.has(l.cat)) && (!status || l.status === status) && (!prov || l.prov === prov)
    && (!nq || norm([l.name, l.town, l.prov, l.desc, l.tip, (l.tags || []).join(' ')].join(' ')).includes(nq)));
  if (sort === 'dichtbij' && h) ls = ls.map(l => Object.assign({}, l, {_d: HQ.distKm(h, [l.lat, l.lng])})).sort((a, b) => a._d - b._d);
  else if (sort === 'nieuw') ls = ls.slice().sort((a, b) => ((b.added || '') > (a.added || '') ? 1 : -1));
  else ls = ls.slice().sort((a, b) => a.name.localeCompare(b.name, 'nl'));
  return ls;
}

function locDialog(l, latlng) {
  const isNew = !l;
  const v0 = l || {status: 'idee', cat: 'natuur', lat: latlng ? +latlng.lat.toFixed(5) : '', lng: latlng ? +latlng.lng.toFixed(5) : ''};
  const fields = [
    {name: 'name', label: 'Naam van de plek', req: true, full: true},
    {name: 'cat', label: 'Soort', type: 'select', options: HQ.ATLAS_CATS.map(c => ({v: c.id, l: c.l}))},
    {name: 'status', label: 'Status', type: 'select', options: HQ.ATLAS_STATUS.map(s => ({v: s.id, l: s.l}))},
    {name: 'town', label: 'Gemeente'}, {name: 'date', label: 'Gepland op', type: 'date'},
    {name: 'lat', label: 'Breedtegraad', type: 'number', step: 'any', req: true}, {name: 'lng', label: 'Lengtegraad', type: 'number', step: 'any', req: true},
    {name: 'desc', label: 'Waarom is het bijzonder?', type: 'textarea', rows: 3}, {name: 'tip', label: 'Tip', full: true},
    {name: 'link', label: 'Link (https)', type: 'url'}, {name: 'rating', label: 'Jouw score', type: 'select', options: [{v: 0, l: 'Nog niet beoordeeld'}, 1, 2, 3, 4, 5].map(x => typeof x === 'object' ? x : {v: x, l: '★'.repeat(x)})},
    {name: 'tags', label: 'Tags (komma ertussen)', full: true}
  ];
  HQ.editDialog({
    title: isNew ? 'Nieuwe plek' : l.name, wide: true, fields,
    values: Object.assign({}, v0, {tags: (v0.tags || []).join(', ')}),
    extra: '<p class="note" style="margin-top:10px">Tip: zoek de plek op in Google Maps, klik rechts op de plek en kopieer de coördinaten. Plak ze in Breedtegraad en Lengtegraad.</p>',
    after: m => {
      const lat = m.$('[name=lat]');
      lat.addEventListener('paste', e => {
        const t = (e.clipboardData || window.clipboardData).getData('text');
        const mm = /(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/.exec(t || '');
        if (mm) { e.preventDefault(); lat.value = mm[1]; m.$('[name=lng]').value = mm[2]; }
      });
    },
    onSave: v => {
      v.lat = +v.lat; v.lng = +v.lng;
      if (!inBE(v.lat, v.lng)) { HQ.toast('Die coördinaten liggen niet in België. Controleer ze nog eens.'); return false; }
      v.tags = String(v.tags || '').split(',').map(s => s.trim()).filter(Boolean);
      v.rating = +v.rating || 0;
      v.link = HQ.u.safeUrl(v.link);
      v.prov = HQ.provinceOf(v.lat, v.lng, 6) || (l && l.prov) || '';
      HQ.mutate('atlas', d => {
        if (isNew) { const n = Object.assign({id: uid('l'), added: today(), source: latlng ? 'kaart' : 'manueel'}, v); d.locations.push(n); selId = n.id; }
        else Object.assign(d.locations.find(x => x.id === l.id), v);
      });
    },
    onDelete: isNew ? null : () => { selId = null; HQ.removeWithUndo('atlas', d => d.locations, l.id, 'Plek'); }
  });
}

function aiDialog() {
  const names = (HQ.S.atlas.locations || []).map(l => l.name);
  HQ.aiDialog({
    title: 'Plekken zoeken met AI',
    intro: 'Beschrijf wat je zoekt. Je krijgt voorstellen met coördinaten; vink aan wat op de kaart mag. Controleer de ligging altijd even.',
    ph: 'Bijvoorbeeld: verlaten industriële plekken in Henegouwen',
    examples: ['Verlaten plekken in Wallonië', 'Weinig bekende kastelen in Vlaanderen', 'Mooie uitzichtpunten in de Ardennen', 'Verborgen parels rond Gent', 'Plekken voor een regenachtige dag'],
    addLabel: 'Op de kaart zetten',
    build: text => `Je helpt de maker van Hidden Atlas, een account over interessante en minder bekende plekken in België.
Vraag: ${text}
Geef 8 echte, bestaande plekken in België die hierbij passen. Vermijd deze plekken die al op de kaart staan: ${names.slice(0, 160).join('; ')}.
Antwoord uitsluitend met JSON in deze vorm:
{"items":[{"name":"naam","town":"gemeente","lat":50.12345,"lng":4.12345,"cat":"een van: ${HQ.ATLAS_CATS.map(c => c.id).join(', ')}","desc":"1 of 2 feitelijke zinnen in het Nederlands","tip":"korte praktische tip"}]}
Gebruik zo nauwkeurig mogelijke coördinaten in decimale graden. Verzin geen plekken; laat een plek weg als je twijfelt.`,
    toItems: json => {
      const arr = Array.isArray(json) ? json : (json.items || json.locations || json.plekken || json.places || []);
      const have = HQ.S.atlas.locations || [];
      return arr.filter(x => x && x.name).map(x => {
        const lat = HQ.u.toNum(x.lat ?? x.latitude), lng = HQ.u.toNum(x.lng ?? x.lon ?? x.longitude);
        const data = {name: String(x.name).slice(0, 120), town: String(x.town || x.gemeente || '').slice(0, 80), lat, lng,
          cat: HQ.ATLAS_CATS.some(c => c.id === x.cat) ? x.cat : 'kunst', desc: String(x.desc || x.description || '').slice(0, 500), tip: String(x.tip || '').slice(0, 200)};
        let flag = '';
        if (!lat || !lng) flag = 'Geen geldige coördinaten.';
        else if (!HQ.provinceOf(lat, lng, 4)) flag = 'Ligt volgens de kaart niet in België.';
        else if (have.some(h => norm(h.name) === norm(data.name) || HQ.distKm([h.lat, h.lng], [lat, lng]) < 0.25)) flag = 'Staat al op je kaart.';
        return {data, flag};
      });
    },
    row: d => `<b>${esc(d.name)}</b> <span class="tag"><i class="dot" style="color:${cat(d.cat).c}"></i>${esc(cat(d.cat).l)}</span><br><span class="note">${esc(d.town)}${d.desc ? ' · ' + esc(d.desc) : ''}</span>`,
    onAdd: sel => {
      const good = sel.filter(d => d.lat && d.lng);
      let first = null;
      HQ.mutate('atlas', st => {
        good.forEach(d => {
          const n = Object.assign({id: uid('l'), status: 'idee', rating: 0, link: '', tags: [], added: today(), source: 'ai', prov: HQ.provinceOf(d.lat, d.lng, 6)}, d);
          st.locations.push(n);
          first = first || n;
        });
      });
      if (first) { selId = first.id; HQ.renderView('atlas', true); }
      HQ.toast(`${good.length} plek(ken) op de kaart gezet.`);
    }
  });
}

function exportGeo() {
  const fc = {type: 'FeatureCollection', features: (HQ.S.atlas.locations || []).map(l => ({type: 'Feature', geometry: {type: 'Point', coordinates: [l.lng, l.lat]},
    properties: {name: l.name, cat: l.cat, status: l.status, town: l.town, prov: l.prov, desc: l.desc, tip: l.tip, link: l.link, rating: l.rating, tags: l.tags, date: l.date || ''}}))};
  HQ.download('hidden-atlas.geojson', JSON.stringify(fc, null, 1), 'application/geo+json');
}
function importGeo(text) {
  let j;
  try { j = HQ.extractJSON(text); } catch (e) { HQ.toast('Dit bestand kon ik niet lezen.'); return; }
  const raw = j.type === 'FeatureCollection' ? j.features.map(f => Object.assign({}, f.properties, {lng: f.geometry && f.geometry.coordinates[0], lat: f.geometry && f.geometry.coordinates[1]})) : (Array.isArray(j) ? j : (j.items || j.locations || []));
  let n = 0;
  HQ.mutate('atlas', d => {
    raw.forEach(x => {
      const lat = +x.lat, lng = +x.lng;
      if (!x.name || !inBE(lat, lng)) return;
      if (d.locations.some(h => norm(h.name) === norm(x.name) && HQ.distKm([h.lat, h.lng], [lat, lng]) < 0.3)) return;
      d.locations.push({id: uid('l'), name: String(x.name), lat, lng, cat: HQ.ATLAS_CATS.some(c => c.id === x.cat) ? x.cat : 'kunst',
        status: HQ.ATLAS_STATUS.some(s => s.id === x.status) ? x.status : 'idee', town: String(x.town || ''), prov: HQ.provinceOf(lat, lng, 6),
        desc: String(x.desc || ''), tip: String(x.tip || ''), link: HQ.u.safeUrl(x.link), rating: +x.rating || 0, tags: Array.isArray(x.tags) ? x.tags : [], date: x.date || '', added: today(), source: 'import'});
      n++;
    });
  });
  HQ.toast(`${n} plek(ken) geïmporteerd.`);
}

HQ.opener.atlas = id => { selId = id; cats.clear(); status = ''; prov = ''; q = ''; HQ.renderView('atlas', true); };

function popupHtml(l) {
  const c = cat(l.cat);
  return `<div class="pop"><h3>${esc(l.name)}</h3>
    <p class="note"><i class="dot" style="color:${c.c}"></i> ${esc(c.l)} · ${esc([l.town, l.prov].filter(Boolean).join(', '))}</p>
    ${l.desc ? `<p>${esc(l.desc)}</p>` : ''}${l.tip ? `<p><b>Tip:</b> ${esc(l.tip)}</p>` : ''}
    ${l.rating ? `<p aria-label="${l.rating} sterren">${'★'.repeat(l.rating)}</p>` : ''}
    <label class="fl" style="margin-top:6px">Status<select data-pst>${HQ.ATLAS_STATUS.map(s => `<option value="${s.id}"${s.id === l.status ? ' selected' : ''}>${esc(s.l)}</option>`).join('')}</select></label>
    <div class="acts"><a class="btn sm" href="${esc(HQ.groute(l.lat, l.lng))}" target="_blank" rel="noopener">${HQ.icon('route')} Route</a>
      ${HQ.u.safeUrl(l.link) ? `<a class="btn sm" href="${esc(HQ.u.safeUrl(l.link))}" target="_blank" rel="noopener">${HQ.icon('link')} Link</a>` : ''}
      <button class="btn sm" data-pedit>${HQ.icon('edit')} Bewerk</button></div>
    <p class="note" style="margin-top:6px">${l.source === 'start' ? 'Uit de startlijst, ligging bij benadering.' : l.source === 'ai' ? 'Voorgesteld door AI, controleer de ligging.' : ''}</p></div>`;
}

HQ.view('atlas', {
  docs: ['atlas', 'settings'],
  shown() { if (this.map) setTimeout(() => this.map && this.map.invalidateSize(), 0); },
  render(el) {
    const S = HQ.S.atlas, c = HQ.calc.atlas();
    const list = filtered(), h = home();
    const head = HQ.head({
      title: 'Hidden Atlas',
      sub: `${num(c.total)} plekken in België · ${num(c.visited)} bezocht · ${num(c.posted)} gepost`,
      acts: `<button class="btn" data-act="rand">${HQ.icon('dice')} Verras me</button><button class="btn" data-act="ai">${HQ.icon('spark')} Plekken met AI</button><button class="btn pri" data-act="add">${HQ.icon('pin')} ${adding ? 'Klik op de kaart…' : 'Plek toevoegen'}</button>`,
      kpis: [{v: num(c.todo), l: 'te bezoeken'}, {v: num(c.planned), l: 'gepland'}, {v: num(c.visited), l: 'bezocht'}, {v: num(c.posted), l: 'gepost'}, {v: `${c.provs}/11`, l: 'provincies bezocht'}]
    });
    el.innerHTML = head + `<div class="vb"><div class="in">${HQ.sampleNote('atlas', 'Dit is een startlijst met bekende en minder bekende plekken. De ligging is bij benadering.')}
      <div class="bar"><label class="search">${HQ.icon('search')}<input type="search" data-q value="${esc(q)}" placeholder="Zoek een plek, gemeente of tag" aria-label="Zoeken"></label>
        <select data-st aria-label="Status" style="width:auto"><option value="">Alle statussen</option>${HQ.ATLAS_STATUS.map(s => `<option value="${s.id}"${status === s.id ? ' selected' : ''}>${esc(s.l)}</option>`).join('')}</select>
        <select data-prov aria-label="Provincie" style="width:auto"><option value="">Heel België</option>${PROVS.map(p => `<option${prov === p ? ' selected' : ''}>${esc(p)}</option>`).join('')}</select>
        <select data-sort aria-label="Sorteren" style="width:auto"><option value="naam"${sort === 'naam' ? ' selected' : ''}>Op naam</option>${h ? `<option value="dichtbij"${sort === 'dichtbij' ? ' selected' : ''}>Dichtst bij ${esc(HQ.S.settings.city || 'huis')}</option>` : ''}<option value="nieuw"${sort === 'nieuw' ? ' selected' : ''}>Nieuwst</option></select>
        <span class="note">${list.length} getoond</span>
        <span style="margin-left:auto;display:flex;gap:6px"><button class="btn sm" data-act="exp">${HQ.icon('down')} Exporteren</button><button class="btn sm" data-act="imp">${HQ.icon('up')} Importeren</button></span></div>
      <div class="chips" role="group" aria-label="Soorten" style="margin-bottom:14px">${HQ.ATLAS_CATS.map(k => `<button class="chip${cats.has(k.id) ? ' on' : ''}" data-cat="${k.id}" aria-pressed="${cats.has(k.id)}"><i class="dot" style="color:${k.c}"></i>${esc(k.l)}</button>`).join('')}${cats.size ? '<button class="chip" data-cat="">Alle soorten</button>' : ''}</div>
      <div class="mapwrap"><div><div class="mapbox${adding ? ' adding' : ''}" data-map><div class="map-hint">Klik op de kaart waar de plek ligt</div></div>
        <p class="note" style="margin-top:6px">Een witte ring betekent bezocht. ${HQ.IN_CLAUDE ? 'In de Claude-versie toont de kaart grenzen en steden; open een plek voor de route in Google Maps.' : ''}</p></div>
        <div class="loclist" data-list>${list.length ? list.map(l => `<button type="button" class="loc${l.id === selId ? ' sel' : ''}" data-loc="${esc(l.id)}"><i class="dot" style="color:${cat(l.cat).c}"></i>
          <span class="t">${esc(l.name)}</span><span class="note">${visited(l) ? '✓ ' : ''}${esc(stl(l.status))}</span>
          <span class="m">${esc([l.town, l.prov].filter(Boolean).join(', '))}${l._d !== undefined ? ` · ${num(l._d, 0)} km` : ''}${l.date && l.status === 'gepland' ? ' · ' + esc(fmtD(l.date)) : ''}</span></button>`).join('') : '<p class="empty" style="padding:12px">Geen plekken voor deze filter.</p>'}</div></div>`
      + `</div></div>`;

    const $ = s => el.querySelector(s);
    const rer = () => HQ.renderView('atlas', true);
    const qi = $('[data-q]');
    qi.oninput = HQ.u.debounce(() => { q = qi.value; rer(); const n = el.querySelector('[data-q]'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250);
    $('[data-st]').onchange = e => { status = e.target.value; rer(); };
    $('[data-prov]').onchange = e => { prov = e.target.value; rer(); };
    $('[data-sort]').onchange = e => { sort = e.target.value; rer(); };
    el.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => { const k = b.dataset.cat; if (!k) cats.clear(); else if (cats.has(k)) cats.delete(k); else cats.add(k); rer(); });
    $('[data-act=ai]').onclick = aiDialog;
    $('[data-act=add]').onclick = () => { adding = !adding; if (adding) { selId = null; if (this.map) this.map.closePopup(); } rer(); };
    $('[data-act=exp]').onclick = exportGeo;
    $('[data-act=imp]').onclick = () => HQ.pickFile('.geojson,.json,application/json', importGeo);
    $('[data-act=rand]').onclick = () => {
      const pool = list.filter(l => l.status === 'idee' || l.status === 'gepland');
      if (!pool.length) { HQ.toast('Geen plekken om uit te kiezen met deze filter.'); return; }
      const p = pool[Math.floor(Math.random() * pool.length)];
      selId = p.id; focusSel = true; rer();
      HQ.toast('Wat dacht je van: ' + p.name + '?');
    };

    /* kaart: blijft bestaan tussen renders, alleen de pinnen worden vernieuwd */
    rendering = true;
    const {map, layer, fresh} = HQ.liveMap(this, $('[data-map]'));
    if (!map) { rendering = false; return; }
    if (fresh) map.on('click', e => {
      if (!adding) return;
      adding = false;
      map.getContainer().classList.remove('adding');
      locDialog(null, e.latlng);
      rer();
    });
    const markers = {};
    list.forEach(l => {
      const k = cat(l.cat);
      const mk = L.marker([l.lat, l.lng], {title: l.name, keyboard: true, riseOnHover: true,
        icon: L.divIcon({className: '', html: `<span class="pin${visited(l) ? ' vis' : ''}${l.id === selId ? ' sel' : ''}" style="--pc:${k.c}"></span>`, iconSize: [18, 18], iconAnchor: [9, 9], popupAnchor: [0, -8]})}).addTo(layer);
      const div = document.createElement('div');
      div.innerHTML = popupHtml(l);
      div.querySelector('[data-pst]').onchange = e => { selId = l.id; HQ.mutate('atlas', d => { const x = d.locations.find(y => y.id === l.id); x.status = e.target.value; delete x._s; }); };
      div.querySelector('[data-pedit]').onclick = () => { map.closePopup(); locDialog(HQ.S.atlas.locations.find(x => x.id === l.id)); };
      mk.bindPopup(div, {maxWidth: 300, autoPanPadding: [20, 20]});
      mk.on('click', () => { selId = l.id; el.querySelectorAll('.loc').forEach(x => x.classList.toggle('sel', x.dataset.loc === l.id)); const li = el.querySelector(`.loc[data-loc="${CSS.escape(l.id)}"]`); if (li) li.scrollIntoView({block: 'nearest'}); });
      /* popup zelf gesloten: selectie loslaten, anders springt hij bij elke render terug open */
      mk.on('popupclose', () => { if (rendering || selId !== l.id) return; selId = null; el.querySelectorAll('.loc.sel').forEach(x => x.classList.remove('sel')); });
      markers[l.id] = mk;
    });
    rendering = false;
    el.querySelectorAll('[data-loc]').forEach(b => b.onclick = () => {
      selId = b.dataset.loc;
      el.querySelectorAll('.loc').forEach(x => x.classList.toggle('sel', x === b));
      const mk = markers[selId];
      if (mk) { map.setView(mk.getLatLng(), Math.max(map.getZoom(), 10)); mk.openPopup(); }
      if (matchMedia('(max-width:1000px)').matches) map.getContainer().scrollIntoView({behavior: 'smooth', block: 'start'});
    });
    if (selId && markers[selId]) {
      const mk = markers[selId];
      if (focusSel || !map.getBounds().contains(mk.getLatLng())) map.setView(mk.getLatLng(), Math.max(map.getZoom(), 10));
      setTimeout(() => mk.openPopup(), 0);
    }
    focusSel = false;
  }
});
})();
