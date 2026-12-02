import { state } from '../state.js';
import { escapeHtml } from '../core/utils.js';

let navigateCallback = null;

function ensureDrawer() {
  let backdrop = document.getElementById('fvDrawerBackdrop');
  let drawer =
    document.getElementById('navDrawer') ||
    document.getElementById('sideDrawer') ||
    document.getElementById('fvSideDrawer');

  if (!backdrop) {
    backdrop = document.createElement('div');
    backdrop.id = 'fvDrawerBackdrop';
    backdrop.className = 'fv-drawer-backdrop hidden';
    backdrop.addEventListener('click', closeDrawer);
    document.body.appendChild(backdrop);
  }

  if (!drawer) {
    drawer = document.createElement('aside');
    drawer.id = 'fvSideDrawer';
    drawer.className = 'fv-drawer';
    document.body.appendChild(drawer);
  }

  return { drawer, backdrop };
}

export function renderDrawerNav() {
  const { drawer } = ensureDrawer();
  const isAdmin = state.session.role === 'admin';
  const customMods = state.domain.customModules || [];

  const customLinksHtml = customMods
    .map(
      (m) => `
      <button type="button" class="fv-nav-item ${
        state.activeView === 'custom' && state.activeCustomSlug === m.slug ? 'active' : ''
      }" data-view="custom" data-custom-slug="${escapeHtml(m.slug)}">
        <span>${escapeHtml(m.title)}</span>
      </button>`
    )
    .join('');

  drawer.innerHTML = `
    <div class="fv-drawer__head">
      <div>
        <strong>FineVault-Budget</strong>
        <div class="fv-drawer__sub">${escapeHtml(state.session.displayName || 'Guest')} (${escapeHtml(
    state.session.role
  )})</div>
      </div>
      <button type="button" class="fv-modal__close" id="fvDrawerCloseBtn">&times;</button>
    </div>
    <nav class="fv-drawer__nav">
      <button type="button" class="fv-nav-item ${state.activeView === 'overview' ? 'active' : ''}" data-view="overview">Executive Overview</button>
      <button type="button" class="fv-nav-item ${state.activeView === 'allocations' ? 'active' : ''}" data-view="allocations">Allocations & History</button>
      <button type="button" class="fv-nav-item ${state.activeView === 'occasions' ? 'active' : ''}" data-view="occasions">Occasions</button>
      <button type="button" class="fv-nav-item ${state.activeView === 'loans' ? 'active' : ''}" data-view="loans">Loans & Ledger</button>
      ${customLinksHtml}
      <hr class="fv-divider" />
      <button type="button" class="fv-nav-item ${state.activeView === 'settings' ? 'active' : ''}" data-view="settings">Setup & Settings</button>
      ${
        isAdmin
          ? `<button type="button" class="fv-nav-item ${state.activeView === 'admin' ? 'active' : ''}" data-view="admin">Admin Portal</button>`
          : ''
      }
      <button type="button" class="fv-nav-item fv-nav-item--danger" id="fvDrawerLogoutBtn">Lock & Sign Out</button>
    </nav>
  `;

  drawer.querySelector('#fvDrawerCloseBtn')?.addEventListener('click', closeDrawer);
  drawer.querySelectorAll('[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetView = btn.dataset.view;
      const slug = btn.dataset.customSlug || null;
      closeDrawer();
      if (navigateCallback) navigateCallback(targetView, { customSlug: slug });
    });
  });

  drawer.querySelector('#fvDrawerLogoutBtn')?.addEventListener('click', () => {
    closeDrawer();
    window.dispatchEvent(new CustomEvent('finevault:logout'));
  });
}

export function initDrawer(onNavigate) {
  navigateCallback = onNavigate;
  ensureDrawer();

  document.addEventListener('click', (e) => {
    const toggle = e.target.closest('#menuToggle, #drawerToggle, [data-drawer-toggle]');
    if (toggle) {
      e.preventDefault();
      toggleDrawer();
      return;
    }

    const navBtn = e.target.closest('[data-nav-view]');
    if (navBtn && navigateCallback) {
      e.preventDefault();
      closeDrawer();
      navigateCallback(navBtn.dataset.navView, {
        customSlug: navBtn.dataset.customSlug || null
      });
    }
  });
}

export function openDrawer() {
  renderDrawerNav();
  const { drawer, backdrop } = ensureDrawer();
  drawer.classList.add('open');
  backdrop.classList.remove('hidden');
}

export function closeDrawer() {
  const { drawer, backdrop } = ensureDrawer();
  drawer.classList.remove('open');
  backdrop.classList.add('hidden');
}

export function toggleDrawer() {
  const { drawer } = ensureDrawer();
  if (drawer.classList.contains('open')) {
    closeDrawer();
  } else {
    openDrawer();
  }
}
