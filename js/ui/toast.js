import { escapeHtml } from '../core/utils.js';

function ensureContainer() {
  let el = document.getElementById('toastContainer');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toastContainer';
    el.className = 'fv-toast-container';
    document.body.appendChild(el);
  }
  return el;
}

export function showToast(message, type = 'info', duration = 3600) {
  const container = ensureContainer();
  const toast = document.createElement('div');
  toast.className = `fv-toast fv-toast--${type}`;
  toast.setAttribute('role', 'status');
  toast.innerHTML = `
    <span class="fv-toast__msg">${escapeHtml(message)}</span>
    <button type="button" class="fv-toast__close" aria-label="Dismiss">&times;</button>
  `;

  const remove = () => {
    toast.classList.add('fv-toast--hiding');
    setTimeout(() => toast.remove(), 220);
  };

  toast.querySelector('.fv-toast__close').addEventListener('click', remove);
  container.appendChild(toast);

  if (duration > 0) {
    setTimeout(remove, duration);
  }
}
