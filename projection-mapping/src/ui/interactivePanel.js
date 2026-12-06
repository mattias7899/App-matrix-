/**
 * interactivePanel.js — the "Interactief" box of the selected surface: what the content is,
 * its settings (built from the app's schema), what it reacts to with the live state of each
 * sensor, play mode and restart.
 */
import { esc, setText, setValue, setChecked } from './dom.js';
import { findApp, INPUTS, appParams } from '../interactive/catalog.js';
import { formatParam } from '../interactive/params.js';

const $ = (id) => document.getElementById(id);

const STATE_TEXT = { off: 'uit', starting: 'starten…', on: 'werkt', error: 'probleem' };

/** Short state of one input of a surface, for the list and the tests. */
export function inputState(kind, enabled, hub, sensors) {
  if (!enabled) return { cls: '', text: 'uit' };
  if (kind === 'pointer') return { cls: 'on', text: 'speelmodus of H' };
  const sensor = hub && hub[kind];
  const st = sensor ? sensor.status : 'off';
  let text = STATE_TEXT[st] || st;
  if (st === 'on' && (kind === 'camera' || kind === 'depth') && sensors && !sensors[kind].corners) text = 'werkt · hoeken nog niet ingesteld';
  return { cls: st, text };
}

export class InteractivePanel {
  /**
   * @param {object} deps  { mstore, mapper, hub, openSensors(kind), openEditor() }
   */
  constructor(deps) {
    Object.assign(this, deps);
    this.box = $('m-interactive');
    this.paramsKey = '';
    this.buildInputs();
    this.bind();
  }

  buildInputs() {
    $('m-app-inputs').innerHTML = INPUTS.map(
      (i) =>
        `<li data-input-row="${i.id}"><label class="check"><input type="checkbox" data-m-input="${i.id}"><span>${i.icon} ${esc(i.name)}</span></label>` +
        `<span class="dot" data-input-dot="${i.id}" aria-hidden="true"></span><span class="input-state" data-input-state="${i.id}"></span>` +
        (i.id === 'pointer' ? '' : `<button type="button" data-sensor-open="${i.id}" title="${esc(i.name)} instellen">Instellen…</button>`) +
        '</li>',
    ).join('');
  }

  bind() {
    const box = this.box;
    box.addEventListener('input', (e) => {
      const t = e.target;
      if (t.dataset.mParam && (t.type === 'range' || t.type === 'color' || t.tagName === 'TEXTAREA')) this.mapper.setAppParam(t.dataset.mParam, t.type === 'range' ? parseFloat(t.value) : t.value);
    });
    box.addEventListener('change', (e) => {
      const t = e.target;
      if (t.id === 'm-sketch') this.mapper.setSketch(t.value);
      else if (t.dataset.mParam && t.tagName === 'SELECT') this.mapper.setAppParam(t.dataset.mParam, t.value);
      else if (t.dataset.mInput) {
        this.mapper.setInput(t.dataset.mInput, t.checked);
        // a sensor that was never set up: open its settings right away
        const kind = t.dataset.mInput;
        if (t.checked && kind !== 'pointer' && this.needsSetup(kind)) this.openSensors(kind);
      }
    });
    box.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-sensor-open]');
      if (b) this.openSensors(b.dataset.sensorOpen);
      if (e.target.closest('#m-edit-sketch') && this.openEditor) this.openEditor();
    });
  }

  needsSetup(kind) {
    const s = this.mstore.doc.sensors;
    if (!s) return true;
    if (kind === 'camera' || kind === 'depth') return !s[kind].corners;
    return this.hub[kind].status !== 'on';
  }

  render(s) {
    if (!s || s.source !== 'interactive' || s.mask) return;
    const app = findApp(s.app);
    if (!app) return;
    const values = appParams(app.id, s.appParams[app.id]);
    const box = $('m-app-params');
    if (this.paramsKey !== app.id) {
      this.paramsKey = app.id;
      box.innerHTML = app.params
        .map((p) => {
          if (p.type === 'range')
            return `<label class="field"><span>${esc(p.label)} <output data-m-param-out="${p.id}"></output></span><input type="range" data-m-param="${p.id}" min="${p.min}" max="${p.max}" step="${p.step}"></label>`;
          if (p.type === 'text')
            return `<label class="field field-text"><span>${esc(p.label)}</span><textarea data-m-param="${p.id}" rows="${p.rows || 4}" maxlength="${p.max || 4000}" spellcheck="false"></textarea>${p.hint ? `<small class="hint">${esc(p.hint)}</small>` : ''}</label>`;
          if (p.type === 'color') return `<label class="field"><span>${esc(p.label)}</span><input type="color" data-m-param="${p.id}"></label>`;
          return `<label class="field"><span>${esc(p.label)}</span><select data-m-param="${p.id}">${p.options.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select></label>`;
        })
        .join('');
    }
    for (const p of app.params) {
      const el = box.querySelector(`[data-m-param="${p.id}"]`);
      if (el && document.activeElement !== el) setValue(el, values[p.id]);
      const out = box.querySelector(`[data-m-param-out="${p.id}"]`);
      if (out) setText(out, formatParam(p, values[p.id]));
    }
    setText($('m-app-desc'), `${app.icon} ${app.description}`);
    this.renderSketch(s, app);
    this.renderInputs(s);
    $('m-restart-app').textContent = app.kind === 'game' || app.kind === 'learn' ? '↺ Nieuwe ronde' : '↺ Opnieuw starten';
  }

  renderSketch(s, app) {
    const row = $('m-sketch-row');
    row.hidden = app.id !== 'p5';
    if (row.hidden) return;
    const list = this.mstore.doc.sketches || [];
    const sel = $('m-sketch');
    const key = list.map((k) => `${k.id}\u0001${k.name}`).join('\u0002');
    if (sel.dataset.key !== key) {
      sel.dataset.key = key;
      sel.innerHTML = list.length ? list.map((k) => `<option value="${esc(k.id)}">${esc(k.name)}</option>`).join('') : '<option value="">(nog geen schetsen)</option>';
    }
    const cur = list.find((k) => k.id === s.sketchId) || list[0];
    if (cur && document.activeElement !== sel) sel.value = cur.id;
  }

  renderInputs(s) {
    const sensors = this.mstore.doc.sensors;
    for (const i of INPUTS) {
      const on = !!s.inputs[i.id];
      setChecked(this.box.querySelector(`[data-m-input="${i.id}"]`), on);
      const st = inputState(i.id, on, this.hub, sensors);
      const dot = this.box.querySelector(`[data-input-dot="${i.id}"]`);
      dot.className = `dot ${st.cls}`;
      setText(this.box.querySelector(`[data-input-state="${i.id}"]`), st.text);
    }
  }
}
