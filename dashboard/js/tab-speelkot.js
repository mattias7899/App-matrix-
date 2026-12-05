/* Tabblad 't Speelkot: webshopcijfers (live uit Shopify of uit een CSV-import), bestellingen, projecten en beurzen. */
(() => {
'use strict';
const HQ = window.HQ;
const {esc, uid, today, diffDays, fmtD, fmtMonth, monthKey, addMonths, eur, num, toNum, sum} = HQ.u;
HQ.calc = HQ.calc || {};
HQ.opener = HQ.opener || {};

HQ.calc.shop = function () {
  const sh = HQ.S.shop, T = today(), mk = monthKey();
  let months, open, recent, top, ytd, live = false, info = null;
  if (HQ.liveOn('shop')) {
    const d = HQ.live.shop.data;
    live = true; info = d;
    months = d.months; open = d.open; recent = d.recent; top = d.top; ytd = d.ytd;
  } else {
    months = (sh.months || []).slice().sort((a, b) => (a.m < b.m ? -1 : 1));
    open = (sh.orders || []).filter(o => o.status === 'open');
    recent = (sh.orders || []).slice().sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 8);
    top = sh.top || [];
    const y = months.filter(m => m.m.slice(0, 4) === mk.slice(0, 4));
    const ys = sum(y, m => m.sales), yo = sum(y, m => m.orders);
    ytd = {sales: ys, orders: yo, aov: yo ? ys / yo : 0};
  }
  const cur = months.find(m => m.m === mk);
  const prev = months.find(m => m.m === addMonths(mk, -1));
  return {live, info, months, open, recent, top, ytd, target: +sh.target || 0,
    monthSales: cur ? cur.sales : 0, monthOrders: cur ? cur.orders : 0, prevSales: prev ? prev.sales : 0,
    openCount: open.length, openOld: open.filter(o => diffDays(o.date, T) > 2).length};
};
HQ.calc.shopLinks = function () {
  if (!HQ.liveOn('shop')) return [];
  const d = HQ.live.shop.data;
  const handle = (d.domain || '').replace(/\.myshopify\.com$/, '');
  return [d.url && {label: 'Webshop', url: d.url}, handle && /^[a-z0-9-]+$/i.test(handle) && {label: 'Shopify-beheer', url: `https://admin.shopify.com/store/${handle}`}].filter(Boolean);
};

const ST = {UNFULFILLED: 'Te versturen', FULFILLED: 'Verstuurd', PARTIALLY_FULFILLED: 'Deels verstuurd', ON_HOLD: 'In de wacht', IN_PROGRESS: 'Bezig', open: 'Te versturen', klaar: 'Verstuurd'};
const PAY = {PAID: 'betaald', PENDING: 'wacht op betaling', REFUNDED: 'terugbetaald', PARTIALLY_REFUNDED: 'deels terugbetaald', AUTHORIZED: 'geautoriseerd'};
const items = o => Array.isArray(o.items) ? o.items.map(i => `${i.qty} × ${i.title}`).join(', ') : (o.items || '');

/* Shopify-export (Bestellingen, CSV) inlezen */
function importCSV(text) {
  const rows = HQ.parseCSV(text);
  if (!rows.length || !('Name' in rows[0]) || !('Created at' in rows[0])) throw new Error('Dit lijkt geen Shopify-bestellingenexport. Exporteer in Shopify via Bestellingen, Exporteren, als CSV.');
  const orders = new Map();
  for (const r of rows) {
    const n = r.Name;
    if (!n) continue;
    let o = orders.get(n);
    if (!o) {
      o = {name: n, date: (r['Created at'] || '').slice(0, 10), total: toNum(r.Total), fulfil: (r['Fulfillment Status'] || '').toLowerCase(), cancelled: !!r['Cancelled at'], lines: []};
      orders.set(n, o);
    }
    if (r['Lineitem name']) o.lines.push({title: r['Lineitem name'], qty: toNum(r['Lineitem quantity']) || 1, price: toNum(r['Lineitem price'])});
  }
  const list = [...orders.values()].filter(o => o.date && !o.cancelled);
  const byMonth = {};
  list.forEach(o => { const m = o.date.slice(0, 7); byMonth[m] = byMonth[m] || {m, sales: 0, orders: 0}; byMonth[m].sales += o.total; byMonth[m].orders++; });
  const since = HQ.u.addDays(today(), -90);
  const prod = {};
  list.filter(o => o.date >= since).forEach(o => o.lines.forEach(l => { const p = prod[l.title] = prod[l.title] || {title: l.title, qty: 0, sales: 0}; p.qty += l.qty; p.sales += l.qty * l.price; }));
  const recent = list.sort((a, b) => (a.date < b.date ? 1 : -1));
  if (HQ.S.shop._sample) HQ.clearSamples('shop', {quiet: true});   /* echte cijfers: verzonnen voorbeelden eruit */
  HQ.mutate('shop', d => {
    const keep = (d.months || []).filter(m => !byMonth[m.m]);
    d.months = keep.concat(Object.values(byMonth).map(m => ({m: m.m, sales: Math.round(m.sales * 100) / 100, orders: m.orders}))).sort((a, b) => (a.m < b.m ? -1 : 1));
    d.orders = recent.filter((o, i) => i < 30 || o.fulfil === 'unfulfilled' || o.fulfil === 'partial').map(o => ({id: uid('o'), name: o.name, date: o.date, total: o.total,
      status: o.fulfil === 'unfulfilled' || o.fulfil === 'partial' ? 'open' : 'klaar', items: o.lines.map(l => `${l.qty} × ${l.title}`).join(', ')}));
    d.top = Object.values(prod).sort((a, b) => b.sales - a.sales).slice(0, 5);
    d.lastImport = today();
    d._sample = false;
  });
  return list.length;
}
function monthDialog(m) {
  HQ.editDialog({
    title: m ? 'Maand aanpassen' : 'Maandcijfers invullen',
    fields: [{name: 'm', label: 'Maand', type: 'month', req: true}, {name: 'sales', label: 'Omzet (€)', type: 'number', step: '0.01', req: true}, {name: 'orders', label: 'Aantal bestellingen', type: 'number', step: '1'}],
    values: m || {m: monthKey()},
    onSave: v => HQ.mutate('shop', d => {
      d.months = (d.months || []).filter(x => x.m !== v.m && (!m || x.m !== m.m));
      d.months.push({m: v.m, sales: +v.sales || 0, orders: +v.orders || 0});
      d.months.sort((a, b) => (a.m < b.m ? -1 : 1));
    }),
    onDelete: m ? () => HQ.mutate('shop', d => { d.months = d.months.filter(x => x.m !== m.m); }) : null
  });
}
function eventDialog(e) {
  const isNew = !e;
  HQ.editDialog({
    title: isNew ? 'Nieuw evenement' : e.title,
    fields: [{name: 'title', label: 'Evenement of beurs', req: true, full: true}, {name: 'date', label: 'Datum', type: 'date'}, {name: 'place', label: 'Plaats'},
      {name: 'link', label: 'Link (https)', type: 'url', full: true}, {name: 'note', label: 'Notitie', type: 'textarea', rows: 2}],
    values: e || {},
    onSave: v => HQ.mutate('shop', d => { if (isNew) d.events.push(Object.assign({id: uid('e')}, v)); else Object.assign(d.events.find(x => x.id === e.id), v); }),
    onDelete: isNew ? null : () => HQ.removeWithUndo('shop', d => d.events, e.id, 'Evenement')
  });
}
function projectDialog(p) {
  const isNew = !p;
  HQ.editDialog({
    title: isNew ? 'Nieuw project' : p.title,
    fields: [{name: 'title', label: 'Project', req: true, full: true}, {name: 'status', label: 'Status', type: 'select', options: ['Idee', 'Lopend', 'On hold', 'Afgerond']},
      {name: 'due', label: 'Deadline', type: 'date'}, {name: 'note', label: 'Volgende stap', type: 'textarea', rows: 2}],
    values: p || {status: 'Idee'},
    onSave: v => HQ.mutate('shop', d => { if (isNew) d.projects.push(Object.assign({id: uid('j')}, v)); else Object.assign(d.projects.find(x => x.id === p.id), v); }),
    onDelete: isNew ? null : () => HQ.removeWithUndo('shop', d => d.projects, p.id, 'Project')
  });
}
function orderDialog(o) {
  const isNew = !o;
  HQ.editDialog({
    title: isNew ? 'Bestelling toevoegen' : 'Bestelling ' + o.name,
    fields: [{name: 'name', label: 'Nummer', req: true}, {name: 'date', label: 'Datum', type: 'date'}, {name: 'total', label: 'Bedrag (€)', type: 'number', step: '0.01'},
      {name: 'status', label: 'Status', type: 'select', options: [{v: 'open', l: 'Te versturen'}, {v: 'klaar', l: 'Verstuurd'}]}, {name: 'items', label: 'Wat', full: true}],
    values: o || {date: today(), status: 'open'},
    onSave: v => HQ.mutate('shop', d => { if (isNew) d.orders.push(Object.assign({id: uid('o')}, v)); else Object.assign(d.orders.find(x => x.id === o.id), v); }),
    onDelete: isNew ? null : () => HQ.removeWithUndo('shop', d => d.orders, o.id, 'Bestelling')
  });
}
HQ.opener.speelkot = id => { const e = HQ.S.shop.events.find(x => x.id === id); if (e) eventDialog(e); };

HQ.view('speelkot', {
  docs: ['shop'], live: true,
  render(el) {
    const sh = HQ.S.shop, c = HQ.calc.shop(), mk = monthKey(), T = today();
    const d = c.info;
    const links = HQ.calc.shopLinks();
    const acts = (links.map(l => `<a class="btn" href="${esc(l.url)}" target="_blank" rel="noopener">${HQ.icon('ext')} ${esc(l.label)}</a>`).join('')) +
      (c.live ? '' : `<button class="btn" data-act="csv">${HQ.icon('up')} CSV importeren</button><button class="btn pri" data-act="month">${HQ.icon('plus')} Maand invullen</button>`);
    const monthName = fmtMonth(mk, {month: 'long'});
    const head = HQ.head({
      title: "'t Speelkot",
      sub: c.live ? `Webshop${d.url ? ' ' + esc(d.url.replace(/^https:\/\//, '')) : ''} · ${num(d.products)} actieve producten · live uit Shopify`
        : `Webshop en evenementen · ${sh.lastImport ? 'cijfers uit je import van ' + esc(fmtD(sh.lastImport)) : 'vul je cijfers in of importeer een Shopify-export'}`,
      acts,
      kpis: [
        {v: eur(c.monthSales, 0), l: `omzet ${esc(monthName)}`, s: c.target ? `doel ${eur(c.target, 0)} · ${HQ.pct(c.monthSales, c.target)}%` : ''},
        {v: num(c.openCount), l: 'te versturen', s: c.openOld ? `${c.openOld} wacht al langer dan 2 dagen` : '', cls: c.openOld ? 'late' : ''},
        {v: eur(c.ytd.sales, 0), l: `omzet ${mk.slice(0, 4)}`, s: `${num(c.ytd.orders)} bestellingen`},
        {v: eur(c.ytd.aov, 2), l: 'gemiddelde bestelling'},
        {v: eur(c.prevSales, 0), l: `vorige maand`, s: esc(fmtMonth(addMonths(mk, -1), {month: 'long'}))}
      ]
    });

    const last12 = [...Array(12)].map((_, i) => addMonths(mk, i - 11));
    const rows = last12.map(m => { const x = c.months.find(y => y.m === m); return {k: m, label: fmtMonth(m, {month: 'short'}).replace('.', ''), title: fmtMonth(m), v: x ? x.sales : 0}; });
    const best = rows.reduce((a, b) => (b.v > a.v ? b : a), rows[0]);
    const anyData = rows.some(r => r.v > 0);

    const orderRow = (o, act) => {
      const pay = o.fin && PAY[o.fin] ? ' · ' + esc(PAY[o.fin]) : '';
      if (act) {   /* smalle kolom: nummer en inhoud samen, compacte vinkknop */
        const age = HQ.u.diffDays(o.date, T);
        return `<li class="row r2"><span class="t" style="font-weight:500"><span class="tag">${esc(o.name)}</span> ${esc(items(o))}
          <span class="m" style="display:block">${esc(fmtD(o.date))}${age > 2 ? ` · <b class="late-txt">wacht al ${age} dagen</b>` : ''}${pay}</span></span>
          <span class="num">${eur(o.total)}</span>${c.live ? '' : `<button class="btn sm ic" data-ship="${esc(o.id)}" title="Markeer als verstuurd" aria-label="${esc(o.name)} markeren als verstuurd">${HQ.icon('check')}</button>`}</li>`;
      }
      return `<li class="row"><span class="tag">${esc(o.name)}</span><span class="t" style="font-weight:500">${esc(items(o)) || '&nbsp;'}<span class="m" style="display:block">${esc(fmtD(o.date))} · ${esc(ST[o.status] || o.status)}${pay}</span></span>
      <span class="num">${eur(o.total)}</span></li>`;
    };

    const ceoP = HQ.ceoProjects ? HQ.ceoProjects(p => p.tab === 'speelkot') : null;
    const projects = ceoP
      ? `<ul class="rows">${ceoP.map(p => `<li class="row"><span class="tag">${esc(p.status)}</span><span class="t">${esc(p.title)}<span class="m" style="display:block;font-weight:400">${esc(p.next)}</span></span>${p.drive ? HQ.ext(p.drive, 'Drive') : '<span></span>'}</li>`).join('')}</ul>`
      : (sh.projects.length ? `<ul class="rows">${sh.projects.map(p => `<li class="row click" data-proj="${esc(p.id)}"><span class="tag">${esc(p.status)}</span><span class="t">${esc(p.title)}${p.note ? `<span class="m" style="display:block;font-weight:400">${esc(p.note)}</span>` : ''}</span>${HQ.when(p.due, p.status === 'Afgerond')}</li>`).join('')}</ul>` : '<p class="empty">Nog geen projecten.</p>');
    const events = sh.events.slice().sort((a, b) => ((a.date || '9') < (b.date || '9') ? -1 : 1));
    const upcoming = events.filter(e => !e.date || e.date >= T), past = events.filter(e => e.date && e.date < T).reverse().slice(0, 3);

    el.innerHTML = head + `<div class="vb"><div class="in">${HQ.sampleNote('shop', c.live ? 'De beurzen en projecten hieronder zijn voorbeelden; je cijfers komen live uit Shopify.' : 'Dit zijn verzonnen cijfers. Importeer je Shopify-export of vul je maanden in.')}
      ${HQ.liveLine('shop', 'Shopify')}
      <div class="grid">
      <section class="p s8"><div class="p-h"><h2>Omzet per maand</h2><span class="m">${anyData ? `beste maand: ${esc(best.title)} (${eur(best.v, 0)})` : ''}</span></div>
        ${anyData ? '<div class="fig" data-fig></div>' : '<p class="empty">Nog geen cijfers. Importeer een Shopify-export of vul een maand in.</p>'}
        ${c.target ? `<div class="brows" style="margin-top:12px"><span class="bl">Doel ${esc(monthName)}</span>${HQ.meter(c.monthSales, c.target, true)}<span class="bv">${eur(c.monthSales, 0)} / ${eur(c.target, 0)}</span></div>` : ''}
        <p class="note" style="margin-top:8px">${c.live ? 'Bron: Shopify, live. Kassaverkoop zit mee in de omzet.' : 'Bron: je import of manuele invoer.'} <button class="btn ghost sm" data-act="target">Doel aanpassen</button></p></section>
      <section class="p s4"><div class="p-h"><h2>Te versturen</h2><span class="m">${c.openCount ? c.openCount : ''}</span>${c.live ? '' : `<button class="btn ghost sm" data-act="order">${HQ.icon('plus')}</button>`}</div>
        ${c.open.length ? `<ul class="rows">${c.open.map(o => orderRow(o, true)).join('')}</ul>` : '<p class="empty">Niets te versturen.</p>'}</section>
      <section class="p s6"><div class="p-h"><h2>Laatste bestellingen</h2></div>
        ${c.recent.length ? `<ul class="rows">${c.recent.map(o => orderRow(o, false)).join('')}</ul>` : '<p class="empty">Nog geen bestellingen.</p>'}</section>
      <section class="p s6"><div class="p-h"><h2>Topproducten</h2><span class="m">laatste 90 dagen</span></div>
        ${c.top.length ? `<table class="t"><thead><tr><th>Product</th><th class="num">Stuks</th><th class="num">Omzet</th></tr></thead><tbody>${c.top.map(p => `<tr><td>${esc(p.title)}</td><td class="num">${num(p.qty)}</td><td class="num">${eur(p.sales)}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">Nog geen verkopen in deze periode.</p>'}</section>
      <section class="p s6"><div class="p-h"><h2>Projecten</h2>${ceoP ? HQ.ext(HQ.ceoUrl(), 'CEO Register') : `<button class="btn ghost sm" data-act="proj">${HQ.icon('plus')} Project</button>`}</div>${projects}</section>
      <section class="p s6"><div class="p-h"><h2>Beurzen en evenementen</h2><button class="btn ghost sm" data-act="event">${HQ.icon('plus')} Evenement</button></div>
        ${upcoming.length ? `<ul class="rows">${upcoming.map(e => `<li class="row click" data-ev="${esc(e.id)}"><span class="dot" style="color:var(--acc)"></span><span class="t">${esc(e.title)}<span class="m" style="display:block;font-weight:400">${esc([e.place, e.note].filter(Boolean).join(' · '))}</span></span><span class="when">${e.date ? esc(HQ.rel(e.date)) : 'datum?'}</span></li>`).join('')}</ul>` : '<p class="empty">Geen komende evenementen.</p>'}
        ${past.length ? `<p class="grp">Voorbij</p><ul class="rows">${past.map(e => `<li class="row done click" data-ev="${esc(e.id)}"><span class="dot" style="color:var(--mute)"></span><span class="t">${esc(e.title)}</span><span class="when">${esc(fmtD(e.date))}</span></li>`).join('')}</ul>` : ''}</section>
      ${c.live ? '' : `<section class="p s12"><div class="p-h"><h2>Maandcijfers</h2><span class="m">${sh.months.length} maanden</span><button class="btn ghost sm" data-act="month2">${HQ.icon('plus')} Maand</button></div>
        <p class="note">Tip: in Shopify ga je naar Bestellingen, Exporteren, kies een periode en CSV. Importeer dat bestand hier: omzet per maand, open bestellingen en topproducten worden dan berekend. In de Claude-versie komen je cijfers live uit Shopify.</p>
        ${sh.months.length ? `<div class="scroll" style="margin-top:10px"><table class="t"><thead><tr><th>Maand</th><th class="num">Omzet</th><th class="num">Bestellingen</th><th></th></tr></thead><tbody>${sh.months.slice().reverse().map(m => `<tr><td>${esc(fmtMonth(m.m))}</td><td class="num">${eur(m.sales)}</td><td class="num">${num(m.orders)}</td><td class="num"><button class="btn ghost sm" data-month="${esc(m.m)}">Aanpassen</button></td></tr>`).join('')}</tbody></table></div>` : ''}</section>`}
    </div></div></div>`;

    const $ = s => el.querySelector(s);
    const fig = $('[data-fig]');
    if (fig) HQ.bars(fig, rows, {fmt: v => eur(v, 0), hiKey: mk});
    const on = (sel, fn) => { const b = $(sel); if (b) b.onclick = fn; };
    on('[data-act=csv]', () => HQ.pickFile('.csv,text/csv', text => {
      try { const n = importCSV(text); HQ.toast(`${n} bestellingen ingelezen.`); } catch (e) { HQ.toast(e.message); }
    }));
    on('[data-act=month]', () => monthDialog(null));
    on('[data-act=month2]', () => monthDialog(null));
    on('[data-act=order]', () => orderDialog(null));
    on('[data-act=proj]', () => projectDialog(null));
    on('[data-act=event]', () => eventDialog(null));
    on('[data-act=target]', () => HQ.editDialog({title: 'Maanddoel', fields: [{name: 'target', label: 'Omzetdoel per maand (€)', type: 'number', step: '1'}], values: {target: sh.target},
      onSave: v => HQ.mutate('shop', d => { d.target = +v.target || 0; })}));
    el.querySelectorAll('[data-month]').forEach(b => b.onclick = () => monthDialog(sh.months.find(m => m.m === b.dataset.month)));
    el.querySelectorAll('[data-ev]').forEach(r => r.onclick = () => eventDialog(sh.events.find(e => e.id === r.dataset.ev)));
    el.querySelectorAll('[data-proj]').forEach(r => r.onclick = () => projectDialog(sh.projects.find(p => p.id === r.dataset.proj)));
    el.querySelectorAll('[data-ship]').forEach(b => b.onclick = () => HQ.mutate('shop', d => { const o = d.orders.find(x => x.id === b.dataset.ship); o.status = o.status === 'open' ? 'klaar' : 'open'; }));
  }
});
})();
