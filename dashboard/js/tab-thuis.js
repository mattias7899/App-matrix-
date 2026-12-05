/* Tabblad Thuis: budget per maand, weekmenu met boodschappenlijst, en leuke activiteiten. */
(() => {
'use strict';
const HQ = window.HQ;
const {esc, uid, today, addDays, parseD, ymd, fmtD, fmtMonth, monthKey, addMonths, eur, num, sum, norm} = HQ.u;
HQ.calc = HQ.calc || {};
HQ.opener = HQ.opener || {};
let viewMonth = monthKey(), weekStart = null, rq = '', actCat = '', actCost = '', actSeason = false, showDoneAct = false, showAllAct = false;

const monday = d => { const x = parseD(d); const wd = (x.getDay() + 6) % 7; x.setDate(x.getDate() - wd); return ymd(x); };
const H = () => HQ.S.home;
const catOf = id => H().categories.find(c => c.id === id) || {id, name: id || 'Overig', color: '#6c7078', limit: 0, type: 'uit'};
const recipe = id => H().recipes.find(r => r.id === id);
const scale = cost => (+cost || 0) * (Math.max(1, +H().persons || 2) / 2);

function month(mk) {
  const h = H();
  const tx = h.tx.filter(t => (t.date || '').startsWith(mk));
  const income = sum(tx.filter(t => t.type === 'in'), t => t.amount);
  const spent = sum(tx.filter(t => t.type !== 'in'), t => t.amount);
  const fixed = sum(h.fixed, f => f.amount);
  return {tx, income, spent, fixed, left: income - fixed - spent};
}
HQ.calc.home = function () {
  const m = month(monthKey());
  const p = H().plan[today()];
  return Object.assign(m, {spentAll: m.spent + m.fixed, tonight: p && p.r ? recipe(p.r) : (p && p.note ? {name: p.note} : null), spent: m.spent + m.fixed});
};

/* ---------- dialogen ---------- */
function txDialog(t) {
  const h = H();
  HQ.editDialog({
    title: t ? 'Transactie' : 'Nieuwe transactie',
    fields: [{name: 'date', label: 'Datum', type: 'date', req: true}, {name: 'amount', label: 'Bedrag (€)', type: 'number', step: '0.01', req: true},
      {name: 'desc', label: 'Omschrijving', full: true}, {name: 'cat', label: 'Categorie', type: 'select', options: h.categories.map(c => ({v: c.id, l: (c.type === 'in' ? 'Inkomen: ' : '') + c.name}))}],
    values: t || {date: today()},
    onSave: v => HQ.mutate('home', d => {
      v.amount = Math.abs(+v.amount || 0); v.type = catOf(v.cat).type === 'in' ? 'in' : 'uit';
      if (t) Object.assign(d.tx.find(x => x.id === t.id), v); else d.tx.push(Object.assign({id: uid('x')}, v));
    }),
    onDelete: t ? () => HQ.removeWithUndo('home', d => d.tx, t.id, 'Transactie') : null
  });
}
function fixedDialog(f) {
  const h = H();
  HQ.editDialog({
    title: f ? f.name : 'Nieuwe vaste kost',
    fields: [{name: 'name', label: 'Naam', req: true}, {name: 'amount', label: 'Bedrag per maand (€)', type: 'number', step: '0.01', req: true},
      {name: 'cat', label: 'Categorie', type: 'select', options: h.categories.filter(c => c.type !== 'in').map(c => ({v: c.id, l: c.name}))}, {name: 'day', label: 'Dag van de maand', type: 'number', step: '1', min: 1, max: 31}],
    values: f || {day: 1, cat: 'wonen'},
    onSave: v => HQ.mutate('home', d => { v.amount = +v.amount || 0; v.day = +v.day || 1; if (f) Object.assign(d.fixed.find(x => x.id === f.id), v); else d.fixed.push(Object.assign({id: uid('f')}, v)); }),
    onDelete: f ? () => HQ.removeWithUndo('home', d => d.fixed, f.id, 'Vaste kost') : null
  });
}
function goalDialog(g) {
  HQ.editDialog({
    title: g ? g.name : 'Nieuw spaardoel',
    fields: [{name: 'name', label: 'Doel', req: true, full: true}, {name: 'target', label: 'Doelbedrag (€)', type: 'number', step: '1', req: true},
      {name: 'saved', label: 'Al gespaard (€)', type: 'number', step: '0.01'}, {name: 'date', label: 'Tegen', type: 'date'}],
    values: g || {saved: 0},
    onSave: v => HQ.mutate('home', d => { v.target = +v.target || 0; v.saved = +v.saved || 0; if (g) Object.assign(d.goals.find(x => x.id === g.id), v); else d.goals.push(Object.assign({id: uid('g')}, v)); }),
    onDelete: g ? () => HQ.removeWithUndo('home', d => d.goals, g.id, 'Spaardoel') : null
  });
}
function catDialog(c) {
  HQ.editDialog({
    title: c ? c.name : 'Nieuwe categorie',
    fields: [{name: 'name', label: 'Naam', req: true}, {name: 'limit', label: 'Budget per maand (€, 0 = geen)', type: 'number', step: '1'},
      {name: 'type', label: 'Soort', type: 'select', options: [{v: 'uit', l: 'Uitgave'}, {v: 'in', l: 'Inkomen'}]},
      {name: 'color', label: 'Kleur', type: 'select', options: HQ.COLORS.map((x, i) => ({v: x, l: ['Vermiljoen', 'Honing', 'Groen', 'Teal', 'Kobalt', 'Magenta', 'Paars', 'Grijs'][i]}))}],
    values: c || {type: 'uit', limit: 0, color: HQ.COLORS[4]},
    onSave: v => HQ.mutate('home', d => { v.limit = +v.limit || 0; if (c) Object.assign(d.categories.find(x => x.id === c.id), v); else d.categories.push(Object.assign({id: uid('cat')}, v)); }),
    onDelete: c ? async () => {
      const used = H().tx.some(t => t.cat === c.id) || H().fixed.some(f => f.cat === c.id);
      if (used && !(await HQ.confirm('Deze categorie is in gebruik. Transacties blijven bestaan maar tonen dan "Overig".', {ok: 'Verwijderen', danger: true}))) return;
      HQ.mutate('home', d => { d.categories = d.categories.filter(x => x.id !== c.id); });
    } : null
  });
}
function recipeDialog(r) {
  HQ.editDialog({
    title: r ? r.name : 'Nieuw recept', wide: true,
    fields: [{name: 'name', label: 'Gerecht', req: true, full: true}, {name: 'cost', label: 'Kost voor 2 personen (€, schatting)', type: 'number', step: '0.1'},
      {name: 'time', label: 'Bereidingstijd (min)', type: 'number', step: '5'}, {name: 'tags', label: 'Tags (komma ertussen)', full: true, ph: 'veggie, snel, kindvriendelijk'},
      {name: 'ing', label: 'Ingrediënten (één per regel, bv. 300 g gehakt)', type: 'textarea', rows: 7}, {name: 'note', label: 'Notitie of link', type: 'textarea', rows: 2}],
    values: r ? Object.assign({}, r, {tags: (r.tags || []).join(', '), ing: (r.ing || []).join('\n')}) : {},
    onSave: v => HQ.mutate('home', d => {
      v.tags = String(v.tags || '').split(',').map(s => s.trim()).filter(Boolean);
      v.ing = String(v.ing || '').split('\n').map(s => s.trim()).filter(Boolean);
      v.cost = +v.cost || 0; v.time = +v.time || 0;
      if (r) Object.assign(d.recipes.find(x => x.id === r.id), v); else d.recipes.push(Object.assign({id: uid('r')}, v));
    }),
    onDelete: r ? () => HQ.removeWithUndo('home', d => d.recipes, r.id, 'Recept') : null
  });
}
function pickRecipe(date) {
  const list = H().recipes.slice().sort((a, b) => a.name.localeCompare(b.name, 'nl'));
  const m = HQ.modal({title: 'Wat eten we op ' + fmtD(date, {weekday: 'long', day: 'numeric', month: 'long'}) + '?', wide: true,
    body: `<label class="search" style="max-width:none;margin-bottom:10px">${HQ.icon('search')}<input type="search" data-rq placeholder="Zoek een gerecht of tag" aria-label="Zoek een gerecht"></label>
      <ul class="rows" data-rl></ul>
      <label class="fl" style="margin-top:12px">Of typ zelf iets (bv. uit eten, bij oma)<input data-free placeholder="Vrije invoer"></label>`,
    foot: `<button class="btn" data-close>Annuleren</button><button class="btn pri" data-freeok>Bewaar vrije invoer</button>`});
  const draw = () => {
    const nq = norm(m.$('[data-rq]').value);
    m.$('[data-rl]').innerHTML = list.filter(r => !nq || norm(r.name + ' ' + (r.tags || []).join(' ')).includes(nq))
      .map(r => `<li class="row click" data-pick="${esc(r.id)}"><span class="dot" style="color:var(--acc)"></span><span class="t">${esc(r.name)}<span class="m" style="display:block;font-weight:400">${esc((r.tags || []).join(', '))}</span></span><span class="when">± ${eur(scale(r.cost))} · ${num(r.time)} min</span></li>`).join('') || '<li class="empty">Niets gevonden.</li>';
  };
  draw();
  m.$('[data-rq]').oninput = draw;
  m.$('[data-rl]').onclick = e => { const li = e.target.closest('[data-pick]'); if (!li) return; HQ.mutate('home', d => { d.plan[date] = {r: li.dataset.pick, note: ''}; }); m.close(); };
  m.$('[data-freeok]').onclick = () => { const v = m.$('[data-free]').value.trim(); if (!v) return; HQ.mutate('home', d => { d.plan[date] = {r: '', note: v}; }); m.close(); };
}
function actDialog(a) {
  HQ.editDialog({
    title: a ? a.title : 'Nieuwe activiteit',
    fields: [{name: 'title', label: 'Activiteit', req: true, full: true}, {name: 'cat', label: 'Soort', type: 'select', options: HQ.ACT_CATS.map(c => ({v: c.id, l: c.l}))},
      {name: 'cost', label: 'Kost', type: 'select', options: HQ.COSTS.map((l, i) => ({v: i, l}))}, {name: 'season', label: 'Seizoen', type: 'select', options: HQ.SEASONS.map(s => ({v: s.id, l: s.l}))},
      {name: 'dur', label: 'Duur', ph: '2 uur, halve dag, avond'}, {name: 'place', label: 'Waar'}, {name: 'date', label: 'Gepland op', type: 'date'},
      {name: 'done', label: 'Gedaan', type: 'checkbox'}, {name: 'notes', label: 'Notities', type: 'textarea', rows: 2}],
    values: a || {cat: 'buiten', cost: 0, season: ''},
    onSave: v => HQ.mutate('home', d => { v.cost = +v.cost || 0; if (a) Object.assign(d.activities.find(x => x.id === a.id), v); else d.activities.push(Object.assign({id: uid('a'), fav: false}, v)); }),
    onDelete: a ? () => HQ.removeWithUndo('home', d => d.activities, a.id, 'Activiteit') : null
  });
}
HQ.opener.thuis = id => { const a = H().activities.find(x => x.id === id); if (a) actDialog(a); };

/* boodschappenlijst uit het weekmenu */
const UNIT = /^((?:\d+[.,]?\d*|½|¼|een|1\/2)\s*(?:kg|g|gr|ml|cl|l|el|tl|stuks?|blik(?:ken|je)?|pak(?:je|jes|ken)?|teen(?:tjes)?|bol(?:len)?|zak(?:je)?|bos(?:je)?|plak(?:ken)?|potje|pot|fles|krop|rol|scheut|snuf|stronken?|sneden?|stukken)?\.?)\s+(.+)$/i;
/* hoeveelheden optellen: 300 g + 400 g wordt 700 g, 1 ui + 2 uien wordt 3 uien */
const BASE = {g: ['g', 1], gr: ['g', 1], kg: ['g', 1000], ml: ['ml', 1], cl: ['ml', 10], l: ['ml', 1000]};
const SING = {stuks: 'stuk', stukken: 'stuk', blikken: 'blik', blikjes: 'blikje', pakken: 'pak', pakjes: 'pakje', teentjes: 'teen', bollen: 'bol', plakken: 'plak', sneden: 'snede', stronken: 'stronk'};
const PLUR = {stuk: 'stuks', blik: 'blikken', blikje: 'blikjes', pak: 'pakken', pakje: 'pakjes', teen: 'teentjes', bol: 'bollen', plak: 'plakken', snede: 'sneden', stronk: 'stronken',
  zak: 'zakken', zakje: 'zakjes', bos: 'bossen', bosje: 'bosjes', pot: 'potten', potje: 'potjes', fles: 'flessen', krop: 'kroppen', rol: 'rollen'};
const nl1 = n => String(Math.round(n * 10) / 10).replace('.', ',');
function addQty(list, f) {
  const by = new Map(), rest = [];
  list.forEach(q => {
    const m = /^(\d+(?:[.,]\d+)?|½|¼|een|1\/2)\s*([a-z]*)\.?$/i.exec(q);
    if (!m) { rest.push(q); return; }
    let n = {'½': 0.5, '1/2': 0.5, '¼': 0.25, een: 1}[m[1].toLowerCase()] || parseFloat(m[1].replace(',', '.'));
    let u = m[2].toLowerCase();
    if (BASE[u]) { n *= BASE[u][1]; u = BASE[u][0]; } else u = SING[u] || u;
    by.set(u, (by.get(u) || 0) + n * f);
  });
  return [...by].map(([u, n]) => {
    if (u === 'g' || u === 'ml') return n >= 1000 ? nl1(n / 1000) + (u === 'g' ? ' kg' : ' l') : (n >= 100 ? Math.round(n / 10) * 10 : Math.round(n)) + ' ' + u;
    if (['el', 'tl', 'scheut', 'snuf'].includes(u)) return nl1(Math.max(0.5, Math.round(n * 2) / 2)) + ' ' + u;
    const c = Math.ceil(n - 1e-9);
    return c + (u ? ' ' + (c > 1 && PLUR[u] ? PLUR[u] : u) : '');
  }).concat(rest).join(' + ');
}
const ingKey = n => norm(n).replace(/eren$/, '').replace(/(en|'s|s)$/, '');
function shoppingFromWeek(ws) {
  const h = H(), agg = new Map(), f = Math.max(1, +h.persons || 2) / 2;   /* recepten zijn voor 2 personen */
  for (let i = 0; i < 7; i++) {
    const p = h.plan[addDays(ws, i)];
    const r = p && p.r && recipe(p.r);
    if (!r) continue;
    (r.ing || []).forEach(line => {
      const m = UNIT.exec(line.trim());
      const name = (m ? m[2] : line).trim(), qty = m ? m[1].trim() : '';
      const k = ingKey(name);
      const e = agg.get(k) || {name, q: []};
      if (name.length > e.name.length) e.name = name;   /* meervoud wint: 1 ui + 2 uien */
      if (qty) e.q.push(qty);
      agg.set(k, e);
    });
  }
  return [...agg.values()].map(e => ({text: e.name, qty: addQty(e.q, f)}));
}

HQ.view('thuis', {
  docs: ['home', 'settings'],
  render(el) {
    const h = H(), T = today(), mk = monthKey();
    if (!weekStart) weekStart = monday(T);
    const m = month(viewMonth), cur = month(mk);
    const budgetTotal = sum(h.categories.filter(c => c.type !== 'in'), c => c.limit);
    const weekDays = [...Array(7)].map((_, i) => addDays(weekStart, i));
    const weekCost = sum(weekDays, d => { const p = h.plan[d]; const r = p && p.r && recipe(p.r); return r ? scale(r.cost) : 0; });
    const savedAll = sum(h.goals, g => g.saved), targetAll = sum(h.goals, g => g.target);
    const head = HQ.head({
      title: `${eur(cur.left, 0)} over in ${esc(fmtMonth(mk, {month: 'long'}))}`,
      sub: cur.income ? 'Inkomen min vaste kosten en uitgaven van deze maand.' : 'Nog geen inkomen ingegeven deze maand: voeg je loon toe voor een juist beeld.',
      acts: `<button class="btn" data-jump="menu">Weekmenu</button><button class="btn" data-jump="act">Activiteiten</button><button class="btn pri" data-act="tx">${HQ.icon('plus')} Uitgave of inkomen</button>`,
      kpis: [{v: eur(cur.spent, 0), l: 'uitgegeven (variabel)', s: budgetTotal ? `budget ${eur(budgetTotal, 0)}` : '', cls: budgetTotal && cur.spent > budgetTotal ? 'late' : ''},
        {v: eur(cur.fixed, 0), l: 'vaste kosten per maand'},
        {v: eur(weekCost, 0), l: 'weekmenu (schatting)', s: `budget ${eur(h.foodBudget, 0)} per week`, cls: weekCost > h.foodBudget ? 'late' : ''},
        {v: targetAll ? HQ.pct(savedAll, targetAll) + '%' : '–', l: 'van je spaardoelen', s: targetAll ? `${eur(savedAll, 0)} van ${eur(targetAll, 0)}` : ''}]
    });

    /* budget */
    const cats = h.categories.filter(c => c.type !== 'in');
    const fixedBy = id => sum(h.fixed.filter(f => f.cat === id), f => f.amount);
    const spentBy = id => sum(m.tx.filter(t => t.type !== 'in' && t.cat === id), t => t.amount);
    const catRows = cats.map(c => ({c, s: spentBy(c.id), f: fixedBy(c.id)})).filter(x => x.c.limit || x.s || x.f);
    const txs = m.tx.slice().sort((a, b) => (a.date < b.date ? 1 : -1));
    const budget = `<section class="p s7"><div class="p-h"><h2>Budget</h2>
        <button class="btn ghost ic sm" data-mon="-1" aria-label="Vorige maand">${HQ.icon('left')}</button><b style="min-width:120px;text-align:center">${esc(fmtMonth(viewMonth))}</b><button class="btn ghost ic sm" data-mon="1" aria-label="Volgende maand">${HQ.icon('right')}</button>
        <button class="btn ghost sm" data-act="cats">Categorieën</button></div>
      <div class="brows" style="grid-template-columns:repeat(4,max-content);gap:2px 22px;margin-bottom:14px">
        <span class="note">Inkomen</span><span class="note">Vaste kosten</span><span class="note">Uitgaven</span><span class="note">Over</span>
        <b class="num" style="text-align:left">${eur(m.income, 0)}</b><b class="num" style="text-align:left">${eur(m.fixed, 0)}</b><b class="num" style="text-align:left">${eur(m.spent, 0)}</b><b class="num ${m.left < 0 ? 'late' : 'ok'}" style="text-align:left">${eur(m.left, 0)}</b></div>
      ${catRows.length ? `<div class="brows">${catRows.map(({c, s, f}) => `<button type="button" class="bl" data-cat="${esc(c.id)}" style="background:none;border:0;padding:0;text-align:left;cursor:pointer;color:inherit;font:inherit;font-weight:600"><i class="dot" style="color:${esc(c.color)};margin-right:6px"></i>${esc(c.name)}</button>
        ${c.limit ? HQ.meter(s, c.limit) : (f ? '<span class="note">vaste kost</span>' : '<span></span>')}<span class="bv">${eur(s + f, 0)}${c.limit ? ` / ${eur(c.limit, 0)}` : ''}</span>`).join('')}</div>` : '<p class="empty">Nog geen uitgaven deze maand.</p>'}
      <form class="tx-form" data-txf style="margin-top:16px">
        <label class="fl">Datum<input type="date" name="date" value="${viewMonth === mk ? T : viewMonth + '-01'}" required></label>
        <label class="fl wide">Omschrijving<input name="desc" placeholder="Supermarkt, tanken…"></label>
        <label class="fl">Categorie<select name="cat">${h.categories.map(c => `<option value="${esc(c.id)}">${c.type === 'in' ? 'Inkomen: ' : ''}${esc(c.name)}</option>`).join('')}</select></label>
        <label class="fl">Bedrag<input type="number" name="amount" step="0.01" min="0" inputmode="decimal" placeholder="0,00" required></label>
        <button class="btn pri" aria-label="Transactie toevoegen">${HQ.icon('plus')}</button></form>
      ${txs.length ? `<div class="scroll" style="margin-top:12px"><table class="t"><thead><tr><th>Datum</th><th>Omschrijving</th><th>Categorie</th><th class="num">Bedrag</th></tr></thead><tbody>
        ${txs.map(t => `<tr data-tx="${esc(t.id)}" style="cursor:pointer"><td class="nowrap">${esc(fmtD(t.date))}</td><td>${esc(t.desc || '')}</td><td>${esc(catOf(t.cat).name)}</td><td class="num ${t.type === 'in' ? 'ok' : ''}">${t.type === 'in' ? '+' : '−'}${eur(t.amount)}</td></tr>`).join('')}</tbody></table></div>` : ''}</section>`;
    const side = `<section class="p s5"><div class="p-h"><h2>Vaste kosten</h2><span class="m">${eur(sum(h.fixed, f => f.amount), 0)} per maand</span><button class="btn ghost sm" data-act="fixed">${HQ.icon('plus')}</button></div>
        ${h.fixed.length ? `<ul class="rows">${h.fixed.slice().sort((a, b) => a.day - b.day).map(f => `<li class="row click" data-fixed="${esc(f.id)}"><span class="tag">${num(f.day)}e</span><span class="t">${esc(f.name)}<span class="m" style="display:block;font-weight:400">${esc(catOf(f.cat).name)}</span></span><span class="num">${eur(f.amount)}</span></li>`).join('')}</ul>` : '<p class="empty">Nog geen vaste kosten.</p>'}
      <div class="p-h" style="margin-top:18px"><h2>Spaardoelen</h2><button class="btn ghost sm" data-act="goal">${HQ.icon('plus')}</button></div>
        ${h.goals.length ? h.goals.map(g => `<div style="margin-bottom:12px"><div class="brows" style="grid-template-columns:minmax(0,1fr) max-content"><button type="button" class="bl" data-goal="${esc(g.id)}" style="background:none;border:0;padding:0;text-align:left;cursor:pointer;color:inherit;font:inherit;font-weight:600">${esc(g.name)}</button><span class="bv">${eur(g.saved, 0)} / ${eur(g.target, 0)}${g.date ? ' · ' + esc(fmtD(g.date, {month: 'short', year: 'numeric'})) : ''}</span></div>
          ${HQ.meter(g.saved, g.target, true)}<div class="bar" style="margin:6px 0 0"><button class="btn sm" data-dep="${esc(g.id)}">+ Storting</button></div></div>`).join('') : '<p class="empty">Nog geen spaardoelen.</p>'}</section>`;

    /* weekmenu */
    const menu = `<section class="p s12" id="th-menu"><div class="p-h"><h2>Weekmenu</h2>
        <button class="btn ghost ic sm" data-wk="-7" aria-label="Vorige week">${HQ.icon('left')}</button><b>${esc(fmtD(weekStart))} tot ${esc(fmtD(addDays(weekStart, 6)))}</b><button class="btn ghost ic sm" data-wk="7" aria-label="Volgende week">${HQ.icon('right')}</button>
        <span class="m">± ${eur(weekCost)} voor ${num(h.persons)} personen · budget ${eur(h.foodBudget, 0)}</span>
        <button class="btn sm" data-act="fill">${HQ.icon('dice')} Vul lege dagen</button><button class="btn sm" data-act="shoplist">${HQ.icon('cart')} Boodschappenlijst</button><button class="btn ghost sm" data-act="menuset">Instellingen</button></div>
      ${HQ.meter(weekCost, h.foodBudget)}
      <div class="menu" style="margin-top:14px">${weekDays.map(d => {
        const p = h.plan[d], r = p && p.r && recipe(p.r);
        return `<div class="mday${d === T ? ' today' : ''}"><h3>${esc(fmtD(d, {weekday: 'long', day: 'numeric'}))}</h3>
          <span class="t">${r ? esc(r.name) : p && p.note ? esc(p.note) : '<span class="note">Nog niets gepland</span>'}</span>
          ${r ? `<span class="m">± ${eur(scale(r.cost))} · ${num(r.time)} min</span>` : ''}
          <div class="acts"><button class="btn sm" data-pick="${d}">Kies</button><button class="btn ghost ic sm" data-roll="${d}" aria-label="Willekeurig gerecht">${HQ.icon('dice')}</button>${p ? `<button class="btn ghost ic sm" data-clear="${d}" aria-label="Wissen">${HQ.icon('x')}</button>` : ''}</div></div>`;
      }).join('')}</div></section>
      <section class="p s6"><div class="p-h"><h2>Boodschappenlijst</h2><span class="m">${h.shopping.filter(s => !s.done).length} te halen</span>
        ${h.shopping.length ? `<button class="btn ghost sm" data-act="copyshop">${HQ.icon('copy')} Kopieer</button><button class="btn ghost sm" data-act="clrshop">Wis afgevinkt</button>` : ''}</div>
        <form class="qadd" data-shf><input name="t" placeholder="Iets toevoegen" aria-label="Boodschap toevoegen"><button class="btn">Toevoegen</button></form>
        ${h.shopping.length ? `<ul class="rows shop">${h.shopping.map(s => `<li class="${s.done ? 'done' : ''}"><input type="checkbox" data-sh="${esc(s.id)}" ${s.done ? 'checked' : ''} aria-label="Afvinken"><span>${esc(s.text)}</span>${s.qty ? `<span class="q">${esc(s.qty)}</span>` : ''}<button class="btn ghost ic sm" data-shdel="${esc(s.id)}" aria-label="Verwijderen">${HQ.icon('x')}</button></li>`).join('')}</ul>` : '<p class="empty">Leeg. Maak er een vanuit je weekmenu.</p>'}</section>
      <section class="p s6"><div class="p-h"><h2>Recepten</h2><span class="m">${h.recipes.length}</span><button class="btn ghost sm" data-act="recipe">${HQ.icon('plus')} Recept</button></div>
        <label class="search" style="max-width:none;margin-bottom:8px">${HQ.icon('search')}<input type="search" data-rq value="${esc(rq)}" placeholder="Zoek op naam of tag" aria-label="Zoek recept"></label>
        <ul class="rows" style="max-height:340px;overflow:auto">${h.recipes.filter(r => !rq || norm(r.name + ' ' + (r.tags || []).join(' ')).includes(norm(rq))).sort((a, b) => a.name.localeCompare(b.name, 'nl')).map(r => `<li class="row click" data-rec="${esc(r.id)}"><span class="dot" style="color:var(--acc)"></span><span class="t">${esc(r.name)}<span class="m" style="display:block;font-weight:400">${esc((r.tags || []).join(', '))}</span></span><span class="when">± ${eur(scale(r.cost))}</span></li>`).join('')}</ul>
        <p class="note" style="margin-top:6px">Kosten zijn schattingen voor ${num(h.persons)} personen.</p></section>`;

    /* activiteiten */
    const season = HQ.season();
    const acts = h.activities.filter(a => (showDoneAct || !a.done) && (!actCat || a.cat === actCat) && (actCost === '' || (+a.cost || 0) <= +actCost) && (!actSeason || !a.season || a.season === season))
      .sort((a, b) => (b.fav - a.fav) || ((a.date || '9') < (b.date || '9') ? -1 : 1));
    const planned = h.activities.filter(a => a.date && !a.done && a.date >= T).sort((a, b) => (a.date < b.date ? -1 : 1));
    const actHtml = `<section class="s12" id="th-act"><div class="p-h"><h2>Leuke activiteiten</h2><span class="m">${planned.length ? `${planned.length} gepland` : ''}</span>
        <button class="btn sm" data-act="surprise">${HQ.icon('shuffle')} Verras me</button><button class="btn sm" data-act="newact">${HQ.icon('plus')} Activiteit</button></div>
      <div class="bar"><div class="chips" role="group" aria-label="Soort"><button class="chip${!actCat ? ' on' : ''}" data-ac="" aria-pressed="${!actCat}">Alles</button>${HQ.ACT_CATS.map(c => `<button class="chip${actCat === c.id ? ' on' : ''}" data-ac="${c.id}" aria-pressed="${actCat === c.id}">${esc(c.l)}</button>`).join('')}</div>
        <select data-cost aria-label="Maximale kost" style="width:auto"><option value="">Elke prijs</option>${HQ.COSTS.map((l, i) => `<option value="${i}"${actCost === String(i) ? ' selected' : ''}>${i ? 'Tot ' + l : 'Gratis'}</option>`).join('')}</select>
        <label class="note" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-season${actSeason ? ' checked' : ''}> Past bij de ${esc(season)}</label>
        <label class="note" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-showdone${showDoneAct ? ' checked' : ''}> Toon gedane</label></div>
      ${planned.length ? `<div class="p" style="margin-bottom:14px"><div class="p-h"><h2>Gepland</h2></div><ul class="rows">${planned.map(a => `<li class="row click" data-actrow="${esc(a.id)}"><span class="dot" style="color:var(--acc)"></span><span class="t">${esc(a.title)}</span>${HQ.when(a.date)}</li>`).join('')}</ul></div>` : ''}
      <div class="tiles">${acts.slice(0, showAllAct ? acts.length : 12).map(a => `<div class="tile" data-tab="thuis"><h3><button type="button" data-actrow="${esc(a.id)}" style="all:unset;cursor:pointer">${esc(a.title)}</button><button type="button" class="btn ghost ic sm" data-fav="${esc(a.id)}" aria-pressed="${!!a.fav}" aria-label="Favoriet">${a.fav ? '★' : '☆'}</button></h3>
        <span class="m">${esc((HQ.ACT_CATS.find(c => c.id === a.cat) || {l: ''}).l)} · ${esc(HQ.COSTS[+a.cost || 0])}${a.dur ? ' · ' + esc(a.dur) : ''}${a.season ? ' · ' + esc(a.season) : ''}</span>
        ${a.notes ? `<span class="m">${esc(a.notes)}</span>` : ''}
        <div class="bar" style="margin:auto 0 0;padding-top:6px"><button class="btn sm" data-plan="${esc(a.id)}">${HQ.icon('cal')} ${a.date ? esc(fmtD(a.date)) : 'Plan'}</button><button class="btn sm" data-done="${esc(a.id)}">${a.done ? 'Nog eens' : 'Gedaan'}</button></div></div>`).join('') || '<p class="empty">Geen activiteiten voor deze filter.</p>'}</div>
      ${acts.length > 12 ? `<div class="bar" style="margin-top:12px"><button class="btn" data-act="allact">${showAllAct ? 'Toon minder' : `Toon alle ${acts.length}`}</button></div>` : ''}</section>`;

    el.innerHTML = head + `<div class="vb"><div class="in">${HQ.sampleNote('home', 'De transacties, vaste kosten en spaardoelen zijn voorbeelden. Recepten en activiteiten blijven staan als je wist.')}
      <div class="grid">${budget}${side}${menu}${actHtml}</div></div></div>`;

    /* gedrag */
    const $ = s => el.querySelector(s);
    const all = (s, fn) => el.querySelectorAll(s).forEach(fn);
    const rer = () => HQ.renderView('thuis', true);
    all('[data-jump]', b => b.onclick = () => { const t = $(b.dataset.jump === 'menu' ? '#th-menu' : '#th-act'); if (t) t.scrollIntoView({behavior: 'smooth', block: 'start'}); });
    $('[data-act=tx]').onclick = () => txDialog(null);
    all('[data-mon]', b => b.onclick = () => { viewMonth = addMonths(viewMonth, +b.dataset.mon); rer(); });
    $('[data-act=cats]').onclick = () => {
      const mm = HQ.modal({title: 'Categorieën', body: `<ul class="rows">${h.categories.map(c => `<li class="row click" data-ec="${esc(c.id)}"><span class="dot" style="color:${esc(c.color)}"></span><span class="t">${esc(c.name)}</span><span class="when">${c.type === 'in' ? 'inkomen' : c.limit ? eur(c.limit, 0) + '/m' : 'geen budget'}</span></li>`).join('')}</ul>`,
        foot: `<button class="btn" data-close>Sluiten</button><button class="btn pri" data-nc>${HQ.icon('plus')} Categorie</button>`});
      mm.$('.rows').onclick = e => { const li = e.target.closest('[data-ec]'); if (li) { mm.close(); catDialog(catOf(li.dataset.ec)); } };
      mm.$('[data-nc]').onclick = () => { mm.close(); catDialog(null); };
    };
    all('[data-cat]', b => b.onclick = () => catDialog(catOf(b.dataset.cat)));
    $('[data-txf]').onsubmit = e => {
      e.preventDefault();
      const f = e.target, amount = Math.abs(parseFloat(f.amount.value));
      if (!amount) { f.amount.focus(); return; }
      HQ.mutate('home', d => d.tx.push({id: uid('x'), date: f.date.value || T, desc: f.desc.value.trim(), amount, cat: f.cat.value, type: catOf(f.cat.value).type === 'in' ? 'in' : 'uit'}));
      HQ.toast('Bewaard.');
    };
    all('[data-tx]', r => r.onclick = () => txDialog(h.tx.find(t => t.id === r.dataset.tx)));
    $('[data-act=fixed]').onclick = () => fixedDialog(null);
    all('[data-fixed]', r => r.onclick = () => fixedDialog(h.fixed.find(f => f.id === r.dataset.fixed)));
    $('[data-act=goal]').onclick = () => goalDialog(null);
    all('[data-goal]', b => b.onclick = () => goalDialog(h.goals.find(g => g.id === b.dataset.goal)));
    all('[data-dep]', b => b.onclick = () => HQ.editDialog({title: 'Storting', fields: [{name: 'a', label: 'Bedrag (€)', type: 'number', step: '0.01', req: true}],
      onSave: v => HQ.mutate('home', d => { const g = d.goals.find(x => x.id === b.dataset.dep); g.saved = Math.round(((+g.saved || 0) + (+v.a || 0)) * 100) / 100; })}));

    all('[data-wk]', b => b.onclick = () => { weekStart = addDays(weekStart, +b.dataset.wk); rer(); });
    all('[data-pick]', b => b.onclick = () => pickRecipe(b.dataset.pick));
    const used = () => new Set(weekDays.map(d => h.plan[d] && h.plan[d].r).filter(Boolean));
    const randomRecipe = (exclude, maxCost) => {
      let pool = h.recipes.filter(r => r.ing && r.ing.length && !exclude.has(r.id) && (!maxCost || scale(r.cost) <= maxCost));
      if (!pool.length) pool = h.recipes.filter(r => !exclude.has(r.id));
      return pool[Math.floor(Math.random() * pool.length)];
    };
    all('[data-roll]', b => b.onclick = () => { const r = randomRecipe(used()); if (r) HQ.mutate('home', d => { d.plan[b.dataset.roll] = {r: r.id, note: ''}; }); });
    all('[data-clear]', b => b.onclick = () => HQ.mutate('home', d => { delete d.plan[b.dataset.clear]; }));
    $('[data-act=fill]').onclick = () => {
      const ex = used();
      const empty = weekDays.filter(d => !h.plan[d]);
      if (!empty.length) { HQ.toast('Alle dagen zijn al gepland.'); return; }
      const budgetLeft = Math.max(0, h.foodBudget - weekCost);
      const per = empty.length ? budgetLeft / empty.length : 0;
      HQ.mutate('home', d => empty.forEach(day => { const r = randomRecipe(ex, per > 2 ? per * 1.2 : 0); if (r) { ex.add(r.id); d.plan[day] = {r: r.id, note: ''}; } }));
      HQ.toast(`${empty.length} dag(en) ingevuld.`);
    };
    $('[data-act=shoplist]').onclick = () => {
      const items = shoppingFromWeek(weekStart);
      if (!items.length) { HQ.toast('Plan eerst gerechten met ingrediënten.'); return; }
      HQ.mutate('home', d => {
        d.shopping = d.shopping.filter(s => s.src !== 'menu' || s.done);
        items.forEach(i => { if (!d.shopping.some(s => !s.done && norm(s.text) === norm(i.text))) d.shopping.push({id: uid('b'), text: i.text, qty: i.qty, done: false, src: 'menu'}); });
      });
      HQ.toast(`${items.length} ingrediënten op je lijst.`);
    };
    $('[data-act=menuset]').onclick = () => HQ.editDialog({title: 'Weekmenu', fields: [{name: 'persons', label: 'Aantal personen', type: 'number', step: '1', min: 1}, {name: 'foodBudget', label: 'Budget eten per week (€)', type: 'number', step: '1'}],
      values: {persons: h.persons, foodBudget: h.foodBudget}, onSave: v => HQ.mutate('home', d => { d.persons = Math.max(1, +v.persons || 2); d.foodBudget = +v.foodBudget || 0; })});
    $('[data-shf]').onsubmit = e => { e.preventDefault(); const t = e.target.t.value.trim(); if (!t) return; HQ.mutate('home', d => d.shopping.push({id: uid('b'), text: t, qty: '', done: false, src: 'hand'})); };
    all('[data-sh]', cb => cb.onchange = () => HQ.mutate('home', d => { d.shopping.find(s => s.id === cb.dataset.sh).done = cb.checked; }));
    all('[data-shdel]', b => b.onclick = () => HQ.mutate('home', d => { d.shopping = d.shopping.filter(s => s.id !== b.dataset.shdel); }));
    const cs = $('[data-act=copyshop]'); if (cs) cs.onclick = () => HQ.copy(h.shopping.filter(s => !s.done).map(s => '- ' + s.text + (s.qty ? ' (' + s.qty + ')' : '')).join('\n'), 'Lijst gekopieerd.');
    const cl = $('[data-act=clrshop]'); if (cl) cl.onclick = () => HQ.mutate('home', d => { d.shopping = d.shopping.filter(s => !s.done); });
    $('[data-act=recipe]').onclick = () => recipeDialog(null);
    const rqi = $('[data-rq]');
    rqi.oninput = HQ.u.debounce(() => { rq = rqi.value; rer(); const n = el.querySelector('[data-rq]'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250);
    all('[data-rec]', r => r.onclick = () => recipeDialog(h.recipes.find(x => x.id === r.dataset.rec)));

    all('[data-ac]', b => b.onclick = () => { actCat = b.dataset.ac; rer(); });
    $('[data-cost]').onchange = e => { actCost = e.target.value; rer(); };
    $('[data-season]').onchange = e => { actSeason = e.target.checked; rer(); };
    $('[data-showdone]').onchange = e => { showDoneAct = e.target.checked; rer(); };
    $('[data-act=newact]').onclick = () => actDialog(null);
    const aa = $('[data-act=allact]'); if (aa) aa.onclick = () => { showAllAct = !showAllAct; rer(); };
    all('[data-actrow]', b => b.onclick = () => actDialog(h.activities.find(a => a.id === b.dataset.actrow)));
    all('[data-fav]', b => b.onclick = () => HQ.mutate('home', d => { const a = d.activities.find(x => x.id === b.dataset.fav); a.fav = !a.fav; }));
    all('[data-done]', b => b.onclick = () => HQ.mutate('home', d => { const a = d.activities.find(x => x.id === b.dataset.done); a.done = !a.done; if (a.done) a.date = a.date && a.date <= T ? a.date : ''; }));
    all('[data-plan]', b => b.onclick = () => {
      const a = h.activities.find(x => x.id === b.dataset.plan);
      HQ.editDialog({title: 'Plan: ' + a.title, fields: [{name: 'date', label: 'Wanneer', type: 'date'}], values: {date: a.date || addDays(T, (6 - new Date().getDay() + 7) % 7 || 7)},
        onSave: v => HQ.mutate('home', d => { d.activities.find(x => x.id === a.id).date = v.date; })});
    });
    $('[data-act=surprise]').onclick = () => {
      const pool = acts.filter(a => !a.done);
      if (!pool.length) { HQ.toast('Geen activiteiten voor deze filter.'); return; }
      const a = pool[Math.floor(Math.random() * pool.length)];
      const mm = HQ.modal({title: 'Wat dacht je hiervan?', body: `<p class="big" style="font-size:28px;margin:0 0 8px">${esc(a.title)}</p><p class="note">${esc([(HQ.ACT_CATS.find(c => c.id === a.cat) || {l: ''}).l, HQ.COSTS[+a.cost || 0], a.dur].filter(Boolean).join(' · '))}</p>${a.notes ? `<p>${esc(a.notes)}</p>` : ''}`,
        foot: `<button class="btn" data-close>Sluiten</button><button class="btn" data-again>${HQ.icon('shuffle')} Iets anders</button><button class="btn pri" data-planit>${HQ.icon('cal')} Inplannen</button>`});
      mm.$('[data-again]').onclick = () => { mm.close(); $('[data-act=surprise]').click(); };
      mm.$('[data-planit]').onclick = () => { mm.close(); el.querySelector(`[data-plan="${CSS.escape(a.id)}"]`).click(); };
    };
  }
});
})();
