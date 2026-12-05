/* Tabblad Content: contentplanning voor alle merken op één bord, met de komende twee weken bovenaan. */
(() => {
'use strict';
const HQ = window.HQ;
const {esc, uid, today, addDays, fmtD, monthKey, num} = HQ.u;
HQ.calc = HQ.calc || {};
HQ.opener = HQ.opener || {};
let brand = '', channel = '';
const DESC = {
  keycity: 'KeyCity, een stadsspel om met puzzels een stad te ontdekken',
  speelkot: "'t Speelkot, een webshop in bordspellen",
  hiveflow: 'HiveFlow Media, social media en video voor lokale zaken',
  atlas: 'Hidden Atlas, een account over verborgen en bijzondere plekken in België',
  prive: 'een persoonlijk account'
};

HQ.calc.content = function () {
  const items = HQ.S.content.items || [], T = today(), end = addDays(T, 6);
  const open = items.filter(i => i.status !== 'gepost');
  const upcoming = open.filter(i => i.date && i.date >= T).sort((a, b) => (a.date < b.date ? -1 : 1));
  return {
    week: open.filter(i => i.date && i.date >= T && i.date <= end).length,
    late: open.filter(i => i.date && i.date < T).length, next: upcoming[0] || null,
    ideas: items.filter(i => i.status === 'idee').length, prod: items.filter(i => i.status === 'productie').length,
    planned: items.filter(i => i.status === 'gepland').length,
    postedMonth: items.filter(i => i.status === 'gepost' && (i.date || '').startsWith(monthKey())).length
  };
};

function itemDialog(it, status) {
  const isNew = !it;
  const fields = [
    {name: 'title', label: 'Titel of idee', req: true, full: true},
    {name: 'brand', label: 'Merk', type: 'select', options: HQ.BRANDS.map(b => ({v: b.id, l: b.l}))},
    {name: 'channel', label: 'Kanaal', type: 'select', options: HQ.CHANNELS},
    {name: 'status', label: 'Status', type: 'select', options: HQ.CONTENT_STATUS.map(s => ({v: s.id, l: s.title}))},
    {name: 'date', label: 'Publicatiedatum', type: 'date'},
    {name: 'link', label: 'Link naar de post (https)', type: 'url', full: true},
    {name: 'notes', label: 'Uitwerking, caption of shotlijst', type: 'textarea', rows: 5}
  ];
  HQ.editDialog({
    title: isNew ? 'Nieuw contentidee' : it.title, wide: true, fields,
    values: it || {brand: brand || 'atlas', channel: 'Instagram', status: status || 'idee'},
    extra: `<div class="bar" style="margin-top:12px"><button type="button" class="btn sm" data-cap>${HQ.icon('spark')} Schrijf een caption</button>${it && HQ.u.safeUrl(it.link) ? HQ.ext(it.link, 'Bekijk post') : ''}</div>`,
    after: m => {
      m.$('[data-cap]').onclick = () => {
        const v = HQ.readFields(m.el, fields);
        HQ.aiTextDialog({
          title: 'Caption voor ' + (v.title || 'je post'),
          intro: 'Pas de tekst aan zodat hij als jou klinkt.',
          prompt: `Schrijf een caption in het Nederlands (Vlaanderen) voor ${v.channel || 'Instagram'} voor ${DESC[v.brand] || 'een merk'}.
Onderwerp: ${v.title}
Notities: ${(v.notes || '').slice(0, 600)}
Toon: enthousiast maar echt, geen clichés. Maximaal 80 woorden, sluit af met 5 passende hashtags. Geef alleen de caption.`
        });
      };
    },
    onSave: v => HQ.mutate('content', d => {
      v.link = HQ.u.safeUrl(v.link);
      if (isNew) { const n = Object.assign({id: uid('k'), order: 0}, v); d.items.push(n); HQ.placeCard(d.items, n.id, v.status, 999, 'status'); }
      else {
        const x = d.items.find(y => y.id === it.id);
        const moved = x.status !== v.status;
        Object.assign(x, v);
        if (moved) HQ.placeCard(d.items, x.id, v.status, 999, 'status');
      }
    }),
    onDelete: isNew ? null : () => HQ.removeWithUndo('content', d => d.items, it.id, 'Contentitem')
  });
}
function aiIdeas() {
  HQ.aiDialog({
    title: 'Contentideeën met AI',
    intro: 'Zeg voor welk merk en waarover. Vink aan wat je op het bord wil.',
    ph: 'Bijvoorbeeld: Hidden Atlas, 8 reels over winterse uitstappen',
    examples: ['Hidden Atlas: 8 reels over winterse uitstappen', 'HiveFlow Media: posts die tonen wat ik voor lokale zaken doe', "'t Speelkot: spellen voor de feestdagen", 'KeyCity: teasers zonder te veel te verklappen'],
    addLabel: 'Op het bord zetten',
    build: text => `Je bent een contentstrateeg voor een Vlaamse ondernemer met deze merken:
${HQ.BRANDS.map(b => `- ${b.id}: ${DESC[b.id]}`).join('\n')}
Vraag: ${text}
Geef 8 concrete, haalbare contentideeën. Antwoord uitsluitend met JSON:
{"items":[{"title":"korte titel","brand":"een merk-id uit de lijst","channel":"een van: ${HQ.CHANNELS.join(', ')}","notes":"2 zinnen uitwerking: hook en wat je toont"}]}`,
    toItems: json => (Array.isArray(json) ? json : (json.items || json.ideeen || [])).filter(x => x && x.title).map(x => ({
      data: {title: String(x.title).slice(0, 140), brand: HQ.BRANDS.some(b => b.id === x.brand) ? x.brand : (brand || 'atlas'),
        channel: HQ.CHANNELS.includes(x.channel) ? x.channel : 'Instagram', notes: String(x.notes || '').slice(0, 600)}
    })),
    row: d => `<b>${esc(d.title)}</b> ${HQ.brandTag(d.brand)} <span class="tag">${esc(d.channel)}</span><br><span class="note">${esc(d.notes)}</span>`,
    onAdd: sel => {
      HQ.mutate('content', d => {
        sel.forEach(x => { const n = Object.assign({id: uid('k'), status: 'idee', date: '', link: '', order: 0}, x); d.items.push(n); HQ.placeCard(d.items, n.id, 'idee', 999, 'status'); });
      });
      HQ.toast(`${sel.length} idee(ën) toegevoegd.`);
    }
  });
}
HQ.opener.content = id => { const i = HQ.S.content.items.find(x => x.id === id); if (i) itemDialog(i); };

HQ.view('content', {
  docs: ['content'],
  render(el) {
    const items = HQ.S.content.items, c = HQ.calc.content(), T = today();
    const days = [...Array(14)].map((_, i) => addDays(T, i));
    const open = items.filter(i => i.status !== 'gepost' && i.date);
    const strip = `<div class="week" aria-label="Komende twee weken">${days.map(d => {
      const its = open.filter(i => (i.date < T ? T : i.date) === d);
      return `<div class="day${d === T ? ' today' : ''}"><h3>${d === T ? 'Vandaag' : esc(fmtD(d, {weekday: 'short', day: 'numeric'}))}</h3>
        ${its.map(i => `<a class="it${i.date < T ? ' late' : ''}" href="#content" data-goto="content|${esc(i.id)}" title="${esc(HQ.brand(i.brand).l + ' · ' + (i.channel || ''))}"><i class="dot" style="color:${HQ.brand(i.brand).c};margin-right:4px"></i>${esc(i.title)}</a>`).join('')}</div>`;
    }).join('')}</div>`;
    const head = HQ.head({
      title: 'Content',
      sub: `${num(open.filter(i => i.date >= T && i.date <= days[13]).length)} posts ingepland de komende 14 dagen${c.late ? ` · ${c.late} over datum` : ''}`,
      acts: `<button class="btn" data-act="ai">${HQ.icon('spark')} Ideeën met AI</button><button class="btn pri" data-act="new">${HQ.icon('plus')} Idee</button>`,
      extra: strip,
      kpis: [{v: num(c.ideas), l: 'ideeën'}, {v: num(c.prod), l: 'in productie'}, {v: num(c.planned), l: 'ingepland'}, {v: num(c.postedMonth), l: 'gepubliceerd deze maand'}]
    });
    const shown = items.filter(i => (!brand || i.brand === brand) && (!channel || i.channel === channel));
    el.innerHTML = head + `<div class="vb"><div class="in">${HQ.sampleNote('content')}
      <div class="bar"><div class="chips" role="group" aria-label="Merk"><button class="chip${!brand ? ' on' : ''}" data-b="" aria-pressed="${!brand}">Alle merken</button>${HQ.BRANDS.map(b => `<button class="chip${brand === b.id ? ' on' : ''}" data-b="${b.id}" aria-pressed="${brand === b.id}"><i class="dot" style="color:${b.c}"></i>${esc(b.l)}</button>`).join('')}</div>
        <select data-ch aria-label="Kanaal" style="width:auto"><option value="">Alle kanalen</option>${HQ.CHANNELS.map(x => `<option${channel === x ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
      <div data-board></div></div></div>`;
    const $ = s => el.querySelector(s);
    $('[data-act=new]').onclick = () => itemDialog(null);
    $('[data-act=ai]').onclick = aiIdeas;
    el.querySelectorAll('[data-b]').forEach(b => b.onclick = () => { brand = b.dataset.b; HQ.renderView('content', true); });
    $('[data-ch]').onchange = e => { channel = e.target.value; HQ.renderView('content', true); };
    HQ.kanban($('[data-board]'), {
      key: 'ct', columns: HQ.CONTENT_STATUS, cards: shown, colOf: i => i.status,
      render: i => { const b = HQ.brand(i.brand); return `<span class="stripe" style="background:${b.c}"></span><div class="ct">${esc(i.title)}</div>
        <div class="cm"><span>${esc(b.l)}</span>${i.channel ? `<span class="tag">${esc(i.channel)}</span>` : ''}${i.date ? `<b class="${i.status !== 'gepost' && HQ.isLate(i.date) ? 'late' : ''}">${esc(i.status === 'gepost' ? fmtD(i.date) : HQ.rel(i.date))}</b>` : ''}</div>`; },
      onMove: (id, col, idx) => HQ.mutate('content', d => {
        const x = d.items.find(y => y.id === id);
        HQ.placeCard(d.items, id, col, idx, 'status');
        if (x && col === 'gepost' && !x.date) x.date = today();
      }),
      onOpen: id => itemDialog(items.find(x => x.id === id)),
      onAdd: col => itemDialog(null, col)
    });
  }
});
})();
