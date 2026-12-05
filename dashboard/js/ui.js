/* HQ dashboard: bouwstenen. Iconen, dialogen, formulieren, meldingen, kanban, grafiek, kaart, AI. */
(() => {
'use strict';
const HQ = window.HQ;
const {esc} = HQ.u;

/* ---------- iconen ---------- */
const P = {
  plus: 'M12 5v14M5 12h14', x: 'M6 6l12 12M18 6 6 18', check: 'M5 12.5l4.5 4.5L19 7',
  edit: 'M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4', trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  search: 'M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14zM20 20l-4.2-4.2',
  pin: 'M12 21s-7-6.1-7-11a7 7 0 0 1 14 0c0 4.9-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  spark: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1', ext: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6', cal: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7', dice: 'M5 5h14v14H5zM9 9h.01M15 15h.01M15 9h.01M9 15h.01M12 12h.01',
  down: 'M12 4v11M7 10l5 5 5-5M5 20h14', up: 'M12 20V9M7 14l5-5 5 5M5 4h14', more: 'M5 12h.01M12 12h.01M19 12h.01',
  left: 'M15 6l-6 6 6 6', right: 'M9 6l6 6-6 6', list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  route: 'M6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 16V9a3 3 0 0 1 3-3h7M18 8v7a3 3 0 0 1-3 3H8',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  cart: 'M3 4h2l2.4 11h10.2L20 8H6.2M9 20h.01M17 20h.01', shuffle: 'M4 7h3c5 0 5 10 10 10h3M17 14l3 3-3 3M4 17h3c1.6 0 2.7-1 3.6-2.3M13.4 9.3C14.3 8 15.4 7 17 7h3M17 4l3 3-3 3'
};
HQ.icon = (n, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P[n] || ''}"/></svg>`;

/* ---------- dialogen ---------- */
const coarse = () => window.matchMedia && matchMedia('(pointer:coarse)').matches;
HQ.modal = function ({title, body = '', foot = '', wide = false, onClose}) {
  const root = document.getElementById('modal-root');
  const ov = document.createElement('div');
  ov.className = 'ov';
  ov.innerHTML = `<div class="dlg${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}" tabindex="-1">
    <div class="dlg-h"><h2>${esc(title)}</h2><button class="btn ghost ic" data-close aria-label="Sluiten">${HQ.icon('x')}</button></div>
    <div class="dlg-b">${body}</div>${foot ? `<div class="dlg-f">${foot}</div>` : ''}</div>`;
  const prev = document.activeElement;
  root.appendChild(ov);
  const dlg = ov.firstElementChild;
  let closed = false;
  const onKey = e => { if (e.key === 'Escape' && root.lastElementChild === ov) { e.preventDefault(); close(); } };
  function close() {
    if (closed) return;
    closed = true;
    ov.remove();
    document.removeEventListener('keydown', onKey);
    try { if (prev && prev.focus && document.contains(prev)) prev.focus({preventScroll: true}); } catch (e) { /* niets */ }
    if (onClose) onClose();
  }
  document.addEventListener('keydown', onKey);
  let downOnOv = false;
  ov.addEventListener('pointerdown', e => { downOnOv = e.target === ov; });
  ov.addEventListener('click', e => {
    if (e.target === ov && downOnOv) close();
    else if (e.target.closest('[data-close]')) close();
  });
  setTimeout(() => {
    const f = dlg.querySelector('[autofocus]') || (!coarse() && dlg.querySelector('.dlg-b input:not([type=checkbox]):not([type=hidden]):not([readonly]), .dlg-b textarea:not([readonly]), .dlg-b select'));
    try { (f || dlg).focus({preventScroll: true}); } catch (e) { /* niets */ }
  }, 30);
  return {el: dlg, ov, close, $: s => dlg.querySelector(s), $$: s => [...dlg.querySelectorAll(s)]};
};

HQ.fields = function (defs, vals = {}) {
  return `<div class="fg">${defs.map(f => {
    const v = vals[f.name] ?? f.value ?? '';
    const id = 'f-' + f.name;
    const cls = f.full || f.type === 'textarea' ? 'full' : '';
    if (f.type === 'checkbox') return `<label class="cb ${cls}"><input type="checkbox" name="${f.name}" id="${id}"${v ? ' checked' : ''}> ${esc(f.label)}</label>`;
    if (f.type === 'html') return `<div class="${cls}">${f.html}</div>`;
    let input;
    if (f.type === 'select') {
      input = `<select name="${f.name}" id="${id}">${f.options.map(o => {
        const ov = typeof o === 'object' ? o.v : o, ol = typeof o === 'object' ? o.l : o;
        return `<option value="${esc(ov)}"${String(ov) === String(v) ? ' selected' : ''}>${esc(ol)}</option>`;
      }).join('')}</select>`;
    } else if (f.type === 'textarea') {
      input = `<textarea name="${f.name}" id="${id}" rows="${f.rows || 3}" placeholder="${esc(f.ph || '')}">${esc(v)}</textarea>`;
    } else {
      input = `<input type="${f.type || 'text'}" name="${f.name}" id="${id}" value="${esc(v)}"${f.ph ? ` placeholder="${esc(f.ph)}"` : ''}${f.step ? ` step="${f.step}"` : ''}${f.min !== undefined ? ` min="${f.min}"` : ''}${f.max !== undefined ? ` max="${f.max}"` : ''}${f.type === 'number' ? ' inputmode="decimal"' : ''}${f.list ? ` list="${f.list}"` : ''} autocomplete="off">`;
    }
    return `<label class="${cls}" for="${id}">${esc(f.label)}${input}${f.hint ? `<span class="note">${esc(f.hint)}</span>` : ''}</label>`;
  }).join('')}</div>`;
};
HQ.readFields = function (el, defs) {
  const out = {};
  for (const f of defs) {
    if (f.type === 'html') continue;
    const inp = el.querySelector(`[name="${f.name}"]`);
    if (!inp) continue;
    if (f.type === 'checkbox') out[f.name] = inp.checked;
    else if (f.type === 'number') out[f.name] = inp.value === '' ? null : parseFloat(inp.value);
    else out[f.name] = inp.value.trim();
  }
  return out;
};
HQ.editDialog = function ({title, fields, values = {}, onSave, onDelete, saveLabel = 'Bewaren', extra = '', wide = false, after}) {
  const m = HQ.modal({title, wide,
    body: `<form class="ed" novalidate>${HQ.fields(fields, values)}${extra}<button type="submit" hidden></button></form>`,
    foot: `${onDelete ? `<button class="btn danger left" data-del>${HQ.icon('trash')} Verwijderen</button>` : ''}<button class="btn" data-close>Annuleren</button><button class="btn pri" data-save>${esc(saveLabel)}</button>`});
  const form = m.$('form');
  const save = () => {
    const vals = HQ.readFields(form, fields);
    const missing = fields.find(f => f.req && (vals[f.name] === '' || vals[f.name] === null || vals[f.name] === undefined));
    if (missing) {
      const i = form.querySelector(`[name="${missing.name}"]`);
      i.setAttribute('aria-invalid', 'true');
      i.focus();
      HQ.toast('Vul "' + missing.label + '" in.');
      return;
    }
    vals._s = undefined;   /* een bewerkt voorbeeld wordt van jou: wissen laat het staan */
    if (onSave(vals, m) !== false) m.close();
  };
  form.addEventListener('submit', e => { e.preventDefault(); save(); });
  m.$('[data-save]').addEventListener('click', save);
  if (onDelete) m.$('[data-del]').addEventListener('click', () => { m.close(); onDelete(); });
  if (after) after(m);
  return m;
};
HQ.confirm = (text, {ok = 'OK', danger = false, title = 'Zeker weten?'} = {}) => new Promise(res => {
  let done = false;
  const m = HQ.modal({title, body: `<p style="margin:0">${esc(text)}</p>`,
    foot: `<button class="btn" data-no>Annuleren</button><button class="btn ${danger ? 'danger' : 'pri'}" data-yes>${esc(ok)}</button>`,
    onClose: () => { if (!done) res(false); }});
  m.$('[data-no]').onclick = () => { done = true; m.close(); res(false); };
  m.$('[data-yes]').onclick = () => { done = true; m.close(); res(true); };
});

/* ---------- meldingen ---------- */
HQ.toast = function (text, {action, ms = 4200} = {}) {
  const box = document.getElementById('toasts');
  if (!box) return;
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = `<span>${esc(text)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
  if (action) t.querySelector('button').onclick = () => { t.remove(); action.fn(); };
  box.appendChild(t);
  while (box.children.length > 3) box.firstElementChild.remove();
  setTimeout(() => t.remove(), action ? Math.max(ms, 7000) : ms);
};
HQ.removeWithUndo = function (doc, getArr, id, label = 'Item') {
  let idx = -1, item = null;
  HQ.mutate(doc, d => { const a = getArr(d); idx = a.findIndex(x => x.id === id); if (idx >= 0) item = a.splice(idx, 1)[0]; });
  if (item) HQ.toast(label + ' verwijderd.', {action: {label: 'Ongedaan maken', fn: () => HQ.mutate(doc, d => { const a = getArr(d); a.splice(Math.min(idx, a.length), 0, item); })}});
};

/* ---------- kopiëren, bestanden ---------- */
HQ.copy = async function (text, msg = 'Gekopieerd.') {
  try { await navigator.clipboard.writeText(text); HQ.toast(msg); return true; } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
    ta.remove();
    HQ.toast(ok ? msg : 'Kopiëren lukte niet. Selecteer de tekst en kopieer zelf.');
    return ok;
  }
};
HQ.showText = function (title, text, note = 'Kopieer deze tekst en bewaar hem waar je wil.') {
  const m = HQ.modal({title, wide: true, body: `<p class="note">${esc(note)}</p><textarea class="pre" rows="14" readonly style="width:100%;max-height:none">${esc(text)}</textarea>`,
    foot: `<button class="btn" data-close>Sluiten</button><button class="btn pri" data-copy>${HQ.icon('copy')} Kopieer</button>`});
  m.$('[data-copy]').onclick = () => HQ.copy(text);
};
HQ.download = function (name, text, type = 'application/json') {
  if (HQ.IN_CLAUDE) { HQ.showText(name, text, 'Downloaden kan niet in deze weergave. Kopieer de tekst en bewaar hem in een bestand.'); return; }
  try {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], {type}));
    a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  } catch (e) { HQ.showText(name, text); }
};
HQ.readFile = file => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsText(file); });
HQ.pickFile = (accept, cb) => {
  const i = document.createElement('input');
  i.type = 'file'; i.accept = accept; i.style.display = 'none';
  i.onchange = async () => { const f = i.files && i.files[0]; i.remove(); if (f) cb(await HQ.readFile(f), f); };
  document.body.appendChild(i); i.click();
};
HQ.extractJSON = function (text) {
  if (text && typeof text === 'object') return text;
  let s = String(text ?? '').trim();
  if (!s) throw new Error('Leeg antwoord.');
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  try { return JSON.parse(s); } catch (e) { /* verder zoeken */ }
  const a = s.search(/[[{]/), b = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'));
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { /* niets */ } }
  throw new Error('Ik vond geen geldige JSON in het antwoord.');
};
HQ.parseCSV = function (text) {
  text = String(text || '').replace(/^﻿/, '');
  const first = text.split('\n')[0] || '';
  const sep = first.split(';').length > first.split(',').length ? ';' : ',';
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  const head = (rows.shift() || []).map(h => h.trim());
  return rows.filter(r => r.some(x => x !== '')).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
};

/* ---------- kanban met slepen (muis en aanraken) ---------- */
HQ.placeCard = function (cards, id, toCol, index, key = 'col') {
  const card = cards.find(c => c.id === id);
  if (!card) return null;
  const inCol = cards.filter(c => c[key] === toCol && c.id !== id).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  inCol.splice(Math.max(0, Math.min(index, inCol.length)), 0, card);
  card[key] = toCol;
  inCol.forEach((c, i) => { c.order = (i + 1) * 10; });
  return card;
};
const boardScroll = {};
HQ.kanban = function (host, o) {
  const cols = o.columns;
  const byCol = Object.fromEntries(cols.map(c => [c.id, []]));
  const first = cols[0] && cols[0].id;
  o.cards.forEach(c => { const k = byCol[o.colOf(c)] ? o.colOf(c) : first; if (k) byCol[k].push(c); });
  Object.values(byCol).forEach(a => a.sort((x, y) => (x.order ?? 0) - (y.order ?? 0)));
  host.innerHTML = `<div class="board">${cols.map(col => {
    const cs = byCol[col.id];
    const s = o.colSum ? o.colSum(cs, col) : '';
    return `<section class="col" data-col="${esc(col.id)}" aria-label="${esc(col.title)}">
      <header class="col-h"><span class="dot" style="color:${esc(col.color || 'var(--mute)')}"></span><b>${esc(col.title)}</b><span class="n">${cs.length}</span>${s ? `<span class="sum">${s}</span>` : ''}${o.onColMenu ? `<button class="btn ghost ic sm" data-colmenu aria-label="Kolom ${esc(col.title)} aanpassen">${HQ.icon('more')}</button>` : ''}</header>
      <div class="cards">${cs.map(c => `<article class="card" tabindex="0" data-id="${esc(c.id)}">${o.render(c)}</article>`).join('')}</div>
      ${o.onAdd ? `<button class="add-card" data-add>+ Kaart</button>` : ''}
    </section>`;
  }).join('')}${o.onAddCol ? '<button class="add-col" data-addcol>+ Kolom</button>' : ''}</div>`;
  const board = host.firstElementChild;
  if (o.key && boardScroll[o.key]) board.scrollLeft = boardScroll[o.key];
  board.addEventListener('scroll', () => { if (o.key) boardScroll[o.key] = board.scrollLeft; }, {passive: true});

  let drag = null, justDragged = 0;
  const onMove = e => {
    if (!drag || e.pointerId !== drag.pid) return;
    const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    drag.x = e.clientX; drag.y = e.clientY;
    if (!drag.started) {
      if (drag.touch) { if (Math.hypot(dx, dy) > 10) cleanup(false); return; }
      if (Math.hypot(dx, dy) < 6) return;
      start();
    }
    if (e.cancelable) e.preventDefault();
    place();
  };
  const onUp = e => { if (drag && e.pointerId === drag.pid) cleanup(true); };
  const onCancel = e => { if (drag && e.pointerId === drag.pid) cleanup(false); };
  function start() {
    if (!drag.card.isConnected) { cleanup(false); return; }   /* bord intussen opnieuw getekend */
    HQ.dragging = true;
    const r = drag.card.getBoundingClientRect();
    const g = drag.card.cloneNode(true);
    g.classList.add('drag-ghost');
    g.style.width = r.width + 'px'; g.style.left = r.left + 'px'; g.style.top = r.top + 'px';
    document.body.appendChild(g);
    drag.ghost = g; drag.offX = drag.x0 - r.left; drag.offY = drag.y0 - r.top;
    drag.ph = document.createElement('div');
    drag.ph.className = 'ph';
    drag.ph.style.height = r.height + 'px';
    drag.card.after(drag.ph);
    drag.card.style.display = 'none';
    drag.started = true;
    document.body.classList.add('dragging-on');
    if (drag.touch && navigator.vibrate) { try { navigator.vibrate(12); } catch (e) { /* niets */ } }
    tick();
  }
  function place() {
    drag.ghost.style.left = (drag.x - drag.offX) + 'px';
    drag.ghost.style.top = (drag.y - drag.offY) + 'px';
    const el = document.elementFromPoint(drag.x, drag.y);
    const col = el && el.closest && el.closest('.col');
    if (!col || !board.contains(col)) return;
    const list = col.querySelector('.cards');
    let before = null;
    for (const c of list.querySelectorAll('.card')) {
      if (c === drag.card) continue;
      const r = c.getBoundingClientRect();
      if (drag.y < r.top + r.height / 2) { before = c; break; }
    }
    if (before) { if (drag.ph.nextElementSibling !== before) list.insertBefore(drag.ph, before); }
    else if (drag.ph.parentNode !== list || drag.ph.nextElementSibling) list.appendChild(drag.ph);
  }
  function tick() {
    if (!drag || !drag.started) return;
    const br = board.getBoundingClientRect();
    if (drag.x < br.left + 46) board.scrollLeft -= 12;
    else if (drag.x > br.right - 46) board.scrollLeft += 12;
    if (drag.y < 70) window.scrollBy(0, -10);
    else if (drag.y > innerHeight - 70) window.scrollBy(0, 10);
    drag.raf = requestAnimationFrame(tick);
  }
  function cleanup(commit) {
    const d = drag;
    drag = null;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    if (!d) return;
    clearTimeout(d.timer);
    if (!d.started) return;
    cancelAnimationFrame(d.raf);
    d.ghost.remove();
    document.body.classList.remove('dragging-on');
    justDragged = Date.now();
    const list = d.ph.parentNode;
    const col = list && list.closest('.col');
    let index = 0;
    if (list) for (const n of list.children) { if (n === d.ph) break; if (n.classList.contains('card') && n !== d.card) index++; }
    d.ph.remove();
    d.card.style.display = '';
    HQ.dragging = false;
    if (commit && col) o.onMove(d.id, col.dataset.col, index);
    HQ.dragEnd();
  }
  board.addEventListener('pointerdown', e => {
    const card = e.target.closest('.card');
    if (!card || (e.pointerType === 'mouse' && e.button !== 0) || e.target.closest('a,button,input,select,textarea')) return;
    if (drag) cleanup(false);
    drag = {id: card.dataset.id, card, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, pid: e.pointerId, touch: e.pointerType !== 'mouse', started: false};
    window.addEventListener('pointermove', onMove, {passive: false});
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    if (drag.touch) {
      const d = drag;
      d.timer = setTimeout(() => { if (drag === d && !d.started) start(); }, 300);
    }
  });
  board.addEventListener('touchmove', e => { if (drag && drag.started) e.preventDefault(); }, {passive: false});
  board.addEventListener('contextmenu', e => { if (e.target.closest('.card') && (drag || Date.now() - justDragged < 600)) e.preventDefault(); });
  board.addEventListener('click', e => {
    if (Date.now() - justDragged < 300) return;
    const colEl = e.target.closest('.col');
    if (e.target.closest('[data-add]') && colEl) return o.onAdd(colEl.dataset.col);
    if (e.target.closest('[data-colmenu]') && colEl) return o.onColMenu(cols.find(c => c.id === colEl.dataset.col));
    if (e.target.closest('[data-addcol]')) return o.onAddCol();
    const card = e.target.closest('.card');
    if (card && !e.target.closest('a,button')) o.onOpen(card.dataset.id);
  });
  board.addEventListener('keydown', e => {
    const card = e.target.closest('.card');
    if (!card) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); o.onOpen(card.dataset.id); }
    if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      const ci = cols.findIndex(c => c.id === card.closest('.col').dataset.col);
      const ni = ci + (e.key === 'ArrowLeft' ? -1 : 1);
      if (cols[ni]) o.onMove(card.dataset.id, cols[ni].id, 0);
    }
  });
};

/* kolommen beheren (Trello-stijl) */
HQ.COLORS = ['#d63b23', '#f3a817', '#0e8255', '#0c6a71', '#2e54cc', '#b52f6c', '#6b5bd6', '#6c7078'];
HQ.columnDialog = function ({col, cols, cards, onSave, onDelete, kinds}) {
  const isNew = !col;
  const c = col || {id: HQ.u.uid('c'), title: '', color: HQ.COLORS[cols.length % HQ.COLORS.length]};
  const count = cards ? cards.length : 0;
  HQ.editDialog({
    title: isNew ? 'Nieuwe kolom' : 'Kolom aanpassen',
    fields: [
      {name: 'title', label: 'Naam', req: true, full: true},
      {name: 'color', label: 'Kleur', type: 'select', options: HQ.COLORS.map((x, i) => ({v: x, l: ['Vermiljoen', 'Honing', 'Groen', 'Teal', 'Kobalt', 'Magenta', 'Paars', 'Grijs'][i]}))},
      ...(kinds ? [{name: 'kind', label: 'Soort', type: 'select', options: kinds, value: c.kind || 'open'}] : []),
      ...(isNew ? [] : [{name: 'pos', label: 'Positie', type: 'select', options: cols.map((x, i) => ({v: i, l: (i + 1) + '. ' + x.title})), value: cols.findIndex(x => x.id === c.id)}])
    ],
    values: c,
    onSave: v => { onSave(Object.assign({}, c, {title: v.title, color: v.color}, kinds ? {kind: v.kind} : {}), v.pos === undefined ? undefined : +v.pos); },
    onDelete: isNew ? null : async () => {
      if (cols.length <= 1) { HQ.toast('Een bord heeft minstens één kolom nodig.'); return; }
      if (count && !(await HQ.confirm(`Deze kolom bevat ${count} kaart(en). Die verhuizen naar de eerste andere kolom.`, {ok: 'Kolom verwijderen', danger: true}))) return;
      onDelete(c);
    }
  });
};

/* ---------- staafgrafiek ---------- */
HQ.bars = function (box, rows, {fmt = v => v, hiKey} = {}) {
  let svg = box.querySelector('svg');
  if (!svg) { svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); box.appendChild(svg); }
  svg.setAttribute('role', 'img');
  const draw = () => {
    const W = box.clientWidth, H = box.clientHeight;
    if (!W || !H) return;
    const top = 24, bottom = 26, n = Math.max(1, rows.length);
    const max = Math.max(1, ...rows.map(r => r.v));
    const slot = W / n, bw = Math.max(5, Math.min(48, slot * 0.66));
    const narrow = W < 520;
    const maxI = rows.findIndex(r => r.v === max);
    const hiI = rows.findIndex(r => r.k === hiKey);
    let s = `<line x1="0" x2="${W}" y1="${H - bottom + .5}" y2="${H - bottom + .5}" style="stroke:var(--rule2)"/>`;
    rows.forEach((r, i) => {
      const h = (H - top - bottom) * (Math.max(0, r.v) / max);
      const x = slot * i + (slot - bw) / 2, y = H - bottom - h;
      const hi = i === hiI;
      s += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="3" style="fill:${hi ? 'var(--acc)' : 'var(--rule2)'}"><title>${esc(r.title || r.label)}: ${esc(fmt(r.v))}</title></rect>`;
      if (!narrow || (n - 1 - i) % 2 === 0) s += `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 7}" text-anchor="middle">${esc(r.label)}</text>`;
      const showVal = i === hiI || (i === maxI && (hiI < 0 || Math.abs(maxI - hiI) > 1));
      if (showVal) s += `<text class="val" x="${clampX(x + bw / 2, W)}" y="${(y - 8).toFixed(1)}" text-anchor="middle">${esc(fmt(r.v))}</text>`;
    });
    svg.innerHTML = s;
  };
  const clampX = (x, W) => Math.max(34, Math.min(W - 34, x)).toFixed(1);
  if (box._ro) box._ro.disconnect();
  box._ro = new ResizeObserver(draw);
  box._ro.observe(box);
  draw();
};

/* ---------- kaart van België ---------- */
HQ.CITIES = [['Brussel', 50.8467, 4.3525], ['Antwerpen', 51.2194, 4.4025], ['Gent', 51.0543, 3.7174], ['Brugge', 51.2093, 3.2247],
  ['Oostende', 51.2154, 2.9286], ['Leuven', 50.8798, 4.7005], ['Mechelen', 51.0259, 4.4776], ['Hasselt', 50.9307, 5.3325],
  ['Kortrijk', 50.8279, 3.2649], ['Luik', 50.6326, 5.5797], ['Namen', 50.4674, 4.872], ['Bergen', 50.4542, 3.9567],
  ['Charleroi', 50.4108, 4.4446], ['Aarlen', 49.6833, 5.8167], ['Bastenaken', 50.0034, 5.7189], ['Ieper', 50.8503, 2.885],
  ['Turnhout', 51.3227, 4.9447], ['Dinant', 50.2606, 4.9122], ['Eupen', 50.628, 6.035]];
function inRing(x, y, r) {
  let ins = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) ins = !ins;
  }
  return ins;
}
HQ.provinceOf = function (lat, lng, tolKm = 0) {
  const geo = window.HQ_GEO;
  if (!geo || !isFinite(lat) || !isFinite(lng)) return '';
  for (const f of geo.prov.features) for (const poly of f.geometry.coordinates) {
    if (inRing(lng, lat, poly[0]) && !poly.slice(1).some(h => inRing(lng, lat, h))) return f.properties.n;
  }
  if (!tolKm) return '';
  let best = '', bd = Infinity;
  const kx = 111.32 * Math.cos(lat * Math.PI / 180);
  for (const f of geo.prov.features) for (const poly of f.geometry.coordinates) for (const p of poly[0]) {
    const d = Math.hypot((p[0] - lng) * kx, (p[1] - lat) * 110.57);
    if (d < bd) { bd = d; best = f.properties.n; }
  }
  return bd <= tolKm ? best : '';
};
HQ.distKm = (a, b) => {
  const R = 6371, t = Math.PI / 180;
  const dLat = (b[0] - a[0]) * t, dLng = (b[1] - a[1]) * t;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * t) * Math.cos(b[0] * t) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
HQ.baseMap = function (el, {center = [50.55, 4.65], zoom = 7.5, labels = true} = {}) {
  if (!window.L) { el.innerHTML = '<p class="empty" style="padding:16px">De kaart kon niet laden.</p>'; return null; }
  const map = L.map(el, {zoomSnap: 0.5, minZoom: 6.5, maxZoom: 18, maxBounds: [[48.6, 0.8], [52.5, 8.2]], maxBoundsViscosity: 0.7, attributionControl: true});
  map.attributionControl.setPrefix('');
  map.setView(center, zoom);
  const geo = window.HQ_GEO;
  if (geo) {
    L.geoJSON(geo.nb, {interactive: false, style: {className: 'geo-nb', weight: 0.8, opacity: 1, fillOpacity: 1}}).addTo(map);
    L.geoJSON(geo.prov, {interactive: false, style: {className: 'geo-prov', weight: 1, opacity: 1, fillOpacity: 1}}).addTo(map);
    map.attributionControl.addAttribution('Grenzen: Natural Earth');
  }
  if (labels) HQ.CITIES.forEach(([n, la, ln]) => L.marker([la, ln], {interactive: false, keyboard: false,
    icon: L.divIcon({className: 'city-lbl', html: esc(n), iconSize: null, iconAnchor: [-4, 6]})}).addTo(map));
  if (!HQ.IN_CLAUDE && /^https?:$/.test(location.protocol)) {
    const tl = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 19, attribution: '© OpenStreetMap-bijdragers'});
    let ok = 0, bad = 0;
    tl.on('tileload', () => { if (!ok++) el.classList.add('has-tiles'); });
    tl.on('tileerror', () => { if (++bad > 6 && !ok) { map.removeLayer(tl); el.classList.remove('has-tiles'); } });
    tl.addTo(map);
  }
  return map;
};
/* Eén kaart per tabblad die blijft leven tussen renders: de nieuwe plaatshouder wordt vervangen door
   de bestaande kaart en alleen de laag met pinnen wordt opnieuw gevuld. Zo breekt een lopende
   zoom-animatie nooit af en blijven zoom en positie gewoon staan. */
HQ.liveMap = function (view, box, opts) {
  if (view.map) {
    const c = view.map.getContainer();
    const keep = [...c.classList].filter(k => k.startsWith('leaflet-') || k === 'has-tiles');
    c.className = box.className;
    keep.forEach(k => c.classList.add(k));
    box.replaceWith(c);
    view.layer.clearLayers();
    if (c.offsetWidth) view.map.invalidateSize({pan: false});
    return {map: view.map, layer: view.layer, fresh: false};
  }
  const map = HQ.baseMap(box, opts);
  if (!map) return {map: null};
  view.map = map;
  view.layer = L.layerGroup().addTo(map);
  return {map, layer: view.layer, fresh: true};
};
HQ.gmaps = (lat, lng) => `https://www.google.com/maps/search/?api=1&query=${(+lat).toFixed(5)},${(+lng).toFixed(5)}`;
HQ.groute = (lat, lng) => `https://www.google.com/maps/dir/?api=1&destination=${(+lat).toFixed(5)},${(+lng).toFixed(5)}`;

/* ---------- AI: Claude (in de Claude-versie), ChatGPT met sleutel, of kopiëren en plakken ---------- */
const KEY = 'eisenhower_openai_api_key';
const CLAUDE_OFF = ['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'];
HQ.ai = {
  sample: null,
  claudeOff: false,
  getKey() { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } },
  setKey(v) { try { if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch (e) { /* niets */ } },
  async init() {
    if (!HQ.IN_CLAUDE) return;
    try { this.sample = await window.claude.use('sample'); } catch (e) { this.sample = null; }
    HQ.emit('ai');
  },
  providers() {
    const p = [];
    if (this.sample && !this.claudeOff) p.push({id: 'claude', l: 'Claude'});
    if (!HQ.IN_CLAUDE) p.push({id: 'openai', l: 'ChatGPT', off: !this.getKey()});
    p.push({id: 'manual', l: 'ChatGPT (kopiëren en plakken)'});
    return p;
  },
  best() {
    const p = this.providers();
    return (p.find(x => x.id === 'claude') || p.find(x => x.id === 'openai' && !x.off) || p.find(x => x.id === 'manual')).id;
  },
  errText(e) {
    const c = e && e.code;
    if (CLAUDE_OFF.includes(c)) { this.claudeOff = true; return 'Claude is niet beschikbaar in deze weergave. Kies ChatGPT (kopiëren en plakken).'; }
    if (c === 'rate_limited') return 'Even te veel vragen na elkaar. Probeer het straks opnieuw.';
    if (c === 'invalid_json') return 'Het antwoord was geen bruikbare lijst. Probeer opnieuw of maak je vraag korter.';
    if (c === 'refused') return 'Deze vraag werd geweigerd. Formuleer ze anders.';
    if (c === 'session_expired') return 'Je sessie is verlopen. Meld je opnieuw aan bij Claude.';
    if (c === 'prompt_too_large') return 'De vraag is te lang.';
    return (e && e.message) ? 'Er ging iets mis: ' + e.message : 'Er ging iets mis. Probeer opnieuw.';
  },
  async openai(prompt, {json = false, signal} = {}) {
    const key = this.getKey();
    if (!key) throw new Error('vul eerst je OpenAI API-sleutel in bij Instellingen');
    const model = ((HQ.S.settings && HQ.S.settings.aiModel) || 'gpt-4o-mini').trim();
    const body = {model, messages: [{role: 'user', content: prompt}]};
    if (json) body.response_format = {type: 'json_object'};
    const r = await fetch('https://api.openai.com/v1/chat/completions', {method: 'POST', signal,
      headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + key}, body: JSON.stringify(body)});
    if (!r.ok) { const eb = await r.json().catch(() => null); throw new Error((eb && eb.error && eb.error.message) || ('HTTP ' + r.status)); }
    const d = await r.json();
    const c = d && d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content;
    if (!c) throw new Error('leeg antwoord van ChatGPT');
    return c;
  },
  manual(prompt, {expectJson = true} = {}) {
    return new Promise((resolve, reject) => {
      let done = false;
      const m = HQ.modal({title: 'Vraag het aan ChatGPT', wide: true,
        body: `<p class="note">1. Kopieer de vraag. 2. Plak ze in ChatGPT en verstuur. 3. Kopieer het hele antwoord en plak het hieronder.</p>
          <div class="pre" style="margin-top:8px">${esc(prompt)}</div>
          <div class="bar" style="margin:10px 0 12px"><button class="btn" data-cp>${HQ.icon('copy')} Kopieer vraag</button>
          <a class="btn" href="https://chatgpt.com/" target="_blank" rel="noopener">${HQ.icon('ext')} Open ChatGPT</a></div>
          <label class="fl" for="mpa">Antwoord van ChatGPT<textarea id="mpa" rows="7" placeholder="Plak hier het antwoord"></textarea></label>
          <p class="note late" id="mperr" style="margin-top:6px"></p>`,
        foot: `<button class="btn" data-close>Annuleren</button><button class="btn pri" data-ok>Verwerk antwoord</button>`,
        onClose: () => { if (!done) reject({code: 'cancelled'}); }});
      m.$('[data-cp]').onclick = () => HQ.copy(prompt, 'Vraag gekopieerd. Plak ze in ChatGPT.');
      m.$('[data-ok]').onclick = () => {
        const v = m.$('#mpa').value;
        try {
          const out = expectJson ? HQ.extractJSON(v) : v.trim();
          if (!out) throw new Error('Plak eerst het antwoord.');
          done = true; m.close(); resolve(out);
        } catch (e) { m.$('#mperr').textContent = e.message; }
      };
    });
  },
  async json(prompt, {provider, signal, tier} = {}) {
    if (provider === 'claude') return await this.sample.json(prompt, {modelTier: tier || 'default', signal});
    if (provider === 'openai') return HQ.extractJSON(await this.openai(prompt, {json: true, signal}));
    return await this.manual(prompt, {expectJson: true});
  },
  async text(prompt, {provider, signal, onText, tier} = {}) {
    if (provider === 'claude') return (await this.sample(prompt, {modelTier: tier || 'default', signal, onText})).text;
    if (provider === 'openai') return await this.openai(prompt, {signal});
    return await this.manual(prompt, {expectJson: false});
  }
};

/* Dialoog: vraag AI om suggesties, kies welke je toevoegt */
HQ.aiDialog = function ({title, intro = '', ph = '', examples = [], build, toItems, row, onAdd, addLabel = 'Toevoegen', tier}) {
  const provs = HQ.ai.providers();
  let prov = HQ.ai.best();
  let items = [], ctl = null;
  const m = HQ.modal({title, wide: true,
    body: `${intro ? `<p class="note" style="margin-bottom:10px">${intro}</p>` : ''}
      <label class="fl" for="aiq">Wat wil je?<textarea id="aiq" rows="3" placeholder="${esc(ph)}"></textarea></label>
      ${examples.length ? `<div class="chips" style="margin-top:8px">${examples.map(x => `<button type="button" class="chip" data-ex="${esc(x)}">${esc(x)}</button>`).join('')}</div>` : ''}
      <div class="bar" style="margin:12px 0 0"><span class="note">Vraag het aan</span><div class="seg" role="group" aria-label="AI kiezen">${provs.map(p => `<button type="button" data-prov="${p.id}" aria-pressed="${p.id === prov}"${p.off ? ' title="Vul eerst je API-sleutel in bij Instellingen"' : ''}>${esc(p.l)}</button>`).join('')}</div></div>
      <p class="note" id="aist" style="margin-top:10px" role="status"></p>
      <ul class="ai-res" id="aires"></ul>`,
    foot: `<button class="btn" data-close>Sluiten</button><button class="btn hide" data-stop>Stop</button><button class="btn" data-ask>${HQ.icon('spark')} Vraag het</button><button class="btn pri" data-add disabled>${esc(addLabel)}</button>`,
    onClose: () => { if (ctl) ctl.abort(); }});
  const q = m.$('#aiq'), st = m.$('#aist'), res = m.$('#aires'), addB = m.$('[data-add]'), askB = m.$('[data-ask]'), stopB = m.$('[data-stop]');
  m.$$('[data-ex]').forEach(b => b.onclick = () => { q.value = b.dataset.ex; q.focus(); });
  m.$$('[data-prov]').forEach(b => b.onclick = () => {
    const p = provs.find(x => x.id === b.dataset.prov);
    if (p.off) { st.textContent = 'Vul eerst je OpenAI API-sleutel in bij Instellingen, of kies kopiëren en plakken.'; return; }
    prov = p.id;
    m.$$('[data-prov]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  });
  const renderRes = () => {
    res.innerHTML = items.map((it, i) => `<li><input type="checkbox" data-i="${i}" ${it.on ? 'checked' : ''} aria-label="Selecteer"><div>${row(it.data)}${it.flag ? `<div class="flag">${esc(it.flag)}</div>` : ''}</div></li>`).join('');
    const n = items.filter(x => x.on).length;
    addB.disabled = !n;
    addB.textContent = n ? `${addLabel} (${n})` : addLabel;
  };
  res.addEventListener('change', e => { const i = e.target.dataset.i; if (i !== undefined) { items[+i].on = e.target.checked; renderRes(); } });
  const busy = b => { askB.disabled = b; stopB.classList.toggle('hide', !(b && prov !== 'manual')); };
  askB.onclick = async () => {
    const text = q.value.trim();
    if (!text) { st.textContent = 'Typ eerst wat je zoekt.'; q.focus(); return; }
    ctl = new AbortController();
    busy(true);
    st.textContent = prov === 'manual' ? 'Volg de stappen in het venster.' : 'Bezig met nadenken… dit kan tot een minuut duren.';
    try {
      const json = await HQ.ai.json(build(text), {provider: prov, signal: ctl.signal, tier});
      items = toItems(json).map(x => ({data: x.data, flag: x.flag || '', on: !x.flag}));
      st.textContent = items.length ? `${items.length} voorstellen. Vink aan wat je wil toevoegen.` : 'Geen bruikbare voorstellen gevonden. Probeer een andere vraag.';
      renderRes();
    } catch (e) {
      st.textContent = e && e.code === 'cancelled' ? '' : HQ.ai.errText(e);
    } finally { busy(false); ctl = null; }
  };
  stopB.onclick = () => { if (ctl) ctl.abort(); };
  addB.onclick = () => {
    const sel = items.filter(x => x.on).map(x => x.data);
    if (!sel.length) return;
    onAdd(sel);
    m.close();
  };
  return m;
};

/* ---------- kleine weergavehulpjes ---------- */
HQ.rel = function (d) {
  const n = HQ.u.diffDays(HQ.u.today(), d);
  if (n === null) return '';
  if (n === 0) return 'vandaag';
  if (n === 1) return 'morgen';
  if (n === -1) return 'gisteren';
  if (n < 0) return `${-n} dagen te laat`;
  if (n < 7) return HQ.u.fmtDay(d);
  return HQ.u.fmtD(d, n > 300 ? {day: 'numeric', month: 'short', year: 'numeric'} : undefined);
};
HQ.isLate = (d, done) => !!d && !done && d < HQ.u.today();
HQ.when = (d, done) => d ? `<span class="when${HQ.isLate(d, done) ? ' late' : ''}">${esc(done && d < HQ.u.today() ? HQ.u.fmtD(d) : HQ.rel(d))}</span>` : '';
HQ.brand = id => HQ.BRANDS.find(b => b.id === id) || {id, l: id || 'Overig', c: '#6c7078'};
HQ.brandTag = id => { const b = HQ.brand(id); return `<span class="tag"><i class="dot" style="color:${b.c}"></i>${esc(b.l)}</span>`; };
HQ.greet = () => { const h = new Date().getHours(); return h < 6 ? 'Goedenacht' : h < 12 ? 'Goedemorgen' : h < 18 ? 'Goedemiddag' : 'Goedenavond'; };
HQ.pct = (a, b) => (b > 0 ? Math.round(a / b * 100) : 0);
/* budget: erover gaan is slecht (rood); doel (goal = true): erover gaan is goed */
HQ.meter = (a, b, goal = false) => `<div class="meter${!goal && a > b ? ' over' : ''}${goal && b && a >= b ? ' hit' : ''}" role="img" aria-label="${HQ.pct(a, b)} procent"><i style="width:${HQ.u.clamp(HQ.pct(a, b), 0, 100)}%"></i></div>`;
HQ.hashPick = (arr, salt = '') => {
  if (!arr.length) return null;
  let h = 0; const s = HQ.u.today() + salt;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return arr[h % arr.length];
};
HQ.season = (d = new Date()) => { const m = d.getMonth(); return m < 2 || m === 11 ? 'winter' : m < 5 ? 'lente' : m < 8 ? 'zomer' : 'herfst'; };
HQ.mailto = e => (/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(e || '') ? 'mailto:' + encodeURIComponent(e).replace('%40', '@') : '');
HQ.telto = t => { const x = String(t || '').replace(/[^+\d]/g, ''); return x.length >= 6 ? 'tel:' + x : ''; };
HQ.ext = (url, label) => { const u = HQ.u.safeUrl(url); return u ? `<a class="lk" href="${esc(u)}" target="_blank" rel="noopener">${esc(label || 'Openen')} ${HQ.icon('ext')}</a>` : ''; };

/* Dialoog: AI schrijft een tekst (bericht, idee) */
HQ.aiTextDialog = function ({title, prompt, intro = ''}) {
  const provs = HQ.ai.providers();
  let prov = HQ.ai.best(), ctl = null, out = '';
  const m = HQ.modal({title, wide: true,
    body: `${intro ? `<p class="note">${intro}</p>` : ''}
      <div class="bar" style="margin:10px 0"><span class="note">Schrijf met</span><div class="seg" role="group">${provs.map(p => `<button type="button" data-prov="${p.id}" aria-pressed="${p.id === prov}">${esc(p.l)}</button>`).join('')}</div></div>
      <textarea id="aiout" rows="10" placeholder="Hier komt de tekst"></textarea><p class="note" id="aist" role="status" style="margin-top:6px"></p>`,
    foot: `<button class="btn" data-close>Sluiten</button><button class="btn" data-go>${HQ.icon('spark')} Schrijf</button><button class="btn pri" data-cp>${HQ.icon('copy')} Kopieer</button>`,
    onClose: () => { if (ctl) ctl.abort(); }});
  const ta = m.$('#aiout'), st = m.$('#aist');
  m.$$('[data-prov]').forEach(b => b.onclick = () => {
    const p = provs.find(x => x.id === b.dataset.prov);
    if (p.off) { st.textContent = 'Vul eerst je OpenAI API-sleutel in bij Instellingen.'; return; }
    prov = p.id; m.$$('[data-prov]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  });
  m.$('[data-go]').onclick = async () => {
    ctl = new AbortController();
    st.textContent = prov === 'manual' ? 'Volg de stappen in het venster.' : 'Bezig met schrijven…';
    try {
      out = await HQ.ai.text(prompt, {provider: prov, signal: ctl.signal, onText: ({text}) => { ta.value = text; }});
      ta.value = out; st.textContent = 'Klaar. Pas aan waar nodig.';
    } catch (e) { st.textContent = e && e.code === 'cancelled' ? '' : HQ.ai.errText(e); }
    ctl = null;
  };
  m.$('[data-cp]').onclick = () => { if (ta.value.trim()) HQ.copy(ta.value.trim()); };
};
})();
