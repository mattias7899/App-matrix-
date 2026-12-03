/**
 * toast.js — short, non-blocking notifications (bottom-right), optionally with an action button.
 */

let container = null;

export function initToasts(el) {
  container = el;
}

/**
 * @param {string} message
 * @param {object} [o]
 * @param {'info'|'ok'|'warn'|'error'} [o.kind='info']
 * @param {number} [o.timeout=3500]
 * @param {{label:string, onClick:()=>void}} [o.action]
 */
export function toast(message, { kind = 'info', timeout = 3500, action = null } = {}) {
  if (!container) {
    console.log(`[${kind}] ${message}`);
    return;
  }
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  const text = document.createElement('span');
  text.textContent = message;
  el.appendChild(text);
  if (action) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = action.label;
    btn.addEventListener('click', () => {
      action.onClick();
      el.remove();
    });
    el.appendChild(btn);
  }
  el.addEventListener('click', (e) => {
    if (e.target === el || e.target === text) el.remove();
  });
  container.appendChild(el);
  while (container.children.length > 4) container.firstElementChild.remove();
  setTimeout(() => el.remove(), action ? Math.max(timeout, 9000) : timeout);
}
