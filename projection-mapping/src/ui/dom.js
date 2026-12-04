/**
 * dom.js — tiny helpers for panels that re-render every frame: they only touch the DOM when a
 * value actually changed, and never overwrite a field the user is typing in.
 */

/** Sets an input's value unless the user is editing it right now. */
export function setValue(el, value) {
  if (!el || document.activeElement === el) return;
  const v = String(value);
  if (el.value !== v) el.value = v;
}

export function setChecked(el, value) {
  if (el && el.checked !== !!value) el.checked = !!value;
}

export function setText(el, text) {
  if (el && el.textContent !== text) el.textContent = text;
}

export function setHtml(el, html) {
  if (el && el.__html !== html) {
    el.innerHTML = html;
    el.__html = html;
  }
}

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
