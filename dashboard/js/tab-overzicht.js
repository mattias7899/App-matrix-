/* Tabblad Overzicht: je week, wat aandacht vraagt en per zaak het belangrijkste cijfer. */
(() => {
'use strict';
const HQ = window.HQ;
const {esc, today, addDays, fmtLong, fmtD, eur, num} = HQ.u;
HQ.calc = HQ.calc || {};
HQ.opener = HQ.opener || {};

/* alles met een datum uit alle tabbladen */
HQ.agenda = function (from, to) {
  const S = HQ.S, out = [];
  const T = today();
  const add = (date, title, tab, kind, extra = {}) => {
    if (!date) return;
    const late = !extra.done && date < T && kind !== 'agenda' && kind !== 'event';
    if ((date < from || date > to) && !(late && T >= from && T <= to)) return;
    out.push(Object.assign({date, title, tab, kind, late}, extra));
  };
  const L = HQ.live;
  if (HQ.liveOn('cal')) for (const e of L.cal.data) {
    for (let d = e.date, i = 0; d <= e.endDate && i < 14; d = addDays(d, 1), i++) add(d, e.title, 'agenda', 'agenda', {time: i === 0 ? e.time : '', link: e.link, brand: ''});
  }
  const kc = S.keycity || {};
  (kc.milestones || []).forEach(m => { if (!m.done) add(m.date, m.title, 'keycity', 'mijlpaal', {id: m.id}); });
  (kc.tasks || []).forEach(t => { if (!t.done) add(t.due, t.title, 'keycity', 'taak', {id: t.id}); });
  (kc.partners || []).forEach(p => { if (p.col !== 'nee' && p.nextDate) add(p.nextDate, p.title + (p.nextAction ? ': ' + p.nextAction : ''), 'keycity', 'opvolgen', {id: p.id}); });
  const ceo = HQ.ceoTasks && HQ.ceoTasks(x => x.open && x.due && /^\d{4}-\d{2}-\d{2}$/.test(x.due));
  if (ceo) ceo.forEach(t => add(t.due, (t.id ? t.id + ' ' : '') + t.title, t.tab === 'overig' ? 'overzicht' : t.tab, 'register', {id: t.id, status: t.status}));
  const crm = S.crm || {};
  const closed = new Set((crm.columns || []).filter(c => c.kind === 'closed').map(c => c.id));
  (crm.cards || []).forEach(c => { if (!closed.has(c.col) && c.nextDate) add(c.nextDate, c.title + (c.nextAction ? ': ' + c.nextAction : ''), 'hiveflow', 'opvolgen', {id: c.id}); });
  (S.content.items || []).forEach(i => { if (i.status !== 'gepost' && i.date) add(i.date, i.title, 'content', 'content', {id: i.id, brand: i.brand, channel: i.channel}); });
  (S.shop.events || []).forEach(e => add(e.date, e.title, 'speelkot', 'event', {id: e.id}));
  (S.home.activities || []).forEach(a => { if (!a.done && a.date) add(a.date, a.title, 'thuis', 'activiteit', {id: a.id}); });
  (S.atlas.locations || []).forEach(l => { if (l.status === 'gepland' && l.date) add(l.date, l.name, 'atlas', 'bezoek', {id: l.id}); });
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.time || '99') < (b.time || '99') ? -1 : 1));
};
const KIND = {bestelling: 'Bestelling', agenda: 'Agenda', mijlpaal: 'Mijlpaal', taak: 'Taak', opvolgen: 'Opvolgen', register: 'CEO Register', content: 'Content', event: 'Evenement', activiteit: 'Activiteit', bezoek: 'Bezoek'};
const TABCOL = {keycity: 'var(--kc-band)', speelkot: 'var(--sk-band)', hiveflow: 'var(--hf-band)', atlas: 'var(--ha-band)', content: 'var(--ct-band)', thuis: 'var(--th-band)', agenda: 'var(--mute)', overzicht: 'var(--ink2)'};
const tabLabel = id => (HQ.TABS.find(t => t.id === id) || {label: id === 'agenda' ? 'Agenda' : 'Algemeen'}).label;

HQ.navCounts = function () {
  const T = today();
  const items = HQ.agenda(T, T).filter(i => i.kind !== 'agenda' && i.kind !== 'event');
  const c = {};
  items.forEach(i => { if (i.tab && i.tab !== 'agenda') c[i.tab] = (c[i.tab] || 0) + 1; });
  const shop = HQ.calc.shop ? HQ.calc.shop() : null;
  c.speelkot = shop ? shop.openCount : 0;
  c.overzicht = items.filter(i => i.late).length;
  return c;
};

/* klik op een item: naar het tabblad en het item openen */
document.addEventListener('click', e => {
  const a = e.target.closest('[data-goto]');
  if (!a) return;
  e.preventDefault();
  const [tab, id] = a.dataset.goto.split('|');
  HQ.go(tab);
  if (id && HQ.opener[tab]) setTimeout(() => HQ.opener[tab](id, a.dataset.kind), 60);
});
const itemAttrs = i => i.link ? `href="${esc(i.link)}" target="_blank" rel="noopener"` : `href="#${i.tab === 'agenda' ? 'overzicht' : i.tab}" data-goto="${esc(i.tab)}|${esc(i.id || '')}" data-kind="${esc(i.kind)}"`;

HQ.view('overzicht', {
  docs: ['*'], live: true,
  render(el) {
    const S = HQ.S, T = today(), set = S.settings;
    const kc = HQ.calc.keycity(), hv = HQ.calc.hive(), sh = HQ.calc.shop(), at = HQ.calc.atlas(), hm = HQ.calc.home(), ct = HQ.calc.content();
    const items = HQ.agenda(T, addDays(T, 6));
    const days = [...Array(7)].map((_, i) => addDays(T, i));
    const week = `<div class="week" aria-label="Je week">${days.map(d => {
      const its = items.filter(i => (i.late ? T : i.date) === d);
      const shown = its.slice(0, 6);
      return `<div class="day${d === T ? ' today' : ''}"><h3>${d === T ? 'Vandaag' : esc(HQ.u.fmtD(d, {weekday: 'short', day: 'numeric'}))}</h3>
        ${shown.map(i => `<a class="it${i.late ? ' late' : ''}" ${itemAttrs(i)} title="${esc(KIND[i.kind] + ' · ' + tabLabel(i.tab) + (i.late ? ' · gepland op ' + fmtD(i.date) : ''))}">${i.time ? `<b>${esc(i.time)}</b> ` : ''}${esc(i.title)}</a>`).join('')}
        ${its.length > shown.length ? `<span class="note" style="color:inherit;opacity:.85">+${its.length - shown.length} meer</span>` : ''}</div>`;
    }).join('')}</div>`;
    const kpis = [
      kc.daysLeft !== null ? {v: num(kc.daysLeft), l: 'dagen tot KeyCity live', s: kc.launchLabel, href: '#keycity'} : {v: `${kc.msDone}/${kc.msTotal}`, l: 'KeyCity-mijlpalen', href: '#keycity'},
      {v: eur(hv.mrr, 0), l: 'HiveFlow per maand', s: `doel ${eur(hv.goal, 0)} · ${hv.clients}/${hv.goalClients} klanten`, href: '#hiveflow'},
      {v: num(sh.openCount), l: "'t Speelkot te versturen", s: `deze maand ${eur(sh.monthSales, 0)}`, href: '#speelkot', cls: sh.openCount ? '' : ''},
      {v: `${at.visited}/${at.total}`, l: 'Hidden Atlas bezocht', s: `${at.posted} gepost`, href: '#atlas'},
      hm.income || hm.spent ? {v: eur(hm.left, 0), l: 'Thuis: over deze maand', s: hm.left < 0 ? 'meer uitgegeven dan binnenkwam' : '', href: '#thuis', cls: hm.left < 0 ? 'late' : ''}
        : {v: '–', l: 'Thuis: budget', s: 'nog niets ingevuld deze maand', href: '#thuis'},
      {v: num(ct.week), l: 'posts deze week', s: ct.late ? `${ct.late} over datum` : '', href: '#content'}
    ];
    const head = HQ.head({
      title: esc(HQ.greet() + (set.name ? ', ' + set.name : '')),
      sub: esc(fmtLong(T)) + (set.focus ? ` · <b>Focus:</b> ${esc(set.focus)}` : ''),
      acts: `<button class="btn" data-act="focus">${HQ.icon('edit')} Weekfocus</button>`,
      extra: week, kpis
    });

    /* aandacht */
    const att = HQ.agenda(T, addDays(T, 1)).filter(i => i.kind !== 'agenda');
    const groups = [['Te laat', att.filter(i => i.late)], ['Vandaag', att.filter(i => !i.late && i.date === T)], ['Morgen', att.filter(i => i.date === addDays(T, 1))]];
    if (sh.openOld) groups[0][1].unshift({title: `${sh.openOld} bestelling(en) wachten al langer dan 2 dagen`, tab: 'speelkot', kind: 'bestelling', date: T, late: true});
    const attHtml = groups.filter(g => g[1].length).map(([g, list]) => `<p class="grp">${g}</p><ul class="rows">${list.map(i => `
      <li class="row"><span class="dot" style="color:${TABCOL[i.tab] || 'var(--mute)'}"></span>
        <a class="t lk" style="color:var(--ink)" ${itemAttrs(i)}>${esc(i.title)}</a>
        <span class="when${i.late ? ' late' : ''}">${i.late && i.date !== T ? esc(HQ.rel(i.date)) : esc(i.time || '')}</span>
        <span class="m" style="grid-column:2/-1">${esc(tabLabel(i.tab))} · ${esc(KIND[i.kind] || '')}${i.status ? ' · ' + esc(i.status) : ''}</span></li>`).join('')}</ul>`).join('');

    /* CEO Register */
    const L = HQ.live;
    let reg = '';
    if (set.ceoSheetId && HQ.IN_CLAUDE) {
      const open = HQ.ceoTasks(x => x.open);
      const projects = HQ.ceoProjects(p => /lopend|idee|plan|bevestig/i.test(p.status)) || [];
      if (open) {
        const by = s => open.filter(x => new RegExp('^' + s, 'i').test(x.status)).length;
        const next = open.filter(x => x.due).sort((a, b) => (a.due < b.due ? -1 : 1)).slice(0, 5);
        const noDate = open.filter(x => !x.due).length;
        reg = `<div class="brows" style="grid-template-columns:max-content max-content max-content;gap:4px 18px;margin-bottom:10px">
            <span class="big" style="font-size:28px">${by('open') + by('bezig')}</span><span class="big" style="font-size:28px">${by('wacht')}</span><span class="big" style="font-size:28px">${projects.length}</span>
            <span class="note">open of bezig</span><span class="note">wacht</span><span class="note">lopende projecten</span></div>
          <ul class="rows">${next.map(t => `<li class="row"><span class="tag">${esc(t.id)}</span><span class="t">${esc(t.title)}<span class="m" style="display:block;font-weight:400">${esc(t.status)}${t.project ? ' · ' + esc(t.project.brand) : ''}</span></span>${HQ.when(t.due)}</li>`).join('')}</ul>
          ${noDate ? `<p class="note" style="margin-top:6px">${noDate} open taken zonder deadline.</p>` : ''}`;
      }
      reg = `<section class="p s5"><div class="p-h"><h2>CEO Register</h2>${HQ.ceoUrl() ? HQ.ext(HQ.ceoUrl(), 'Open') : ''}</div>${HQ.liveLine('taken', 'Register')}${reg}</section>`;
    } else {
      const open = (S.keycity.tasks || []).filter(t => !t.done).sort((a, b) => ((a.due || '9') < (b.due || '9') ? -1 : 1)).slice(0, 6);
      reg = `<section class="p s5"><div class="p-h"><h2>Taken</h2><a class="lk" href="#keycity">Alle taken</a></div>
        ${open.length ? `<ul class="rows">${open.map(t => `<li class="row"><span class="dot" style="color:var(--kc-band)"></span><span class="t">${esc(t.title)}</span>${HQ.when(t.due)}</li>`).join('')}</ul>` : '<p class="empty">Geen open taken.</p>'}
        ${HQ.IN_CLAUDE ? '<p class="note" style="margin-top:8px">Koppel je CEO Register bij Instellingen om je taken live te zien.</p>' : ''}</section>`;
    }

    /* tegels */
    const pick = HQ.calc.placeOfDay();
    const meal = hm.tonight;
    const tiles = `<div class="tiles">
      <a class="tile" href="#keycity" data-tab="keycity"><h3>KeyCity <span class="note">${kc.daysLeft !== null ? esc(fmtD(kc.launch, {day: 'numeric', month: 'short', year: 'numeric'})) : ''}</span></h3>
        <b>${kc.next ? esc(kc.next.title) : 'Alle mijlpalen gehaald'}</b><span class="m">${kc.next ? 'Volgende mijlpaal' + (kc.next.date ? ' · ' + esc(HQ.rel(kc.next.date)) : ', nog zonder datum') : ''}</span>
        <span class="m">${kc.openTasks} open taken · ${kc.partnersYes} partners akkoord</span></a>
      <a class="tile" href="#speelkot" data-tab="speelkot"><h3>'t Speelkot <span class="note">${sh.live ? 'live' : ''}</span></h3>
        <b>${eur(sh.monthSales, 0)}</b><span class="m">omzet ${esc(HQ.u.fmtMonth(HQ.u.monthKey(), {month: 'long'}))}${sh.target ? ` · doel ${eur(sh.target, 0)}` : ''}</span>
        ${sh.target ? HQ.meter(sh.monthSales, sh.target, true) : ''}<span class="m">${sh.openCount ? `${sh.openCount} bestelling(en) te versturen` : 'Niets te versturen'}</span></a>
      <a class="tile" href="#hiveflow" data-tab="hiveflow"><h3>HiveFlow Media</h3>
        <b>${hv.clients} van ${hv.goalClients} klanten</b>${HQ.meter(hv.mrr, hv.goal, true)}
        <span class="m">${hv.next ? 'Volgende: ' + esc(hv.next.title) + ' · ' + esc(HQ.rel(hv.next.nextDate)) : 'Geen opvolging gepland'}</span></a>
      <a class="tile" href="#atlas" data-tab="atlas" ${pick ? `data-goto="atlas|${esc(pick.id)}"` : ''}><h3>Plek van de dag <span class="note">Hidden Atlas</span></h3>
        <b style="font-size:20px">${pick ? esc(pick.name) : 'Nog geen plekken'}</b><span class="m">${pick ? esc([pick.town, pick.prov].filter(Boolean).join(', ')) : ''}</span>
        <span class="m">${pick ? esc(pick.desc).slice(0, 140) : ''}</span></a>
      <a class="tile" href="#content" data-tab="content"><h3>Content</h3>
        <b>${ct.next ? esc(ct.next.title) : 'Niets ingepland'}</b><span class="m">${ct.next ? esc(HQ.brand(ct.next.brand).l + ' · ' + (ct.next.channel || '') + ' · ' + HQ.rel(ct.next.date)) : 'Plan je volgende post'}</span>
        <span class="m">${ct.ideas} ideeën · ${ct.prod} in productie</span></a>
      <a class="tile" href="#thuis" data-tab="thuis"><h3>Thuis</h3>
        <b style="font-size:20px">${meal ? esc(meal.name) : 'Nog geen avondeten gepland'}</b><span class="m">${meal ? 'Vanavond op het menu' : 'Plan je weekmenu'}</span>
        <span class="m">${hm.income || hm.spent ? `${eur(hm.spent, 0)} uitgegeven deze maand · ${eur(hm.left, 0)} over` : 'Budget van deze maand nog niet ingevuld'}</span></a>
    </div>`;

    /* weer of agenda, en snelkoppelingen */
    let side = '';
    if (HQ.live.weather.st === 'ok') {
      const w = HQ.live.weather.data;
      side = `<section class="p s4"><div class="p-h"><h2>Weer in ${esc(set.city || 'je stad')}</h2></div>
        <div style="display:flex;align-items:baseline;gap:12px"><span class="big">${Math.round(w.now.t)}°</span><span>${esc(HQ.wmo(w.now.code))} · wind ${Math.round(w.now.wind)} km/u</span></div>
        <ul class="rows" style="margin-top:8px">${w.days.slice(1).map(d => `<li class="row"><span class="t" style="font-weight:500">${esc(HQ.u.fmtD(d.d, {weekday: 'long'}))}</span><span class="m">${esc(HQ.wmo(d.code))}${d.rain ? ` · ${d.rain}% regen` : ''}</span><span class="when">${Math.round(d.min)}° / ${Math.round(d.max)}°</span></li>`).join('')}</ul></section>`;
    } else if (HQ.liveOn('cal')) {
      const ev = HQ.live.cal.data.filter(e => e.endDate >= T).slice(0, 7);
      side = `<section class="p s4"><div class="p-h"><h2>Agenda</h2></div>${HQ.liveLine('cal', 'Agenda')}
        ${ev.length ? `<ul class="rows">${ev.map(e => `<li class="row"><span class="dot" style="color:var(--mute)"></span><span class="t">${e.link ? `<a class="lk" style="color:var(--ink)" href="${esc(e.link)}" target="_blank" rel="noopener">${esc(e.title)}</a>` : esc(e.title)}${e.place ? `<span class="m" style="display:block;font-weight:400">${esc(e.place)}</span>` : ''}</span><span class="when">${esc(HQ.rel(e.date))}${e.time ? ' ' + esc(e.time) : ''}</span></li>`).join('')}</ul>` : '<p class="empty">Niets in je agenda de komende weken.</p>'}</section>`;
    } else if (HQ.IN_CLAUDE && HQ.live.cal.st !== 'off') {
      side = `<section class="p s4"><div class="p-h"><h2>Agenda</h2></div>${HQ.liveLine('cal', 'Agenda')}</section>`;
    }
    const links = (set.links || []).filter(l => HQ.u.safeUrl(l.url));
    const sx = HQ.calc.shopLinks ? HQ.calc.shopLinks() : [];
    const allLinks = [...(HQ.ceoUrl() ? [{label: 'CEO Register', url: HQ.ceoUrl()}] : []), ...sx, ...links];
    const linkP = `<section class="p s4"><div class="p-h"><h2>Snelkoppelingen</h2><a class="lk" href="#instellingen">Aanpassen</a></div>
      ${allLinks.length ? `<ul class="rows">${allLinks.map(l => `<li class="row"><span class="dot" style="color:var(--mute)"></span><span class="t">${HQ.ext(l.url, l.label)}</span><span></span></li>`).join('')}</ul>` : '<p class="empty">Voeg je belangrijkste links toe bij Instellingen.</p>'}</section>`;

    el.innerHTML = head + `<div class="vb"><div class="in"><div class="grid">
      <section class="p s7"><div class="p-h"><h2>Aandacht nodig</h2><span class="m">te laat, vandaag en morgen</span></div>
        ${attHtml || '<p class="empty">Niets dringends. Mooi zo.</p>'}</section>
      ${reg}
      <section class="s12"><h2 class="sr">Per zaak</h2>${tiles}</section>
      ${side}${linkP}
    </div></div></div>`;
    el.querySelector('[data-act=focus]').onclick = () => HQ.editDialog({
      title: 'Weekfocus', fields: [{name: 'focus', label: 'Waar focus je deze week op?', full: true, ph: 'Bijvoorbeeld: stadsspel testen en twee offertes versturen'}],
      values: {focus: set.focus}, onSave: v => HQ.mutate('settings', d => { d.focus = v.focus; })
    });
  }
});
})();
