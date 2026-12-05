/* Tabblad KeyCity: aftellen naar de lancering, mijlpalen, taken, partners en de route in de stad. */
(() => {
'use strict';
const HQ = window.HQ;
const {esc, uid, today, diffDays, fmtD, fmtLong, num, debounce} = HQ.u;
HQ.calc = HQ.calc || {};
HQ.opener = HQ.opener || {};
const KINDS = [{v: 'horeca', l: 'Horeca'}, {v: 'teambuilding', l: 'Teambuilding'}, {v: 'verkoop', l: 'Verkoop'}, {v: 'pers', l: 'Pers en toerisme'}, {v: 'overig', l: 'Overig'}];
const STOP_ST = [{v: 'idee', l: 'Idee', c: '#6c7078'}, {v: 'getest', l: 'Getest', c: '#d48d0a'}, {v: 'klaar', l: 'Klaar', c: '#0e8255'}];
let showDone = false, adding = false;

/* zonder datum = nu bezig: open mijlpalen zonder datum staan op vandaag, afgewerkte vooraan */
const sortedMs = kc => {
  const T = HQ.u.today(), k = m => m.date || (m.done ? '0000' : T);
  return (kc.milestones || []).slice().sort((a, b) => (k(a) < k(b) ? -1 : k(a) > k(b) ? 1 : 0));
};
const stopsOf = kc => (kc.stops || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
const routeKm = stops => stops.reduce((s, x, i) => (i ? s + HQ.distKm([stops[i - 1].lat, stops[i - 1].lng], [x.lat, x.lng]) : 0), 0);

HQ.calc.keycity = function () {
  const kc = HQ.S.keycity;
  const ms = sortedMs(kc);
  const launch = kc.launch && kc.launch.date;
  const ceo = HQ.ceoTasks && HQ.ceoTasks(x => x.tab === 'keycity' && x.open);
  return {
    launch, launchLabel: launch ? fmtLong(launch) : '', daysLeft: launch ? diffDays(today(), launch) : null,
    msDone: ms.filter(m => m.done).length, msTotal: ms.length, next: ms.find(m => !m.done) || null,
    openTasks: ceo ? ceo.length : (kc.tasks || []).filter(t => !t.done).length,
    partnersYes: (kc.partners || []).filter(p => p.col === 'akkoord').length
  };
};

/* logboek in een dialoog (gedeeld met HiveFlow) */
HQ.logField = function (entries) {
  return `<div class="full" style="margin-top:14px"><b style="font-size:13px;color:var(--ink2)">Logboek</b>
    <div class="bar" style="margin:6px 0 0;flex-wrap:nowrap"><input data-log-in placeholder="Wat gebeurde er? (gesprek, mail, afspraak)" aria-label="Nieuwe logregel"><button type="button" class="btn" data-log-add>Toevoegen</button></div>
    <ul class="log" data-log>${entries.map(l => `<li><time>${esc(fmtD(l.t))}</time>${esc(l.text)}</li>`).join('')}</ul></div>`;
};
HQ.wireLog = function (m, arr) {
  const inp = m.$('[data-log-in]'), list = m.$('[data-log]');
  const add = () => {
    const v = inp.value.trim();
    if (!v) return;
    arr.unshift({t: today(), text: v});
    inp.value = '';
    list.innerHTML = arr.map(l => `<li><time>${esc(fmtD(l.t))}</time>${esc(l.text)}</li>`).join('');
  };
  m.$('[data-log-add]').onclick = add;
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
};

function msDialog(m) {
  const isNew = !m;
  HQ.editDialog({
    title: isNew ? 'Nieuwe mijlpaal' : 'Mijlpaal',
    fields: [{name: 'title', label: 'Mijlpaal', req: true, full: true}, {name: 'date', label: 'Datum', type: 'date'},
      {name: 'done', label: 'Gehaald', type: 'checkbox'}, {name: 'note', label: 'Notitie', type: 'textarea', rows: 2}],
    values: m || {date: today()},
    onSave: v => HQ.mutate('keycity', d => {
      if (isNew) d.milestones.push(Object.assign({id: uid('m')}, v));
      else Object.assign(d.milestones.find(x => x.id === m.id), v);
    }),
    onDelete: isNew ? null : () => HQ.removeWithUndo('keycity', d => d.milestones, m.id, 'Mijlpaal')
  });
}
function taskDialog(t) {
  const isNew = !t;
  HQ.editDialog({
    title: isNew ? 'Nieuwe taak' : 'Taak',
    fields: [{name: 'title', label: 'Taak', req: true, full: true}, {name: 'due', label: 'Deadline', type: 'date'},
      {name: 'done', label: 'Klaar', type: 'checkbox'}, {name: 'note', label: 'Notitie', type: 'textarea', rows: 2}],
    values: t || {},
    onSave: v => HQ.mutate('keycity', d => {
      if (isNew) d.tasks.push(Object.assign({id: uid('t')}, v));
      else Object.assign(d.tasks.find(x => x.id === t.id), v);
    }),
    onDelete: isNew ? null : () => HQ.removeWithUndo('keycity', d => d.tasks, t.id, 'Taak')
  });
}
function partnerDialog(p, col) {
  const isNew = !p;
  const kc = HQ.S.keycity;
  const log = HQ.u.clone((p && p.log) || []);
  const fields = [
    {name: 'title', label: 'Naam', req: true}, {name: 'kind', label: 'Soort', type: 'select', options: KINDS},
    {name: 'contact', label: 'Contactpersoon'}, {name: 'col', label: 'Fase', type: 'select', options: kc.columns.map(c => ({v: c.id, l: c.title}))},
    {name: 'phone', label: 'Telefoon', type: 'tel'}, {name: 'email', label: 'E-mail', type: 'email'},
    {name: 'nextAction', label: 'Volgende stap'}, {name: 'nextDate', label: 'Wanneer', type: 'date'},
    {name: 'notes', label: 'Notities', type: 'textarea', rows: 3}
  ];
  const links = p ? [HQ.mailto(p.email) && `<a class="btn sm" href="${esc(HQ.mailto(p.email))}">Mail</a>`, HQ.telto(p.phone) && `<a class="btn sm" href="${esc(HQ.telto(p.phone))}">Bel</a>`].filter(Boolean).join('') : '';
  HQ.editDialog({
    title: isNew ? 'Nieuwe partner' : p.title, wide: true, fields,
    values: p || {col: col || kc.columns[0].id, kind: 'horeca'},
    extra: (links ? `<div class="bar" style="margin-top:12px">${links}</div>` : '') + HQ.logField(log),
    after: m => HQ.wireLog(m, log),
    onSave: v => HQ.mutate('keycity', d => {
      if (isNew) {
        const n = Object.assign({id: uid('p'), order: 0, log}, v);
        d.partners.push(n);
        HQ.placeCard(d.partners, n.id, v.col, 999);
      } else {
        const x = d.partners.find(y => y.id === p.id);
        const moved = x.col !== v.col;
        Object.assign(x, v, {log});
        if (moved) HQ.placeCard(d.partners, x.id, v.col, 999);
      }
    }),
    onDelete: isNew ? null : () => HQ.removeWithUndo('keycity', d => d.partners, p.id, 'Partner')
  });
}
function launchDialog() {
  const kc = HQ.S.keycity;
  HQ.editDialog({
    title: 'Lancering', fields: [{name: 'date', label: 'Lanceerdatum', type: 'date', req: true}, {name: 'label', label: 'Omschrijving', ph: 'Bijvoorbeeld: lancering van de eerste route'}],
    values: kc.launch, onSave: v => HQ.mutate('keycity', d => { d.launch = v; })
  });
}
function stopDialog(s, latlng) {
  const isNew = !s;
  HQ.editDialog({
    title: isNew ? 'Nieuwe stop' : s.name,
    fields: [{name: 'name', label: 'Naam van de stop', req: true, full: true}, {name: 'status', label: 'Status', type: 'select', options: STOP_ST},
      {name: 'note', label: 'Opdracht of idee', type: 'textarea', rows: 3}],
    values: s || {status: 'idee'},
    onSave: v => HQ.mutate('keycity', d => {
      if (isNew) d.stops.push(Object.assign({id: uid('s'), lat: latlng.lat, lng: latlng.lng, order: (Math.max(0, ...d.stops.map(x => x.order || 0)) + 1)}, v));
      else Object.assign(d.stops.find(x => x.id === s.id), v);
    }),
    onDelete: isNew ? null : () => HQ.removeWithUndo('keycity', d => d.stops, s.id, 'Stop')
  });
}

HQ.opener.keycity = (id, kind) => {
  const kc = HQ.S.keycity;
  const m = kc.milestones.find(x => x.id === id); if (m) return msDialog(m);
  const t = kc.tasks.find(x => x.id === id); if (t) return taskDialog(t);
  const p = kc.partners.find(x => x.id === id); if (p) return partnerDialog(p);
};

HQ.view('keycity', {
  docs: ['keycity', 'settings'], live: true,
  shown() { if (this.map) setTimeout(() => this.map && this.map.invalidateSize(), 0); },
  render(el) {
    const kc = HQ.S.keycity, T = today();
    const c = HQ.calc.keycity();
    const ms = sortedMs(kc);
    const nowIdx = ms.findIndex(m => !m.done);
    const stops = stopsOf(kc);
    const km = routeKm(stops);
    const title = c.daysLeft === null ? 'KeyCity' : c.daysLeft > 1 ? `Nog ${num(c.daysLeft)} dagen tot de lancering` : c.daysLeft === 1 ? 'Morgen gaat KeyCity live' : c.daysLeft === 0 ? 'Vandaag gaat KeyCity live' : 'KeyCity is live';
    const route = ms.length ? `<div class="route" role="list" aria-label="Mijlpalen">${ms.map((m, i) => `<button type="button" role="listitem" class="stop${m.done ? ' done' : ''}${i === nowIdx ? ' now' : ''}" data-ms="${esc(m.id)}" title="${esc(m.note || m.title)}"><i></i><b>${esc(m.title)}</b><span>${m.date ? esc(fmtD(m.date)) : 'geen datum'}${m.done ? ' · gehaald' : HQ.isLate(m.date) ? ' · te laat' : ''}</span></button>`).join('')}</div>` : '<p class="sub">Voeg je eerste mijlpaal toe.</p>';
    const head = HQ.head({
      title: esc(title),
      sub: c.launch ? `${esc(kc.launch.label || 'Lancering')} · ${esc(c.launchLabel)}` : 'Stel je lanceerdatum in om af te tellen.',
      acts: `<button class="btn" data-act="launch">${HQ.icon('cal')} Lanceerdatum</button><button class="btn pri" data-act="ms">${HQ.icon('plus')} Mijlpaal</button>`,
      extra: route,
      kpis: [{v: `${c.msDone}/${c.msTotal}`, l: 'mijlpalen gehaald'}, {v: num(c.openTasks), l: 'open taken'},
        {v: `${c.partnersYes}/${(kc.partners || []).length}`, l: 'partners akkoord'},
        {v: stops.length ? `${num(km, 1)} km` : '–', l: `route in vogelvlucht`, s: stops.length ? `${stops.length} stops · ± ${Math.round(km * 1.3 / 4.5 * 60)} min stappen` : ''}]
    });

    /* taken uit het CEO Register en eigen taken */
    const ceo = HQ.ceoTasks && HQ.ceoTasks(x => x.tab === 'keycity');
    let ceoHtml = '';
    if (HQ.IN_CLAUDE && HQ.S.settings.ceoSheetId) {
      const list = (ceo || []).filter(x => showDone || x.open).sort((a, b) => (a.open !== b.open ? (a.open ? -1 : 1) : (a.due || '9999') < (b.due || '9999') ? -1 : 1));
      ceoHtml = `<div class="p-h" style="margin-top:4px"><h2>Uit het CEO Register</h2><label class="note" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-act="showdone"${showDone ? ' checked' : ''}> Toon afgewerkt</label>${HQ.ext(HQ.ceoUrl(), 'Open')}</div>
        ${HQ.liveLine('taken', 'Register')}
        ${ceo ? (list.length ? `<ul class="rows">${list.map(t => `<li class="row${t.open ? '' : ' done'}"><span class="tag">${esc(t.id)}</span>
          <span class="t">${esc(t.title)}<span class="m" style="display:block;font-weight:400">${esc([t.status, t.who, t.place].filter(Boolean).join(' · '))}${t.note ? ` · ${esc(t.note.slice(0, 160))}${t.note.length > 160 ? '…' : ''}` : ''}</span></span>${HQ.when(t.due, !t.open)}</li>`).join('')}</ul>` : '<p class="empty">Geen open KeyCity-taken in het register.</p>') : ''}`;
    }
    const own = (kc.tasks || []).slice().sort((a, b) => (a.done !== b.done ? (a.done ? 1 : -1) : (a.due || '9') < (b.due || '9') ? -1 : 1));
    const ownHtml = `<div class="p-h" style="${ceoHtml ? 'margin-top:18px' : ''}"><h2>${ceoHtml ? 'Eigen taken' : 'Taken'}</h2><button class="btn sm" data-act="task">${HQ.icon('plus')} Taak</button></div>
      <form class="qadd" data-act="quick"><input name="t" placeholder="Snel een taak toevoegen" aria-label="Nieuwe taak"><input name="d" type="date" style="max-width:170px" aria-label="Deadline"><button class="btn">Toevoegen</button></form>
      ${own.length ? `<ul class="rows">${own.map(t => `<li class="row${t.done ? ' done' : ''}"><input type="checkbox" data-done="${esc(t.id)}" ${t.done ? 'checked' : ''} aria-label="Klaar"><span class="t click" data-task="${esc(t.id)}" style="cursor:pointer">${esc(t.title)}</span>${HQ.when(t.due, t.done)}</li>`).join('')}</ul>` : '<p class="empty">Nog geen eigen taken.</p>'}`;

    /* stand van zaken */
    const projects = HQ.ceoProjects ? HQ.ceoProjects(p => p.tab === 'keycity') : null;
    const projHtml = projects && projects.length ? projects.map(p => `<div style="margin-bottom:12px"><div class="p-h" style="margin-bottom:4px"><h3 style="font:700 15px/1.3 var(--display);margin-right:auto">${esc(p.title)}</h3><span class="tag">${esc(p.status)}</span>${p.drive ? HQ.ext(p.drive, 'Drive') : ''}</div>
      <p style="margin:0;font-size:14px">${esc(p.next)}</p>${p.updated ? `<p class="note">Bijgewerkt ${esc(fmtD(p.updated))}${p.due ? ' · deadline ' + esc(p.due) : ''}</p>` : ''}</div>`).join('') : '';

    /* partners en route */
    el.innerHTML = head + `<div class="vb"><div class="in">${HQ.sampleNote('keycity')}<div class="grid">
      <section class="p s7">${ceoHtml}${ownHtml}</section>
      <section class="p s5"><div class="p-h"><h2>Stand van zaken</h2></div>${projHtml}
        <label class="fl" for="kc-notes">Notities en ideeën<textarea id="kc-notes" rows="7" placeholder="Puzzelideeën, verhalen, contacten…">${esc(kc.notes || '')}</textarea></label>
        <p class="note" style="margin-top:4px">Wordt vanzelf bewaard.</p></section>
      <section class="s12"><div class="p-h"><h2>Partners</h2><span class="m">horeca, teambuildings en verkoopkanalen · sleep kaarten tussen de kolommen</span></div><div data-board></div></section>
      <section class="s12"><div class="p-h"><h2>Route in de stad</h2><span class="m">${stops.length ? `${stops.length} stops · ${num(km, 1)} km in vogelvlucht` : 'Klik op Stop toevoegen en dan op de kaart'}</span>
        <button class="btn sm${adding ? ' pri' : ''}" data-act="addstop">${HQ.icon('pin')} ${adding ? 'Klik op de kaart…' : 'Stop toevoegen'}</button></div>
        <div class="mapwrap"><div class="mapbox small${adding ? ' adding' : ''}" data-map><div class="map-hint">Klik waar de stop moet komen</div></div>
        <div class="loclist" style="max-height:360px">${stops.length ? stops.map((s, i) => `<div class="loc" data-stop="${esc(s.id)}"><span class="pin num" style="--pc:${(STOP_ST.find(x => x.v === s.status) || STOP_ST[0]).c};width:22px;height:22px;font-size:11px">${i + 1}</span>
          <span class="t">${esc(s.name)}</span><span><button class="btn ghost ic sm" data-up="${esc(s.id)}" aria-label="Eerder in de route"${i ? '' : ' disabled'}>${HQ.icon('up')}</button><button class="btn ghost ic sm" data-down="${esc(s.id)}" aria-label="Later in de route"${i < stops.length - 1 ? '' : ' disabled'}>${HQ.icon('down')}</button></span>
          <span class="m">${esc((STOP_ST.find(x => x.v === s.status) || STOP_ST[0]).l)}${s.note ? ' · ' + esc(s.note) : ''}${i ? ` · ${Math.round(HQ.distKm([stops[i - 1].lat, stops[i - 1].lng], [s.lat, s.lng]) * 1000)} m van vorige` : ''}</span></div>`).join('') : '<p class="empty" style="padding:12px">Nog geen stops.</p>'}</div></div></section>
    </div></div></div>`;

    const $ = s => el.querySelector(s);
    $('[data-act=launch]').onclick = launchDialog;
    $('[data-act=ms]').onclick = () => msDialog(null);
    el.querySelectorAll('[data-ms]').forEach(b => b.onclick = () => msDialog(kc.milestones.find(m => m.id === b.dataset.ms)));
    $('[data-act=task]').onclick = () => taskDialog(null);
    const sd = $('[data-act=showdone]'); if (sd) sd.onchange = () => { showDone = sd.checked; HQ.renderView('keycity', true); };
    $('[data-act=quick]').onsubmit = e => {
      e.preventDefault();
      const f = e.target, t = f.t.value.trim();
      if (!t) return;
      HQ.mutate('keycity', d => d.tasks.push({id: uid('t'), title: t, due: f.d.value, done: false, note: ''}));
    };
    el.querySelectorAll('[data-done]').forEach(cb => cb.onchange = () => HQ.mutate('keycity', d => { d.tasks.find(t => t.id === cb.dataset.done).done = cb.checked; }));
    el.querySelectorAll('[data-task]').forEach(s => s.onclick = () => taskDialog(kc.tasks.find(t => t.id === s.dataset.task)));
    const notes = $('#kc-notes');
    const saveNotes = debounce(v => HQ.mutate('keycity', d => { d.notes = v; }, {quiet: true}), 700);
    notes.oninput = () => saveNotes(notes.value);

    HQ.kanban($('[data-board]'), {
      key: 'kc', columns: kc.columns, cards: kc.partners, colOf: p => p.col,
      render: p => `<div class="ct">${esc(p.title)}</div><div class="cm"><span class="tag">${esc((KINDS.find(k => k.v === p.kind) || KINDS[4]).l)}</span>${p.contact ? esc(p.contact) : ''}</div>
        ${p.nextAction || p.nextDate ? `<div class="cm">${esc(p.nextAction || '')}${p.nextDate ? ` <b class="${HQ.isLate(p.nextDate) ? 'late' : ''}">${esc(HQ.rel(p.nextDate))}</b>` : ''}</div>` : ''}`,
      onMove: (id, col, idx) => HQ.mutate('keycity', d => HQ.placeCard(d.partners, id, col, idx)),
      onOpen: id => partnerDialog(kc.partners.find(p => p.id === id)),
      onAdd: col => partnerDialog(null, col),
      onAddCol: () => HQ.columnDialog({cols: kc.columns, onSave: c => HQ.mutate('keycity', d => d.columns.push(c))}),
      onColMenu: col => HQ.columnDialog({col, cols: kc.columns, cards: kc.partners.filter(p => p.col === col.id),
        onSave: (c, pos) => HQ.mutate('keycity', d => {
          const i = d.columns.findIndex(x => x.id === c.id);
          d.columns.splice(i, 1);
          d.columns.splice(pos === undefined ? i : pos, 0, c);
        }),
        onDelete: c => HQ.mutate('keycity', d => {
          d.columns = d.columns.filter(x => x.id !== c.id);
          d.partners.forEach(p => { if (p.col === c.id) p.col = d.columns[0].id; });
        })})
    });

    /* kaart: blijft bestaan tussen renders, alleen route en stops worden opnieuw getekend */
    const set = HQ.S.settings;
    const {map, layer, fresh} = HQ.liveMap(this, $('[data-map]'), {center: [set.lat, set.lng], zoom: 13, labels: true});
    if (map) {
      if (fresh) {
        if (stops.length > 1) map.fitBounds(stops.map(s => [s.lat, s.lng]), {padding: [30, 30], maxZoom: 16});
        else if (stops.length) map.setView([stops[0].lat, stops[0].lng], 15);
        map.on('click', e => {
          if (!adding) return;
          adding = false;
          map.getContainer().classList.remove('adding');
          stopDialog(null, e.latlng);
          HQ.renderView('keycity', true);
        });
      }
      if (stops.length > 1) L.polyline(stops.map(s => [s.lat, s.lng]), {className: 'route-line', weight: 4, opacity: .85, dashArray: '2 8', color: 'var(--acc)'}).addTo(layer);
      stops.forEach((s, i) => {
        const st = STOP_ST.find(x => x.v === s.status) || STOP_ST[0];
        const mk = L.marker([s.lat, s.lng], {draggable: true, title: s.name, keyboard: true,
          icon: L.divIcon({className: '', html: `<span class="pin num" style="--pc:${st.c}">${i + 1}</span>`, iconSize: [24, 24], iconAnchor: [12, 12]})}).addTo(layer);
        mk.on('click', () => stopDialog(s));
        mk.on('dragstart', () => { HQ.dragging = true; });
        mk.on('dragend', () => { HQ.dragging = false; const p = mk.getLatLng(); HQ.mutate('keycity', d => { const x = d.stops.find(y => y.id === s.id); x.lat = +p.lat.toFixed(6); x.lng = +p.lng.toFixed(6); }); HQ.dragEnd(); });
      });
    }
    $('[data-act=addstop]').onclick = () => { adding = !adding; HQ.renderView('keycity', true); };
    el.querySelectorAll('[data-stop]').forEach(r => r.onclick = e => {
      if (e.target.closest('button')) return;
      const s = stops.find(x => x.id === r.dataset.stop);
      if (map && s) map.setView([s.lat, s.lng], Math.max(map.getZoom(), 16));
    });
    const swap = (id, dir) => HQ.mutate('keycity', d => {
      const list = stopsOf(d);
      const i = list.findIndex(x => x.id === id), j = i + dir;
      if (j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      list.forEach((x, k) => { x.order = k + 1; });
    });
    el.querySelectorAll('[data-up]').forEach(b => b.onclick = () => swap(b.dataset.up, -1));
    el.querySelectorAll('[data-down]').forEach(b => b.onclick = () => swap(b.dataset.down, 1));
  }
});
})();
