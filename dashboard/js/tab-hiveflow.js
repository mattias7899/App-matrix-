/* Tabblad HiveFlow Media: klanten en leads op een bord zoals Trello, opvolging en maandomzet. */
(() => {
'use strict';
const HQ = window.HQ;
const {esc, uid, today, addDays, eur, num, sum, norm, fmtD} = HQ.u;
HQ.calc = HQ.calc || {};
HQ.opener = HQ.opener || {};
let q = '', filter = 'alle';
const PRIO = [{v: 'laag', l: 'Laag'}, {v: 'normaal', l: 'Normaal'}, {v: 'hoog', l: 'Hoog'}];
const KINDS = [{v: 'open', l: 'Lopend (telt mee in de pijplijn)'}, {v: 'won', l: 'Klant (telt mee in de maandomzet)'}, {v: 'closed', l: 'Afgesloten (archief)'}];

HQ.calc.hive = function () {
  const crm = HQ.S.crm;
  const kind = id => (crm.columns.find(c => c.id === id) || {}).kind || 'open';
  const clients = crm.cards.filter(c => kind(c.col) === 'won');
  const open = crm.cards.filter(c => kind(c.col) === 'open');
  const follow = crm.cards.filter(c => kind(c.col) !== 'closed' && c.nextDate).sort((a, b) => (a.nextDate < b.nextDate ? -1 : 1));
  const g = crm.goal || {clients: 3, fee: 350};
  return {
    clients: clients.length, goalClients: +g.clients || 0, fee: +g.fee || 0, goal: (+g.clients || 0) * (+g.fee || 0),
    mrr: sum(clients.filter(c => c.recurring), c => c.value), oneOffWon: sum(clients.filter(c => !c.recurring), c => c.value),
    pipeMonthly: sum(open.filter(c => c.recurring), c => c.value), pipeOnce: sum(open.filter(c => !c.recurring), c => c.value), openCount: open.length,
    follow, next: follow[0] || null, late: follow.filter(c => HQ.isLate(c.nextDate)).length, todayCount: follow.filter(c => c.nextDate === today()).length
  };
};

function cardDialog(card, col) {
  const crm = HQ.S.crm;
  const isNew = !card;
  const log = HQ.u.clone((card && card.log) || []);
  const fields = [
    {name: 'title', label: 'Bedrijf of naam', req: true}, {name: 'contact', label: 'Contactpersoon'},
    {name: 'email', label: 'E-mail', type: 'email'}, {name: 'phone', label: 'Telefoon', type: 'tel'},
    {name: 'website', label: 'Website (https)', type: 'url'}, {name: 'place', label: 'Plaats'},
    {name: 'service', label: 'Dienst', list: 'hf-services', ph: 'Social media, video, 3D…'}, {name: 'value', label: 'Bedrag (€)', type: 'number', step: '1'},
    {name: 'recurring', label: 'Terugkerend: bedrag per maand', type: 'checkbox'}, {name: 'prio', label: 'Prioriteit', type: 'select', options: PRIO},
    {name: 'col', label: 'Fase', type: 'select', options: crm.columns.map(c => ({v: c.id, l: c.title}))}, {name: 'tags', label: 'Tags (komma ertussen)'},
    {name: 'nextAction', label: 'Volgende actie', full: true}, {name: 'nextDate', label: 'Wanneer', type: 'date'},
    {name: 'notes', label: 'Notities', type: 'textarea', rows: 3}
  ];
  const vals = card ? Object.assign({}, card, {tags: (card.tags || []).join(', ')}) : {col: col || crm.columns[0].id, prio: 'normaal', recurring: true, value: (crm.goal && crm.goal.fee) || 0};
  const quick = card ? [HQ.mailto(card.email) && `<a class="btn sm" href="${esc(HQ.mailto(card.email))}">Mail</a>`, HQ.telto(card.phone) && `<a class="btn sm" href="${esc(HQ.telto(card.phone))}">Bel</a>`,
    HQ.u.safeUrl(card.website) && `<a class="btn sm" href="${esc(HQ.u.safeUrl(card.website))}" target="_blank" rel="noopener">Website</a>`,
    `<button type="button" class="btn sm" data-ai>${HQ.icon('spark')} Schrijf een opvolgbericht</button>`].filter(Boolean).join('') : '';
  const services = [...new Set(crm.cards.map(c => c.service).filter(Boolean).concat(['Social media', 'Korte video\'s', 'Fotografie', '3D-animatie', 'Website']))];
  HQ.editDialog({
    title: isNew ? 'Nieuwe lead' : card.title, wide: true, fields, values: vals,
    extra: `<datalist id="hf-services">${services.map(s => `<option value="${esc(s)}">`).join('')}</datalist>${quick ? `<div class="bar" style="margin-top:12px">${quick}</div>` : ''}${HQ.logField(log)}`,
    after: m => {
      HQ.wireLog(m, log);
      const ai = m.$('[data-ai]');
      if (ai) ai.onclick = () => {
        const c = Object.assign({}, card, HQ.readFields(m.el, fields));
        const colT = (crm.columns.find(x => x.id === c.col) || {}).title || '';
        const me = (HQ.S.settings.name || '').trim();
        HQ.aiTextDialog({
          title: 'Opvolgbericht voor ' + c.title,
          intro: 'Een kort, vriendelijk bericht. Pas het aan voor je het verstuurt.',
          prompt: `Schrijf een kort, warm opvolgbericht in het Nederlands (Vlaanderen) ${me ? `van ${me} ` : ''}namens HiveFlow Media (social media en video voor lokale zaken) aan ${c.contact || 'het team'} van ${c.title}.
Context: dienst: ${c.service || 'onbekend'}; fase: ${colT}; volgende stap: ${c.nextAction || 'geen'}; notities: ${(c.notes || '').slice(0, 400)}; recente contacten: ${log.slice(0, 3).map(l => l.t + ' ' + l.text).join(' | ') || 'geen'}.
Toon: persoonlijk en behulpzaam, niet opdringerig. Maximaal 90 woorden. Geef alleen het bericht, zonder onderwerpregel.`
        });
      };
    },
    onSave: v => HQ.mutate('crm', d => {
      v.tags = String(v.tags || '').split(',').map(s => s.trim()).filter(Boolean);
      v.value = +v.value || 0;
      if (v.website && !HQ.u.safeUrl(v.website)) v.website = /^[\w.-]+\.[a-z]{2,}/i.test(v.website) ? 'https://' + v.website.replace(/^http:\/\//i, '') : '';
      if (isNew) {
        const n = Object.assign({id: uid('c'), order: 0, created: new Date().toISOString(), log}, v);
        d.cards.push(n);
        HQ.placeCard(d.cards, n.id, v.col, 999);
      } else {
        const x = d.cards.find(y => y.id === card.id);
        const moved = x.col !== v.col;
        Object.assign(x, v, {log});
        if (moved) HQ.placeCard(d.cards, x.id, v.col, 999);
      }
    }),
    onDelete: isNew ? null : () => HQ.removeWithUndo('crm', d => d.cards, card.id, 'Kaart')
  });
}
function ideaDialog(i) {
  const isNew = !i;
  HQ.editDialog({
    title: isNew ? 'Nieuw idee of project' : i.title,
    fields: [{name: 'title', label: 'Titel', req: true, full: true}, {name: 'status', label: 'Status', type: 'select', options: ['Idee', 'Lopend', 'On hold', 'Afgerond']},
      {name: 'note', label: 'Notitie', type: 'textarea', rows: 3}],
    values: i || {status: 'Idee'},
    onSave: v => HQ.mutate('crm', d => { if (isNew) d.ideas.push(Object.assign({id: uid('i')}, v)); else Object.assign(d.ideas.find(x => x.id === i.id), v); }),
    onDelete: isNew ? null : () => HQ.removeWithUndo('crm', d => d.ideas, i.id, 'Idee')
  });
}
HQ.opener.hiveflow = id => { const c = HQ.S.crm.cards.find(x => x.id === id); if (c) cardDialog(c); };

HQ.view('hiveflow', {
  docs: ['crm', 'settings'], live: true,
  render(el) {
    const crm = HQ.S.crm, c = HQ.calc.hive(), T = today();
    const head = HQ.head({
      title: `${eur(c.mrr, 0)} van ${eur(c.goal, 0)} per maand`,
      sub: `Doel: ${num(c.goalClients)} klanten aan ${eur(c.fee, 0)} per maand, als avondwerk. Klanten via je netwerk.`,
      acts: `<button class="btn" data-act="goal">Doel</button><button class="btn pri" data-act="new">${HQ.icon('plus')} Lead</button>`,
      kpis: [{v: `${c.clients}/${c.goalClients}`, l: 'klanten', s: c.oneOffWon ? `+ ${eur(c.oneOffWon, 0)} eenmalig` : ''},
        {v: eur(c.pipeMonthly, 0), l: 'per maand in de pijplijn', s: `${c.openCount} lopende kaarten`},
        {v: eur(c.pipeOnce, 0), l: 'eenmalige opdrachten in gesprek'},
        {v: num(c.late + c.todayCount), l: 'op te volgen vandaag', s: c.late ? `${c.late} te laat` : '', cls: c.late ? 'late' : ''}]
    });
    const nq = norm(q);
    const match = card => (!nq || norm([card.title, card.contact, card.service, card.place, card.notes, (card.tags || []).join(' ')].join(' ')).includes(nq))
      && (filter !== 'opvolgen' || (card.nextDate && card.nextDate <= addDays(T, 2))) && (filter !== 'hoog' || card.prio === 'hoog');
    const cards = crm.cards.filter(match);
    const ceoP = HQ.ceoProjects ? HQ.ceoProjects(p => p.tab === 'hiveflow') : null;
    const ideas = ceoP
      ? `<ul class="rows">${ceoP.map(p => `<li class="row"><span class="tag">${esc(p.status)}</span><span class="t">${esc(p.title)}<span class="m" style="display:block;font-weight:400">${esc(p.next)}</span></span>${p.drive ? HQ.ext(p.drive, 'Drive') : '<span></span>'}</li>`).join('')}</ul>`
      : (crm.ideas.length ? `<ul class="rows">${crm.ideas.map(i => `<li class="row click" data-idea="${esc(i.id)}"><span class="tag">${esc(i.status)}</span><span class="t">${esc(i.title)}${i.note ? `<span class="m" style="display:block;font-weight:400">${esc(i.note)}</span>` : ''}</span><span></span></li>`).join('')}</ul>` : '<p class="empty">Nog geen ideeën.</p>');
    el.innerHTML = head + `<div class="vb"><div class="in">${HQ.sampleNote('crm', 'Dit zijn verzonnen bedrijven zodat je ziet hoe het bord werkt.')}
      <div class="bar"><label class="search">${HQ.icon('search')}<input type="search" data-q value="${esc(q)}" placeholder="Zoek op naam, dienst, tag…" aria-label="Zoeken"></label>
        <div class="chips" role="group" aria-label="Filter">${[['alle', 'Alle'], ['opvolgen', 'Op te volgen'], ['hoog', 'Hoge prioriteit']].map(([k, l]) => `<button class="chip${filter === k ? ' on' : ''}" data-f="${k}" aria-pressed="${filter === k}">${l}</button>`).join('')}</div>
        <span class="note">${cards.length} van ${crm.cards.length} kaarten · sleep om te verplaatsen, op gsm: even vasthouden</span></div>
      <div data-board></div>
      <div class="grid" style="margin-top:18px">
        <section class="p s6"><div class="p-h"><h2>Op te volgen</h2><span class="m">${c.follow.length}</span></div>
          ${c.follow.length ? `<ul class="rows">${c.follow.slice(0, 10).map(x => `<li class="row click" data-open="${esc(x.id)}"><span class="dot" style="color:${esc((crm.columns.find(k => k.id === x.col) || {}).color || 'var(--mute)')}"></span><span class="t">${esc(x.title)}<span class="m" style="display:block;font-weight:400">${esc(x.nextAction || 'Opvolgen')}</span></span>${HQ.when(x.nextDate)}</li>`).join('')}</ul>` : '<p class="empty">Geen opvolging gepland.</p>'}</section>
        <section class="p s6"><div class="p-h"><h2>Projecten en ideeën</h2>${ceoP ? HQ.ext(HQ.ceoUrl(), 'CEO Register') : `<button class="btn ghost sm" data-act="idea">${HQ.icon('plus')} Idee</button>`}</div>${ideas}</section>
      </div></div></div>`;

    const $ = s => el.querySelector(s);
    $('[data-act=new]').onclick = () => cardDialog(null);
    $('[data-act=goal]').onclick = () => HQ.editDialog({
      title: 'Doel HiveFlow Media', fields: [{name: 'clients', label: 'Aantal klanten', type: 'number', step: '1', min: 0}, {name: 'fee', label: 'Bedrag per klant per maand (€)', type: 'number', step: '1', min: 0}],
      values: crm.goal, onSave: v => HQ.mutate('crm', d => { d.goal = {clients: +v.clients || 0, fee: +v.fee || 0}; })
    });
    const qi = $('[data-q]');
    qi.oninput = HQ.u.debounce(() => { q = qi.value; HQ.renderView('hiveflow', true); const n = el.querySelector('[data-q]'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250);
    el.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filter = b.dataset.f; HQ.renderView('hiveflow', true); });
    el.querySelectorAll('[data-open]').forEach(r => r.onclick = () => cardDialog(crm.cards.find(x => x.id === r.dataset.open)));
    el.querySelectorAll('[data-idea]').forEach(r => r.onclick = () => ideaDialog(crm.ideas.find(x => x.id === r.dataset.idea)));
    const ia = $('[data-act=idea]'); if (ia) ia.onclick = () => ideaDialog(null);

    HQ.kanban($('[data-board]'), {
      key: 'hf', columns: crm.columns, cards, colOf: x => x.col,
      colSum: (list, col) => { const m = sum(list.filter(x => x.recurring), x => x.value), o = sum(list.filter(x => !x.recurring), x => x.value); return [m ? eur(m, 0) + '/m' : '', o ? eur(o, 0) : ''].filter(Boolean).join(' + ') || (col.kind === 'won' ? '€0' : ''); },
      render: x => `${x.prio === 'hoog' ? '<span class="stripe" style="background:var(--red)"></span>' : ''}<div class="ct">${esc(x.title)}</div>
        <div class="cm">${x.service ? `<span>${esc(x.service)}</span>` : ''}${x.value ? `<span class="cv">${eur(x.value, 0)}${x.recurring ? '/m' : ''}</span>` : ''}</div>
        ${x.nextDate || x.nextAction ? `<div class="cm"><span>${esc(x.nextAction || 'Opvolgen')}</span>${x.nextDate ? `<b class="${HQ.isLate(x.nextDate) ? 'late' : ''}">${esc(HQ.rel(x.nextDate))}</b>` : ''}</div>` : ''}
        ${(x.tags || []).length ? `<div class="cm">${x.tags.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}`,
      onMove: (id, col, idx) => HQ.mutate('crm', d => {
        const card = d.cards.find(y => y.id === id);
        const from = card && card.col;
        HQ.placeCard(d.cards, id, col, idx);
        if (card && from !== col) card.log = [{t: today(), text: `Verplaatst naar ${(d.columns.find(k => k.id === col) || {}).title || col}`}].concat(card.log || []);
      }),
      onOpen: id => cardDialog(crm.cards.find(x => x.id === id)),
      onAdd: col => cardDialog(null, col),
      onAddCol: () => HQ.columnDialog({cols: crm.columns, kinds: KINDS, onSave: col => HQ.mutate('crm', d => d.columns.push(col))}),
      onColMenu: col => HQ.columnDialog({col, cols: crm.columns, kinds: KINDS, cards: crm.cards.filter(x => x.col === col.id),
        onSave: (nc, pos) => HQ.mutate('crm', d => {
          const i = d.columns.findIndex(x => x.id === nc.id);
          d.columns.splice(i, 1);
          d.columns.splice(pos === undefined ? i : pos, 0, nc);
        }),
        onDelete: dc => HQ.mutate('crm', d => {
          d.columns = d.columns.filter(x => x.id !== dc.id);
          d.cards.forEach(x => { if (x.col === dc.id) x.col = d.columns[0].id; });
        })})
    });
  }
});
})();
