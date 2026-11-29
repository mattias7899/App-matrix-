// Stadspel Studio – UI
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = s => (s ?? '').toString().replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const OPSLAG = { projecten: 'stadspel_projecten', actief: 'stadspel_actief', instellingen: 'stadspel_instellingen' };

let projecten = [];
let actiefId = null;
let instellingen = { apiKey: '', model: 'gpt-4o-mini' };
const ingeklapt = new Set();
const suggesties = {}; // stopId -> {bron, items}
let test = { index: -1, hints: 0, fout: 0, opgelost: false, start: 0, totaalHints: 0 };

// ---------- Opslag ----------

// localStorage kan ontbreken of fouten geven (privémodus, ingesloten weergave).
const opslag = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } }
};
const ingesloten = (() => { try { return window.self !== window.top; } catch { return true; } })();

function nieuwProject(velden = {}) {
  return {
    id: uid(), naam: 'Nieuw stadspel', stad: '', thema: '', doelgroep: 'families', moeilijkheid: 2,
    duur: 90, looptijd: 6, eindwoord: '', verhaal: '', stops: [], gewijzigd: Date.now(), ...velden
  };
}

function laad() {
  try { projecten = JSON.parse(opslag.get(OPSLAG.projecten)) || []; } catch { projecten = []; }
  try { instellingen = { ...instellingen, ...JSON.parse(opslag.get(OPSLAG.instellingen)) }; } catch { /* leeg */ }
  if (!instellingen.apiKey) instellingen.apiKey = opslag.get('eisenhower_openai_api_key') || '';
  projecten.forEach(p => p.stops.forEach(s => { s.hints = [0, 1, 2].map(i => (s.hints || [])[i] || ''); }));
  actiefId = opslag.get(OPSLAG.actief);
  if (!projecten.length) projecten.push(nieuwProject({ naam: 'Mijn eerste stadspel' }));
  if (!projecten.some(p => p.id === actiefId)) actiefId = projecten[0].id;
}

let opslaanTimer = null;
function opslaan() {
  const p = project();
  if (p) p.gewijzigd = Date.now();
  clearTimeout(opslaanTimer);
  opslaanTimer = setTimeout(() => {
    if (!opslag.set(OPSLAG.projecten, JSON.stringify(projecten)) && !opslaan.gewaarschuwd) {
      opslaan.gewaarschuwd = true;
      toast('Let op: deze browser bewaart je project niet. Exporteer of kopieer je werk.');
    }
    opslag.set(OPSLAG.actief, actiefId);
  }, 250);
  updateBadges();
}

const project = () => projecten.find(p => p.id === actiefId);

// ---------- Algemene UI ----------

// Eigen bevestigingsvenster i.p.v. confirm() (dat werkt niet overal, bijv. in ingesloten weergaven).
function bevestig(tekst, jaLabel = 'Ja') {
  const d = $('#bevestig');
  $('#bevestig-tekst').textContent = tekst;
  $('#bevestig-ja').textContent = jaLabel;
  d.returnValue = '';
  d.showModal();
  return new Promise(resolve => d.addEventListener('close', () => resolve(d.returnValue === 'ja'), { once: true }));
}

function toast(tekst) {
  const t = $('#toast');
  t.textContent = tekst;
  t.classList.add('zichtbaar');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('zichtbaar'), 2600);
}

function status(id, tekst, type = '') {
  const el = $(id);
  el.textContent = tekst;
  el.className = `status ${type}`;
}

function wisselTab(tab) {
  $$('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  $$('.view').forEach(v => v.classList.toggle('active', v.id === `view-${tab}`));
  renderView(tab);
  window.scrollTo({ top: 0 });
}

function actieveTab() {
  return $('#tabs button.active')?.dataset.tab || 'verhaal';
}

function renderView(tab = actieveTab()) {
  ({
    verhaal: renderVerhaal, route: renderRoute, bank: renderBank, generator: renderGenerator,
    check: renderCheck, test: renderTest, export: renderExport
  }[tab] || (() => {}))();
}

function updateBadges() {
  const p = project();
  $('#badge-stops').textContent = p.stops.length || '';
  const n = p.stops.length ? analyseer(p).waarschuwingen.length : 0;
  $('#badge-check').textContent = n || '';
  document.body.classList.toggle('heeft-ai', !!instellingen.apiKey);
}

function renderProjectSelect() {
  const sel = $('#project-select');
  sel.innerHTML = projecten
    .slice().sort((a, b) => b.gewijzigd - a.gewijzigd)
    .map(p => `<option value="${p.id}" ${p.id === actiefId ? 'selected' : ''}>${esc(p.naam || 'Naamloos')}${p.stad ? ' – ' + esc(p.stad) : ''}</option>`)
    .join('');
}

function kiesProject(id) {
  actiefId = id;
  test = { index: -1, hints: 0, fout: 0, opgelost: false, start: 0, totaalHints: 0 };
  opslaan();
  renderProjectSelect();
  renderView();
}

// ---------- 1. Verhaal ----------

function renderVerhaal() {
  const p = project();
  $$('[data-p]').forEach(el => {
    const v = p[el.dataset.p];
    if (document.activeElement !== el) el.value = v ?? '';
  });
  if (p.stops.length) $('#aantal-stops').value = p.stops.length;
  updateVerhaalStats();
}

function updateVerhaalStats() {
  const t = project().verhaal || '';
  const woorden = t.split(/\s+/).filter(Boolean).length;
  const alineas = t.split(/\n\s*\n/).filter(a => a.trim()).length;
  $('#verhaal-stats').textContent = woorden
    ? `${woorden} woorden · ${alineas} alinea's · ±${Math.max(1, Math.round(woorden / 180))} min leestijd`
    : '';
}

async function versnipper() {
  const p = project();
  if (!p.verhaal.trim()) { status('#status-verhaal', 'Plak eerst een verhaal.', 'error'); return; }
  const aantal = Math.max(1, Math.min(30, parseInt($('#aantal-stops').value, 10) || 7));
  if (p.stops.length && !await bevestig(`Er zijn al ${p.stops.length} stops. Overschrijven met een nieuwe versnippering?`, 'Overschrijven')) return;
  const delen = versnipperVerhaal(p.verhaal, aantal, $('#methode').value);
  p.stops = delen.map(d => nieuweStop({ titel: d.titel, verhaal: d.verhaal }));
  if ($('#auto-puzzels').checked) wijsPuzzelsToe(p);
  verdeelEindwoord(p, true);
  opslaan();
  status('#status-verhaal', `Verhaal verdeeld over ${p.stops.length} stops.`, 'success');
  wisselTab('route');
}

// Globaal-gretig: wijs steeds eerst de stop toe met de sterkste match, zodat
// een stop met een duidelijk verband (bijv. "spiegel") niet zijn puzzel kwijtraakt
// aan een eerdere stop met een zwakkere match.
function wijsPuzzelsToe(p) {
  const open = new Set(p.stops.map((_, i) => i));
  while (open.size) {
    let beste = null;
    open.forEach(i => {
      const top = suggereerPuzzels(p, i, 1)[0];
      if (top && (!beste || top.score > beste.top.score)) beste = { i, top };
    });
    if (!beste) break;
    pasSuggestieToe(p.stops[beste.i], beste.top.puzzel, beste.top.voorstel);
    open.delete(beste.i);
  }
}

function pasSuggestieToe(stop, puzzel, voorstel) {
  stop.puzzelType = puzzel.id;
  stop.moeilijkheid = puzzel.moeilijkheid;
  if (voorstel?.opdracht) stop.opdracht = voorstel.opdracht;
  if (voorstel?.antwoord && !stop.antwoord) stop.antwoord = voorstel.antwoord;
  if (!stop.hints.some(h => h.trim())) stop.hints = standaardHints(puzzel);
}

function openInstellingen(melding) {
  $('#set-key').value = instellingen.apiKey;
  $('#set-model').value = instellingen.model;
  $('#instellingen').showModal();
  if (melding) toast(melding);
}

async function aiVersnipperen() {
  if (!instellingen.apiKey) { openInstellingen('Vul een OpenAI API key in om AI te gebruiken.'); return; }
  const p = project();
  if (!p.verhaal.trim()) { status('#status-verhaal', 'Plak eerst een verhaal.', 'error'); return; }
  if (p.stops.length && !await bevestig(`Er zijn al ${p.stops.length} stops. Overschrijven?`, 'Overschrijven')) return;
  const aantal = Math.max(2, Math.min(20, parseInt($('#aantal-stops').value, 10) || 7));
  const knop = $('#btn-ai-versnipper');
  knop.disabled = true;
  status('#status-verhaal', 'De AI leest je verhaal en bedenkt puzzels… (kan even duren)');
  try {
    p.stops = await aiVersnipper(instellingen, p, aantal, $('#ai-herschrijf').checked);
    verdeelEindwoord(p, true);
    opslaan();
    status('#status-verhaal', `Klaar: ${p.stops.length} stops met puzzels.`, 'success');
    wisselTab('route');
  } catch (e) {
    status('#status-verhaal', 'AI-fout: ' + e.message, 'error');
  } finally {
    knop.disabled = false;
  }
}

function verdeelEindwoord(p, stil = false) {
  const woord = (p.eindwoord || '').replace(/\s+/g, '');
  if (!woord || !p.stops.length) { if (!stil) toast('Vul eerst een eindcode in en maak stops.'); return; }
  p.stops.forEach(s => { s.eindletter = ''; });
  const letters = [...woord];
  const n = p.stops.length;
  if (letters.length <= n) {
    letters.forEach((l, i) => {
      const idx = letters.length === 1 ? n - 1 : Math.round(i * (n - 1) / (letters.length - 1));
      p.stops[idx].eindletter = l;
    });
  } else {
    verdeelGelijk(letters, n).forEach((g, i) => { p.stops[i].eindletter = g.join(''); });
  }
  if (!stil) { opslaan(); toast(`"${woord}" verdeeld over de stops.`); }
}

// ---------- 2. Route ----------

const ROL_KLEUR = { Intro: 'intro', Opbouw: 'opbouw', Wending: 'wending', Climax: 'climax', Finale: 'finale', 'Alles-in-één': 'finale' };

function renderRoute() {
  const p = project();
  const n = p.stops.length;
  $('#arc').innerHTML = n
    ? p.stops.map((s, i) => {
      const r = verhaalRol(i, n).rol;
      const pz = PUZZELS.find(x => x.id === s.puzzelType);
      return `<a href="#stop-${s.id}" class="arc-dot rol-${ROL_KLEUR[r]}" title="Stop ${i + 1}: ${esc(s.titel)} (${r})">${pz ? pz.icoon : i + 1}</a>`;
    }).join('<span class="arc-lijn"></span>')
    : '';
  $('#stops').innerHTML = n
    ? p.stops.map((s, i) => stopKaart(s, i, n)).join('')
    : `<div class="leeg card"><p>Nog geen stops. Ga naar <b>1. Verhaal</b> om je verhaal te versnipperen, of voeg handmatig een stop toe.</p></div>`;
}

function stopKaart(s, i, n) {
  const rol = verhaalRol(i, n);
  const pz = PUZZELS.find(x => x.id === s.puzzelType);
  const dicht = ingeklapt.has(s.id);
  const kandidaten = antwoordKandidaten(s.verhaal);
  const sugg = suggesties[s.id];
  const woorden = s.verhaal.split(/\s+/).filter(Boolean).length;

  return `
  <article class="stop card ${dicht ? 'dicht' : ''}" data-id="${s.id}" id="stop-${s.id}">
    <header class="stop-head">
      <span class="stop-nr rol-${ROL_KLEUR[rol.rol]}">${i + 1}</span>
      <span class="rol-label rol-${ROL_KLEUR[rol.rol]}" title="${esc(rol.tip)}">${rol.rol}</span>
      <input class="stop-titel" data-s="titel" value="${esc(s.titel)}" placeholder="Titel van deze stop">
      <span class="stop-pz" title="${pz ? esc(pz.naam) : 'Geen puzzel'}">${pz ? pz.icoon + ' ' + esc(pz.naam) : '— geen puzzel —'}</span>
      <div class="stop-acties">
        <button data-a="omhoog" title="Omhoog" ${i === 0 ? 'disabled' : ''}>⬆</button>
        <button data-a="omlaag" title="Omlaag" ${i === n - 1 ? 'disabled' : ''}>⬇</button>
        <button data-a="splits" title="Splits verhaal in twee stops">✂</button>
        <button data-a="samenvoegen" title="Voeg samen met volgende stop" ${i === n - 1 ? 'disabled' : ''}>⤓</button>
        <button data-a="verwijder" title="Verwijder stop">🗑</button>
        <button data-a="klap" title="In-/uitklappen">${dicht ? '▸' : '▾'}</button>
      </div>
    </header>
    <div class="stop-body">
      <p class="rol-tip">💡 <b>${rol.rol}:</b> ${esc(rol.tip)}</p>
      <div class="grid-2">
        <div>
          <label>Verhaalfragment <small class="muted">${woorden} woorden</small>
            <textarea data-s="verhaal" rows="9">${esc(s.verhaal)}</textarea>
          </label>
          <div class="row">
            <label>Locatie <input data-s="locatie" value="${esc(s.locatie)}" placeholder="bijv. Grote Kerk, zuidingang"></label>
            <label>Soort plek
              <select data-s="locatieType">${LOCATIE_TYPES.map(l => `<option value="${l.id}" ${l.id === s.locatieType ? 'selected' : ''}>${l.naam}</option>`).join('')}</select>
            </label>
          </div>
          <label>Wat is er te zien? <small class="muted">(jaartallen, beelden, teksten – voedt de suggesties)</small>
            <input data-s="locatieDetails" value="${esc(s.locatieDetails)}" placeholder="bijv. gevelsteen met jaartal 1642, 3 leeuwenkoppen">
          </label>
          <label>Looproute / overgang naar volgende stop
            <textarea data-s="overgang" rows="2" placeholder="bijv. Volg de gracht naar het noorden tot de ophaalbrug.">${esc(s.overgang)}</textarea>
          </label>
          <label>Notities voor de maker <textarea data-s="notities" rows="2" placeholder="Nog checken ter plekke, foto maken, …">${esc(s.notities)}</textarea></label>
        </div>
        <div>
          <div class="row">
            <label>Puzzeltype
              <select data-s="puzzelType">
                <option value="">— kies —</option>
                ${Object.entries(CATEGORIEEN).map(([c, naam]) => `<optgroup label="${naam}">${PUZZELS.filter(p => p.cat === c).map(p => `<option value="${p.id}" ${p.id === s.puzzelType ? 'selected' : ''}>${p.icoon} ${p.naam}</option>`).join('')}</optgroup>`).join('')}
              </select>
            </label>
            <label class="smal">Moeilijkheid
              <select data-s="moeilijkheid" data-num>
                ${[1, 2, 3].map(m => `<option value="${m}" ${m === s.moeilijkheid ? 'selected' : ''}>${'★'.repeat(m)}${'☆'.repeat(3 - m)}</option>`).join('')}
              </select>
            </label>
          </div>
          ${pz ? `<p class="pz-uitleg">${esc(pz.uitleg)} <span class="muted">· ±${pz.minuten} min${pz.materiaal !== '-' ? ' · ' + esc(pz.materiaal) : ''}</span></p>` : ''}
          <label>Opdracht voor spelers
            <textarea data-s="opdracht" rows="4" placeholder="Wat moeten de spelers doen?">${esc(s.opdracht)}</textarea>
          </label>
          ${pz?.generator === 'pigpen' ? `<div class="pigpen-preview" title="Zo zien spelers het antwoord in vrijmetselaarscode">${s.antwoord ? pigpenSVG(s.antwoord) : '<span class="muted small">Vul een antwoord in voor de symbolen.</span>'}</div>` : ''}
          <div class="row">
            <label>Antwoord <input data-s="antwoord" value="${esc(s.antwoord)}" placeholder="Wat typen spelers in?"></label>
            <label class="smal">Eindcode-letter <input data-s="eindletter" value="${esc(s.eindletter)}" maxlength="4"></label>
          </div>
          ${kandidaten.length ? `<div class="chips"><span class="muted small">Antwoord-ideeën uit het fragment:</span> ${kandidaten.map(k => `<button class="chip" data-a="kandidaat" data-w="${esc(k)}">${esc(k)}</button>`).join('')}</div>` : ''}
          ${pz?.generator && !GENERATOREN[pz.generator].svg ? `<button class="btn btn-ghost klein" data-a="genereer">⚙️ Versleutel antwoord met ${esc(GENERATOREN[pz.generator].naam)}</button>` : ''}
          <fieldset class="hints">
            <legend>Hints <button class="link" data-a="stdhints" type="button">standaardhints invullen</button></legend>
            ${[0, 1, 2].map(h => `<input data-s="hint" data-h="${h}" value="${esc(s.hints[h])}" placeholder="Hint ${h + 1}${h === 2 ? ' (bijna de oplossing)' : ''}">`).join('')}
          </fieldset>
        </div>
      </div>

      <div class="ideeen">
        <div class="btn-row">
          <button class="btn btn-secondary" data-a="ideeen">💡 Puzzelideeën voor deze stop</button>
          <button class="btn btn-secondary ai-only" data-a="ai-ideeen">🤖 AI-ideeën</button>
        </div>
        ${sugg ? `<div class="sugg-grid">${sugg.items.map((it, j) => suggestieKaart(it, j)).join('')}</div>` : ''}
      </div>
    </div>
  </article>`;
}

function suggestieKaart(it, j) {
  const pz = PUZZELS.find(p => p.id === it.puzzelType);
  return `<div class="sugg">
    <div class="sugg-head">${pz ? pz.icoon : '🧩'} <b>${esc(it.titel || pz?.naam || it.puzzelType)}</b> ${pz ? `<span class="muted small">${'★'.repeat(pz.moeilijkheid)}</span>` : ''}</div>
    <p class="small">${esc(it.opdracht)}</p>
    ${it.antwoord ? `<p class="small"><b>Antwoord:</b> ${esc(it.antwoord)}</p>` : ''}
    <p class="small muted">Waarom: ${esc(it.waarom)}</p>
    <button class="btn btn-primary klein" data-a="gebruik-sugg" data-j="${j}">Gebruik dit idee</button>
  </div>`;
}

function stopIndex(id) {
  return project().stops.findIndex(s => s.id === id);
}

let hertekenBezig = false;
function herteken(id) {
  // Bij het vervangen van een kaart met focus vuurt de browser 'change'; voorkom geneste hertekening.
  if (hertekenBezig) return;
  const p = project();
  const i = stopIndex(id);
  const el = $(`#stop-${id}`);
  if (i < 0 || !el) return;
  hertekenBezig = true;
  try {
    el.outerHTML = stopKaart(p.stops[i], i, p.stops.length);
  } finally {
    hertekenBezig = false;
  }
  // arc bijwerken (icoon)
  const pz = PUZZELS.find(x => x.id === p.stops[i].puzzelType);
  const dot = $$('#arc .arc-dot')[i];
  if (dot) dot.textContent = pz ? pz.icoon : i + 1;
}

function routeInvoer(e) {
  const el = e.target;
  const kaart = el.closest('.stop');
  if (!kaart || !el.dataset.s) return;
  const stop = project().stops[stopIndex(kaart.dataset.id)];
  const veld = el.dataset.s;
  if (veld === 'hint') stop.hints[+el.dataset.h] = el.value;
  else stop[veld] = el.dataset.num !== undefined ? +el.value : el.value;
  if (veld === 'titel') {
    const dot = $$('#arc .arc-dot')[stopIndex(kaart.dataset.id)];
    if (dot) dot.title = `Stop ${stopIndex(kaart.dataset.id) + 1}: ${el.value}`;
  }
  opslaan();
  if (e.type === 'change' && ['puzzelType', 'locatieType'].includes(veld)) {
    if (veld === 'puzzelType') {
      const pz = PUZZELS.find(p => p.id === el.value);
      if (pz) {
        stop.moeilijkheid = pz.moeilijkheid;
        if (!stop.hints.some(h => h.trim())) stop.hints = standaardHints(pz);
        if (!stop.opdracht.trim()) stop.opdracht = vulSjabloon(pz, stop, stop.antwoord).opdracht;
      }
    }
    herteken(kaart.dataset.id);
  }
  if (veld === 'antwoord') {
    const preview = kaart.querySelector('.pigpen-preview');
    if (preview && stop.puzzelType === 'pigpen') preview.innerHTML = pigpenSVG(stop.antwoord);
  }
}

async function routeKlik(e) {
  const knop = e.target.closest('[data-a]');
  if (!knop) return;
  const kaart = knop.closest('.stop');
  if (!kaart) return;
  const p = project();
  const id = kaart.dataset.id;
  const i = stopIndex(id);
  const stop = p.stops[i];
  const actie = knop.dataset.a;

  if (actie === 'klap') {
    ingeklapt.has(id) ? ingeklapt.delete(id) : ingeklapt.add(id);
    herteken(id);
    return;
  }
  if (actie === 'omhoog' || actie === 'omlaag') {
    const j = actie === 'omhoog' ? i - 1 : i + 1;
    [p.stops[i], p.stops[j]] = [p.stops[j], p.stops[i]];
    opslaan(); renderRoute();
    $(`#stop-${id}`)?.scrollIntoView({ block: 'nearest' });
    return;
  }
  if (actie === 'verwijder') {
    if (!await bevestig(`Stop ${i + 1} "${stop.titel}" verwijderen?`, 'Verwijderen')) return;
    p.stops.splice(i, 1);
    opslaan(); renderRoute();
    return;
  }
  if (actie === 'splits') {
    const zinnen = splitsZinnen(stop.verhaal);
    if (zinnen.length < 2) { toast('Te weinig zinnen om te splitsen.'); return; }
    const [a, b] = verdeelGelijk(zinnen, 2);
    stop.verhaal = a.join(' ');
    p.stops.splice(i + 1, 0, nieuweStop({ titel: maakTitel(b.join(' ')), verhaal: b.join(' '), locatieType: stop.locatieType }));
    opslaan(); renderRoute();
    toast('Stop gesplitst. Kies een puzzel voor de nieuwe stop.');
    return;
  }
  if (actie === 'samenvoegen') {
    const volgende = p.stops[i + 1];
    stop.verhaal = `${stop.verhaal}\n\n${volgende.verhaal}`.trim();
    if (!stop.overgang) stop.overgang = volgende.overgang;
    stop.eindletter = (stop.eindletter || '') + (volgende.eindletter || '');
    p.stops.splice(i + 1, 1);
    opslaan(); renderRoute();
    return;
  }
  if (actie === 'kandidaat') {
    stop.antwoord = knop.dataset.w;
    opslaan(); herteken(id);
    return;
  }
  if (actie === 'stdhints') {
    stop.hints = standaardHints(PUZZELS.find(x => x.id === stop.puzzelType));
    opslaan(); herteken(id);
    return;
  }
  if (actie === 'genereer') {
    const pz = PUZZELS.find(x => x.id === stop.puzzelType);
    if (!stop.antwoord.trim()) { toast('Vul eerst een antwoord in.'); return; }
    const g = GENERATOREN[pz.generator];
    const opties = Object.fromEntries(g.opties.map(o => [o.id, o.standaard]));
    const code = g.maak(stop.antwoord, opties);
    stop.opdracht = stop.opdracht.includes('…') ? stop.opdracht.replace('…', code) : `${stop.opdracht}\n\n${code}`.trim();
    opslaan(); herteken(id);
    return;
  }
  if (actie === 'ideeen') {
    suggesties[id] = {
      bron: 'lokaal',
      items: suggereerPuzzels(p, i, 4).map(s => ({
        puzzelType: s.puzzel.id, titel: s.puzzel.naam, opdracht: s.voorstel.opdracht,
        antwoord: s.voorstel.antwoord, waarom: s.reden, hints: standaardHints(s.puzzel)
      }))
    };
    herteken(id);
    return;
  }
  if (actie === 'ai-ideeen') {
    if (!instellingen.apiKey) { openInstellingen('Vul een OpenAI API key in om AI te gebruiken.'); return; }
    knop.disabled = true;
    knop.textContent = '🤖 Bezig…';
    try {
      const items = await aiIdeeen(instellingen, p, i);
      suggesties[id] = { bron: 'ai', items };
      herteken(id);
    } catch (err) {
      toast('AI-fout: ' + err.message);
      knop.disabled = false;
      knop.textContent = '🤖 AI-ideeën';
    }
    return;
  }
  if (actie === 'gebruik-sugg') {
    const it = suggesties[id]?.items[+knop.dataset.j];
    if (!it) return;
    const pz = PUZZELS.find(x => x.id === it.puzzelType);
    if (pz) { stop.puzzelType = pz.id; stop.moeilijkheid = pz.moeilijkheid; }
    stop.opdracht = it.opdracht || stop.opdracht;
    if (it.antwoord) stop.antwoord = it.antwoord;
    const hints = (it.hints || []).filter(h => h && h.trim());
    if (hints.length) stop.hints = [0, 1, 2].map(k => hints[k] || '');
    delete suggesties[id];
    opslaan(); herteken(id);
    toast('Idee toegepast. Pas het gerust aan!');
  }
}

// ---------- Puzzelbank ----------

function renderBank() {
  const sel = $('#bank-cat');
  if (sel.options.length === 1) {
    Object.entries(CATEGORIEEN).forEach(([id, naam]) => sel.add(new Option(naam, id)));
  }
  const zoek = normaliseer($('#bank-zoek').value.trim());
  const cat = sel.value;
  const m = $('#bank-moeilijk').value;
  const loc = $('#bank-loc').checked;
  const p = project();
  const lijst = PUZZELS.filter(pz =>
    (!cat || pz.cat === cat) && (!m || pz.moeilijkheid === +m) && (!loc || pz.locatiegebonden) &&
    (!zoek || normaliseer([pz.naam, pz.uitleg, ...pz.keywords].join(' ')).includes(zoek)));
  const gebruikt = {};
  p.stops.forEach((s, i) => { if (s.puzzelType) (gebruikt[s.puzzelType] ||= []).push(i + 1); });
  const stopOpties = p.stops.map((s, i) => `<option value="${s.id}">Stop ${i + 1}: ${esc(s.titel).slice(0, 30)}</option>`).join('');

  $('#bank-grid').innerHTML = lijst.map(pz => `
    <div class="card bank-kaart">
      <div class="bank-head"><span class="bank-icoon">${pz.icoon}</span>
        <div><h3>${esc(pz.naam)}</h3>
        <span class="muted small">${CATEGORIEEN[pz.cat]} · ${'★'.repeat(pz.moeilijkheid)}${'☆'.repeat(3 - pz.moeilijkheid)} · ±${pz.minuten} min</span></div>
      </div>
      <div class="tags">
        ${pz.locatiegebonden ? '<span class="tag loc">📍 locatiegebonden</span>' : ''}
        ${pz.generator ? '<span class="tag gen">⚙️ generator</span>' : ''}
        ${gebruikt[pz.id] ? `<span class="tag used">gebruikt in stop ${gebruikt[pz.id].join(', ')}</span>` : ''}
      </div>
      <p>${esc(pz.uitleg)}</p>
      <p class="small voorbeeld">“${esc(pz.sjabloon.replace(/\{locatie\}/g, 'de locatie').replace(/\{code\}/g, '…').replace(/\{personage\}/g, 'het personage'))}”</p>
      <p class="small"><b>Tip:</b> ${esc(pz.tip)}</p>
      <p class="small muted">Past bij: ${pz.keywords.slice(0, 7).join(', ')}${pz.materiaal !== '-' ? ` · Materiaal: ${esc(pz.materiaal)}` : ''}</p>
      ${p.stops.length ? `<div class="inline"><select data-bank-stop>${stopOpties}</select><button class="btn btn-secondary klein" data-bank-gebruik="${pz.id}">Gebruik</button></div>` : ''}
    </div>`).join('') || '<p class="muted">Geen puzzels gevonden.</p>';
}

function bankKlik(e) {
  const knop = e.target.closest('[data-bank-gebruik]');
  if (!knop) return;
  const p = project();
  const stopId = knop.parentElement.querySelector('[data-bank-stop]').value;
  const stop = p.stops.find(s => s.id === stopId);
  const pz = PUZZELS.find(x => x.id === knop.dataset.bankGebruik);
  stop.puzzelType = pz.id;
  stop.moeilijkheid = pz.moeilijkheid;
  stop.opdracht = vulSjabloon(pz, stop, stop.antwoord).opdracht;
  stop.hints = standaardHints(pz);
  opslaan();
  renderBank();
  toast(`${pz.naam} toegewezen aan stop ${p.stops.indexOf(stop) + 1}.`);
}

// ---------- Codegenerator ----------

function renderGenerator() {
  const sel = $('#gen-methode');
  if (!sel.options.length) {
    Object.entries(GENERATOREN).forEach(([id, g]) => sel.add(new Option(g.naam, id)));
    renderGenOpties();
    renderSpiek();
  }
  const p = project();
  $('#gen-stop').innerHTML = p.stops.length
    ? p.stops.map((s, i) => `<option value="${s.id}">Stop ${i + 1}: ${esc(s.titel).slice(0, 30)}</option>`).join('')
    : '<option value="">(nog geen stops)</option>';
  renderGenOutput();
}

function renderGenOpties() {
  const g = GENERATOREN[$('#gen-methode').value];
  $('#gen-opties').innerHTML = g.opties.map(o => o.type === 'select'
    ? `<label>${o.label}<select data-opt="${o.id}">${o.keuzes.map(([v, t]) => `<option value="${v}" ${v === o.standaard ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`
    : `<label>${o.label}<input type="number" data-opt="${o.id}" value="${o.standaard}" min="${o.min}" max="${o.max}"></label>`).join('');
}

function genResultaat() {
  const id = $('#gen-methode').value;
  const g = GENERATOREN[id];
  const opties = Object.fromEntries($$('#gen-opties [data-opt]').map(el => [el.dataset.opt, el.value]));
  return { id, g, uit: g.maak($('#gen-tekst').value, opties) };
}

function renderGenOutput() {
  const { g, uit } = genResultaat();
  const out = $('#gen-output');
  if (g.svg) out.innerHTML = uit;
  else out.textContent = uit || '…';
}

function renderSpiek() {
  const morse = Object.entries(MORSE).filter(([k]) => /[A-Z]/.test(k)).map(([k, v]) => `<span><b>${k}</b> ${v}</span>`).join('');
  const t9 = [['2', 'ABC'], ['3', 'DEF'], ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'], ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ']]
    .map(([k, v]) => `<span><b>${k}</b> ${v}</span>`).join('');
  const sq = 'ABCDEFGHIKLMNOPQRSTUVWXYZ';
  const poly = `<table class="poly"><tr><th></th>${[1, 2, 3, 4, 5].map(c => `<th>${c}</th>`).join('')}</tr>${[0, 1, 2, 3, 4].map(r => `<tr><th>${r + 1}</th>${[0, 1, 2, 3, 4].map(c => `<td>${sq[r * 5 + c] === 'I' ? 'I/J' : sq[r * 5 + c]}</td>`).join('')}</tr>`).join('')}</table>`;
  const a1 = ALFABET.split('').map((l, i) => `<span><b>${l}</b> ${i + 1}</span>`).join('');
  $('#spiek').innerHTML = `
    <h3>Morse</h3><div class="spiek-grid">${morse}</div>
    <h3>Vrijmetselaarscode (sleutel)</h3><div class="pigpen-sleutel">${pigpenSleutelSVG()}</div>
    <h3>A = 1</h3><div class="spiek-grid">${a1}</div>
    <h3>Telefoontoetsen</h3><div class="spiek-grid">${t9}</div>
    <h3>Polybius</h3>${poly}`;
}

function genGebruik() {
  const p = project();
  const stop = p.stops.find(s => s.id === $('#gen-stop').value);
  if (!stop) { status('#status-gen', 'Maak eerst stops aan.', 'error'); return; }
  const { id, g, uit } = genResultaat();
  const tekst = $('#gen-tekst').value.trim();
  if (!tekst) { status('#status-gen', 'Typ eerst een tekst.', 'error'); return; }
  const pz = PUZZELS.find(x => x.generator === id);
  if (pz && stop.puzzelType !== pz.id) {
    // Nieuw puzzeltype: begin met een frisse opdracht op basis van het sjabloon.
    stop.puzzelType = pz.id;
    stop.moeilijkheid = pz.moeilijkheid;
    stop.hints = standaardHints(pz);
    stop.opdracht = vulSjabloon(pz, stop, g.svg ? '' : tekst).opdracht;
    if (!g.svg && !stop.opdracht.includes(uit)) stop.opdracht = `${stop.opdracht}\n\n${uit}`.trim();
  } else if (!g.svg) {
    stop.opdracht = stop.opdracht.includes('…') ? stop.opdracht.replace('…', uit) : `${stop.opdracht}\n\n${uit}`.trim();
  }
  if (id !== 'acrostichon') stop.antwoord = tekst;
  opslaan();
  status('#status-gen', `Toegevoegd aan stop ${p.stops.indexOf(stop) + 1} (antwoord: ${tekst}).`, 'success');
}

// ---------- Check ----------

function renderCheck() {
  const p = project();
  if (!p.stops.length) {
    $('#check-tijd').innerHTML = '<p class="muted">Nog geen stops.</p>';
    $('#check-curve').innerHTML = ''; $('#check-mix').innerHTML = ''; $('#check-lijst').innerHTML = '';
    return;
  }
  const a = analyseer(p);
  const pct = v => (a.totaal ? Math.round(v / a.totaal * 100) : 0);
  $('#check-tijd').innerHTML = `
    <div class="tijd-totaal"><b>${a.totaal}</b> min geschat ${p.duur ? `<span class="muted">(doel ${p.duur} min)</span>` : ''}</div>
    <div class="tijd-balk">
      <span class="tb-puzzel" style="width:${pct(a.puzzelTijd)}%" title="Puzzelen">${a.puzzelTijd}′</span>
      <span class="tb-lopen" style="width:${pct(a.looptijd)}%" title="Lopen">${a.looptijd}′</span>
      <span class="tb-lezen" style="width:${pct(a.leestijd)}%" title="Lezen">${a.leestijd}′</span>
    </div>
    <div class="legenda small"><span class="tb-puzzel"></span>puzzelen <span class="tb-lopen"></span>lopen <span class="tb-lezen"></span>lezen</div>
    ${a.eindcode ? `<p class="eindcode ${a.eindcode.ok ? 'ok' : 'nok'}">Eindcode: ${p.stops.map((s, i) => `<span title="Stop ${i + 1}">${esc(s.eindletter || '·')}</span>`).join('')} ${a.eindcode.ok ? '✅' : `≠ ${esc(p.eindwoord)}`}</p>` : ''}`;

  $('#check-curve').innerHTML = p.stops.map((s, i) => {
    const r = verhaalRol(i, p.stops.length).rol;
    const pz = PUZZELS.find(x => x.id === s.puzzelType);
    return `<div class="curve-kolom" title="Stop ${i + 1}: ${esc(s.titel)}\n${pz ? pz.naam : 'geen puzzel'}">
      <div class="curve-bar rol-${ROL_KLEUR[r]}" style="height:${s.moeilijkheid * 30}%"><span>${pz ? pz.icoon : '?'}</span></div>
      <div class="small">${i + 1}</div></div>`;
  }).join('');

  const telling = {};
  p.stops.forEach(s => {
    const pz = PUZZELS.find(x => x.id === s.puzzelType);
    const c = pz ? CATEGORIEEN[pz.cat] : 'Geen puzzel';
    telling[c] = (telling[c] || 0) + 1;
  });
  $('#check-mix').innerHTML = Object.entries(telling).map(([c, n]) => `<span class="tag">${esc(c)}: ${n}</span>`).join(' ');

  $('#check-lijst').innerHTML =
    a.goed.map(t => `<li class="ok">✅ ${esc(t)}</li>`).join('') +
    a.waarschuwingen.map(t => `<li class="warn">⚠️ ${esc(t)}</li>`).join('') +
    (a.waarschuwingen.length ? '' : '<li class="ok">🎉 Geen aandachtspunten. Tijd om het spel buiten te testen!</li>');
}

// ---------- Testspelen ----------

function renderTest() {
  const p = project();
  const scherm = $('#test-scherm');
  if (!p.stops.length) { scherm.innerHTML = '<div class="t-pad"><p>Maak eerst stops om te testen.</p></div>'; return; }

  if (test.index < 0) {
    scherm.innerHTML = `<div class="t-pad t-start">
      <div class="t-logo">🗝️</div>
      <h2>${esc(p.naam)}</h2>
      <p>${esc(p.stad)}${p.thema ? ' · ' + esc(p.thema) : ''}</p>
      <p class="muted">${p.stops.length} locaties · ±${analyseer(p).totaal} min</p>
      <button class="btn btn-primary groot" data-t="start">Start het spel</button>
      <p class="small muted">Testmodus: zo zien spelers je spel. Antwoorden worden gecontroleerd zonder hoofdletters, spaties of leestekens.</p>
    </div>`;
    return;
  }

  if (test.index >= p.stops.length) {
    const min = Math.max(1, Math.round((Date.now() - test.start) / 60000));
    scherm.innerHTML = `<div class="t-pad t-start">
      <div class="t-logo">🏆</div><h2>Einde van de route</h2>
      ${p.eindwoord ? `<p>Vul de eindcode in met je verzamelde letters:</p>
        <input class="t-input" id="t-eind" placeholder="Eindcode"><button class="btn btn-primary" data-t="eind">Controleer</button><p id="t-eind-res"></p>` : '<p>Gefeliciteerd, jullie hebben het spel uitgespeeld!</p>'}
      <p class="muted small">Testduur: ${min} min · ${test.totaalHints} hints gebruikt</p>
      <button class="btn btn-ghost" data-t="opnieuw">Opnieuw</button>
    </div>`;
    return;
  }

  const s = p.stops[test.index];
  const pz = PUZZELS.find(x => x.id === s.puzzelType);
  const hints = s.hints.filter(h => h.trim());
  const verzameld = p.stops.slice(0, test.index).map(x => x.eindletter).filter(Boolean).join('');
  scherm.innerHTML = `
    <div class="t-bar"><span>Stop ${test.index + 1}/${p.stops.length}</span>${verzameld ? `<span>🔑 ${esc(verzameld)}</span>` : ''}</div>
    <div class="t-voortgang"><span style="width:${(test.index / p.stops.length) * 100}%"></span></div>
    <div class="t-pad">
      ${s.locatie ? `<p class="t-loc">📍 ${esc(s.locatie)}</p>` : ''}
      <h2>${esc(s.titel)}</h2>
      <div class="t-verhaal">${esc(s.verhaal).replace(/\n/g, '<br>')}</div>
      <div class="tb-puzzel">
        <div class="t-puzzel-kop">${pz ? pz.icoon + ' ' + esc(pz.naam) : '🧩 Puzzel'}</div>
        <div>${esc(s.opdracht || '(geen opdracht ingevuld)').replace(/\n/g, '<br>')}</div>
        ${pz?.generator === 'pigpen' && s.antwoord ? `<div class="pigpen-preview">${pigpenSVG(s.antwoord)}</div>` : ''}
      </div>
      ${test.hints ? `<div class="t-hints">${hints.slice(0, test.hints).map((h, i) => `<p>💡 <b>Hint ${i + 1}:</b> ${esc(h)}</p>`).join('')}</div>` : ''}
      ${test.opgelost ? `
        <div class="t-goed">✅ Goed! ${s.eindletter ? `Je krijgt letter <b>${esc(s.eindletter)}</b> voor de eindcode.` : ''}</div>
        ${s.overgang ? `<p class="t-overgang">➡️ ${esc(s.overgang)}</p>` : ''}
        <button class="btn btn-primary groot" data-t="volgende">${test.index === p.stops.length - 1 ? 'Naar het einde' : 'Naar de volgende locatie'}</button>` : `
        <input class="t-input" id="t-antwoord" placeholder="Jullie antwoord" autocomplete="off">
        <p class="t-fout" id="t-fout">${test.fout ? '❌ Helaas, dat is niet goed.' : ''}</p>
        <div class="btn-row">
          <button class="btn btn-primary" data-t="check">Controleer</button>
          ${test.hints < hints.length ? `<button class="btn btn-ghost" data-t="hint">Hint (${hints.length - test.hints})</button>` : ''}
          <button class="btn btn-ghost" data-t="skip" title="Alleen in testmodus">Overslaan</button>
        </div>`}
    </div>`;
  $('#t-antwoord')?.focus();
}

function testKlik(e) {
  const k = e.target.closest('[data-t]');
  if (!k) return;
  const p = project();
  const a = k.dataset.t;
  if (a === 'start') { test = { index: 0, hints: 0, fout: 0, opgelost: false, start: Date.now(), totaalHints: 0 }; }
  if (a === 'opnieuw') { test.index = -1; }
  if (a === 'hint') { test.hints++; test.totaalHints++; }
  if (a === 'skip' || a === 'volgende') { test.index++; test.hints = 0; test.fout = 0; test.opgelost = false; }
  if (a === 'check') {
    const s = p.stops[test.index];
    const invoer = normaliseerAntwoord($('#t-antwoord').value);
    const goed = !s.antwoord.trim() || s.antwoord.split('|').some(x => normaliseerAntwoord(x) === invoer);
    if (goed) test.opgelost = true; else test.fout++;
  }
  if (a === 'eind') {
    const ok = normaliseerAntwoord($('#t-eind').value) === normaliseerAntwoord(p.eindwoord);
    $('#t-eind-res').innerHTML = ok ? '🎉 <b>Correct! De stad is gered.</b>' : '❌ Nog niet goed…';
    return;
  }
  renderTest();
}

// ---------- Export ----------

function renderExport() {
  const p = project();
  $('#draaiboek').innerHTML = `
    <h1>${esc(p.naam)}</h1>
    <p class="meta">${esc(p.stad)} · ${esc(p.thema)} · ${esc(p.doelgroep || 'iedereen')} · ±${p.stops.length ? analyseer(p).totaal : 0} min${p.eindwoord ? ` · eindcode <b>${esc(p.eindwoord)}</b>` : ''}</p>
    ${p.stops.map((s, i) => {
      const pz = PUZZELS.find(x => x.id === s.puzzelType);
      return `<section class="db-stop">
        <h2>Stop ${i + 1}: ${esc(s.titel)} <small>${verhaalRol(i, p.stops.length).rol}</small></h2>
        <p class="meta">📍 ${esc(s.locatie || '—')}${s.locatieDetails ? ` · ${esc(s.locatieDetails)}` : ''}</p>
        <div class="db-verhaal">${esc(s.verhaal).replace(/\n/g, '<br>')}</div>
        <h3>${pz ? pz.icoon + ' ' + esc(pz.naam) : 'Puzzel'} <small>${'★'.repeat(s.moeilijkheid)}</small></h3>
        <p>${esc(s.opdracht).replace(/\n/g, '<br>')}</p>
        ${pz?.generator === 'pigpen' && s.antwoord ? `<div class="pigpen-preview">${pigpenSVG(s.antwoord)}</div>` : ''}
        <p><b>Antwoord:</b> ${esc(s.antwoord || '—')}${s.eindletter ? ` · <b>Eindletter:</b> ${esc(s.eindletter)}` : ''}</p>
        ${s.hints.some(h => h.trim()) ? `<ol class="db-hints">${s.hints.filter(h => h.trim()).map(h => `<li>${esc(h)}</li>`).join('')}</ol>` : ''}
        ${s.overgang ? `<p>➡️ ${esc(s.overgang)}</p>` : ''}
        ${s.notities ? `<p class="db-notitie">📝 ${esc(s.notities)}</p>` : ''}
      </section>`;
    }).join('') || '<p class="muted">Nog geen stops.</p>'}`;
}

function download(naam, inhoud, type) {
  const blob = new Blob([inhoud], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = naam;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const bestandsnaam = () => (project().naam || 'stadspel').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'stadspel';

function importeer(bestand) {
  const r = new FileReader();
  r.onload = () => {
    try {
      const data = JSON.parse(r.result);
      if (!Array.isArray(data.stops)) throw new Error('Geen geldig projectbestand.');
      const p = nieuwProject({ ...data, id: uid(), gewijzigd: Date.now() });
      p.stops = data.stops.map(s => nieuweStop({ ...s, id: uid(), hints: [0, 1, 2].map(i => (s.hints || [])[i] || '') }));
      projecten.push(p);
      kiesProject(p.id);
      status('#status-export', `"${p.naam}" geïmporteerd.`, 'success');
    } catch (e) {
      status('#status-export', 'Import mislukt: ' + e.message, 'error');
    }
  };
  r.readAsText(bestand);
}

// ---------- Events ----------

function koppel() {
  $('#tabs').addEventListener('click', e => {
    const b = e.target.closest('button[data-tab]');
    if (b) wisselTab(b.dataset.tab);
  });

  // projectvelden
  $$('[data-p]').forEach(el => el.addEventListener('input', () => {
    const p = project();
    p[el.dataset.p] = el.dataset.num !== undefined ? +el.value : el.value;
    opslaan();
    if (el.dataset.p === 'verhaal') updateVerhaalStats();
    if (['naam', 'stad'].includes(el.dataset.p)) renderProjectSelect();
  }));

  $('#project-select').addEventListener('change', e => kiesProject(e.target.value));
  $('#btn-nieuw').addEventListener('click', () => {
    const p = nieuwProject();
    projecten.push(p);
    kiesProject(p.id);
    wisselTab('verhaal');
    $('[data-p="naam"]').select();
  });
  $('#btn-dupliceer').addEventListener('click', () => {
    const kopie = JSON.parse(JSON.stringify(project()));
    kopie.id = uid(); kopie.naam += ' (kopie)';
    kopie.stops.forEach(s => { s.id = uid(); });
    projecten.push(kopie);
    kiesProject(kopie.id);
    toast('Project gedupliceerd.');
  });
  $('#btn-verwijder-project').addEventListener('click', async () => {
    if (!await bevestig(`Project "${project().naam}" definitief verwijderen?`, 'Verwijderen')) return;
    projecten = projecten.filter(p => p.id !== actiefId);
    if (!projecten.length) projecten.push(nieuwProject());
    kiesProject(projecten[0].id);
  });

  $('#btn-voorbeeld').addEventListener('click', async () => {
    const p = project();
    if (p.verhaal.trim() && !await bevestig('Huidig verhaal vervangen door het voorbeeld?', 'Vervangen')) return;
    Object.assign(p, {
      verhaal: VOORBEELD_VERHAAL,
      naam: p.naam === 'Nieuw stadspel' || p.naam === 'Mijn eerste stadspel' ? 'De Verdwenen Sleutel' : p.naam,
      thema: p.thema || 'historisch mysterie, Rampjaar 1672',
      eindwoord: p.eindwoord || 'POORT'
    });
    opslaan(); renderProjectSelect(); renderVerhaal();
  });
  $('#btn-versnipper').addEventListener('click', versnipper);
  $('#btn-ai-versnipper').addEventListener('click', aiVersnipperen);
  $('#btn-verdeel-eindwoord').addEventListener('click', () => verdeelEindwoord(project()));

  // route
  $('#stops').addEventListener('input', routeInvoer);
  $('#stops').addEventListener('change', routeInvoer);
  $('#stops').addEventListener('click', routeKlik);
  $('#btn-stop-toevoegen').addEventListener('click', () => {
    const s = nieuweStop({ titel: `Stop ${project().stops.length + 1}` });
    project().stops.push(s);
    opslaan(); renderRoute();
    $(`#stop-${s.id}`).scrollIntoView({ behavior: 'smooth' });
  });
  $('#btn-alles-in').addEventListener('click', () => { project().stops.forEach(s => ingeklapt.add(s.id)); renderRoute(); });
  $('#btn-alles-uit').addEventListener('click', () => { ingeklapt.clear(); renderRoute(); });

  // bank
  ['#bank-zoek', '#bank-cat', '#bank-moeilijk', '#bank-loc'].forEach(s => $(s).addEventListener('input', renderBank));
  $('#bank-grid').addEventListener('click', bankKlik);

  // generator
  $('#gen-methode').addEventListener('change', () => { renderGenOpties(); renderGenOutput(); });
  $('#gen-tekst').addEventListener('input', renderGenOutput);
  $('#gen-opties').addEventListener('input', renderGenOutput);
  $('#gen-kopieer').addEventListener('click', () => {
    navigator.clipboard.writeText($('#gen-output').textContent).then(() => toast('Gekopieerd.'));
  });
  $('#gen-gebruik').addEventListener('click', genGebruik);

  // test
  $('#test-scherm').addEventListener('click', testKlik);
  $('#test-scherm').addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    if (e.target.id === 't-antwoord') $('[data-t="check"]').click();
    if (e.target.id === 't-eind') $('[data-t="eind"]').click();
  });

  // export
  $('#exp-print').addEventListener('click', () => { renderExport(); window.print(); });
  $('#exp-md').addEventListener('click', () => download(`${bestandsnaam()}.md`, naarMarkdown(project()), 'text/markdown'));
  $('#exp-json').addEventListener('click', () => download(`${bestandsnaam()}.json`, JSON.stringify(project(), null, 2), 'application/json'));
  $('#exp-kopieer').addEventListener('click', () => navigator.clipboard.writeText(naarMarkdown(project())).then(() => toast('Draaiboek gekopieerd.')));
  $('#exp-import').addEventListener('change', e => { if (e.target.files[0]) importeer(e.target.files[0]); e.target.value = ''; });

  // instellingen
  $('#btn-instellingen').addEventListener('click', () => openInstellingen());
  $('#instellingen').addEventListener('close', () => {
    instellingen.apiKey = $('#set-key').value.trim();
    instellingen.model = $('#set-model').value.trim() || 'gpt-4o-mini';
    opslag.set(OPSLAG.instellingen, JSON.stringify(instellingen));
    updateBadges();
    renderView();
  });
}

laad();
koppel();
if (ingesloten) {
  document.body.classList.add('ingesloten');
  $('#ingesloten-melding').hidden = false;
}
renderProjectSelect();
renderVerhaal();
updateBadges();
