import { escapeHtml } from '../core/utils.js';

let activeCleanup = null;

function ensureModalRoot() {
  let root = document.getElementById('fvModalBackdrop');
  if (!root) {
    root = document.createElement('div');
    root.id = 'fvModalBackdrop';
    root.className = 'fv-modal-backdrop hidden';
    root.innerHTML = `
      <div class="fv-modal" role="dialog" aria-modal="true">
        <div class="fv-modal__header">
          <h3 class="fv-modal__title" id="fvModalTitle"></h3>
          <button type="button" class="fv-modal__close" id="fvModalClose" aria-label="Close">&times;</button>
        </div>
        <div class="fv-modal__body" id="fvModalBody"></div>
        <div class="fv-modal__footer" id="fvModalFooter"></div>
      </div>
    `;
    document.body.appendChild(root);

    root.addEventListener('click', (e) => {
      if (e.target === root) closeModal();
    });
    root.querySelector('#fvModalClose').addEventListener('click', closeModal);
  }
  return root;
}

export function openModal({ title = '', bodyHtml = '', footerHtml = '', onMount = null }) {
  const root = ensureModalRoot();
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }

  root.querySelector('#fvModalTitle').textContent = title;
  root.querySelector('#fvModalBody').innerHTML = bodyHtml;
  const footer = root.querySelector('#fvModalFooter');
  footer.innerHTML = footerHtml;
  footer.style.display = footerHtml ? 'flex' : 'none';

  root.classList.remove('hidden');
  document.body.style.overflow = 'hidden';

  const escHandler = (e) => {
    if (e.key === 'Escape') closeModal();
  };
  document.addEventListener('keydown', escHandler);

  activeCleanup = () => {
    document.removeEventListener('keydown', escHandler);
  };

  if (typeof onMount === 'function') {
    onMount(root.querySelector('.fv-modal'), closeModal);
  }
}

export function closeModal() {
  const root = document.getElementById('fvModalBackdrop');
  if (root) {
    root.classList.add('hidden');
  }
  document.body.style.overflow = '';
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
}
