import { state, resetState } from './state.js';
import { renderViewIntoRoot } from './ui/view-loader.js';
import { initDrawer, renderDrawerNav } from './ui/drawer.js';
import { showToast } from './ui/toast.js';
import { initAuthView } from './modules/auth.js';
import { initAdminView } from './modules/admin.js';
import { initOverviewView } from './modules/overview.js';
import { initAllocationsView } from './modules/allocations.js';
import { initOccasionsView } from './modules/occasions.js';
import { initLoansView } from './modules/loans.js';
import { initCustomModuleView } from './modules/custom-modules.js';
import { initSettingsView } from './modules/settings.js';
import { renderChatWidget, destroyChatWidget } from './modules/chat.js';

const VALID_VIEWS = new Set([
  'auth',
  'overview',
  'allocations',
  'occasions',
  'loans',
  'custom',
  'settings',
  'admin'
]);

function injectRuntimeStyles() {
  if (document.getElementById('fv-runtime-styles')) return;
  const style = document.createElement('style');
  style.id = 'fv-runtime-styles';
  style.textContent = `
    .hidden { display: none !important; }
    .fv-section-head, .fv-card-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 16px; }
    .fv-kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; margin-bottom: 20px; }
    .fv-grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; }
    .fv-quick-grid { display: grid; gap: 10px; }
    .fv-card { background: var(--surface, #fff); border: 1px solid var(--border, #e2e8f0); border-radius: 12px; padding: 18px; margin-bottom: 16px; box-shadow: 0 1px 3px rgba(15,23,42,.05); }
    .fv-kpi__label { display: block; font-size: .82rem; color: var(--muted, #64748b); text-transform: uppercase; letter-spacing: .04em; }
    .fv-kpi__val { display: block; font-size: 1.45rem; margin: 6px 0; color: var(--text, #0f172a); }
    .fv-muted { color: var(--muted, #64748b); font-size: .9rem; }
    .fv-progress { height: 8px; background: #e2e8f0; border-radius: 999px; overflow: hidden; margin-top: 8px; }
    .fv-progress__bar { height: 100%; background: var(--primary, #0f172a); transition: width .25s ease; }
    .fv-table-wrap { overflow-x: auto; }
    .fv-table { width: 100%; border-collapse: collapse; font-size: .92rem; }
    .fv-table th, .fv-table td { padding: 10px 12px; text-align: left; border-bottom: 1px solid var(--border, #e2e8f0); }
    .fv-actions-cell { display: flex; flex-wrap: wrap; gap: 6px; }
    .fv-btn-group { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .fv-btn { padding: 8px 14px; border-radius: 8px; border: 1px solid var(--border, #cbd5e1); background: #fff; color: #0f172a; font-weight: 600; cursor: pointer; font-size: .88rem; }
    .fv-btn:hover { background: #f8fafc; }
    .fv-btn--primary { background: var(--primary, #0f172a); color: #fff; border-color: var(--primary, #0f172a); }
    .fv-btn--primary:hover { opacity: .92; }
    .fv-btn--danger { color: #b91c1c; border-color: #fecaca; }
    .fv-btn--sm { padding: 5px 10px; font-size: .8rem; }
    .fv-btn--full { width: 100%; }
    .fv-badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: .75rem; font-weight: 600; background: #e2e8f0; color: #1e293b; text-transform: uppercase; }
    .fv-badge--ok { background: #dcfce7; color: #166534; }
    .fv-badge--warn { background: #fef3c7; color: #92400e; }
    .fv-tabs, .fv-auth-tabs { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }
    .fv-tab { padding: 8px 14px; border-radius: 8px; border: 1px solid var(--border, #cbd5e1); background: transparent; cursor: pointer; font-weight: 600; }
    .fv-tab.active { background: var(--primary, #0f172a); color: #fff; border-color: var(--primary, #0f172a); }
    .fv-form { display: grid; gap: 14px; }
    .fv-field { display: grid; gap: 6px; font-size: .88rem; font-weight: 600; }
    .fv-field input, .fv-field select, .fv-select { padding: 9px 12px; border-radius: 8px; border: 1px solid var(--border, #cbd5e1); font-size: .95rem; background: #fff; }
    .fv-auth-wrap { max-width: 520px; margin: 24px auto; }
    .fv-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 10px; }
    .fv-list-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding-bottom: 8px; border-bottom: 1px solid #f1f5f9; }
    .fv-modal-backdrop, .fv-drawer-backdrop { position: fixed; inset: 0; background: rgba(15,23,42,.5); z-index: 900; display: flex; align-items: center; justify-content: center; padding: 16px; }
    .fv-modal { background: #fff; border-radius: 14px; width: 100%; max-width: 480px; max-height: 90vh; overflow-y: auto; box-shadow: 0 20px 25px -5px rgba(0,0,0,.15); }
    .fv-modal__header { display: flex; justify-content: space-between; align-items: center; padding: 16px 20px; border-bottom: 1px solid #e2e8f0; }
    .fv-modal__body { padding: 20px; }
    .fv-modal__footer { padding: 12px 20px; border-top: 1px solid #e2e8f0; justify-content: flex-end; gap: 8px; }
    .fv-modal__close { background: none; border: none; font-size: 1.4rem; cursor: pointer; line-height: 1; }
    .fv-drawer { position: fixed; top: 0; left: 0; bottom: 0; width: 270px; background: #fff; z-index: 950; transform: translateX(-100%); transition: transform .22s ease; padding: 18px; display: flex; flex-direction: column; box-shadow: 4px 0 20px rgba(0,0,0,.12); }
    .fv-drawer.open { transform: translateX(0); }
    .fv-drawer__head { display: flex; justify-content: space-between; align-items: center; padding-bottom: 14px; border-bottom: 1px solid #e2e8f0; margin-bottom: 14px; }
    .fv-drawer__sub { font-size: .8rem; color: #64748b; }
    .fv-drawer__nav { display: grid; gap: 6px; }
    .fv-nav-item { text-align: left; padding: 10px 12px; border-radius: 8px; border: none; background: transparent; font-weight: 600; cursor: pointer; }
    .fv-nav-item:hover, .fv-nav-item.active { background: #f1f5f9; color: var(--primary, #0f172a); }
    .fv-nav-item--danger { color: #b91c1c; }
    .fv-divider { border: 0; border-top: 1px solid #e2e8f0; margin: 8px 0; }
    .fv-toast-container { position: fixed; top: 16px; right: 16px; z-index: 1100; display: grid; gap: 8px; max-width: 340px; }
    .fv-toast { background: #0f172a; color: #fff; padding: 12px 14px; border-radius: 10px; display: flex; justify-content: space-between; align-items: center; gap: 10px; font-size: .88rem; box-shadow: 0 10px 15px rgba(0,0,0,.15); }
    .fv-toast--success { background: #166534; }
    .fv-toast--error { background: #991b1b; }
    .fv-toast--warning { background: #92400e; }
    .fv-toast__close { background: none; border: none; color: inherit; font-size: 1.1rem; cursor: pointer; }
    .fv-chat-widget { position: fixed; bottom: 18px; right: 18px; z-index: 850; }
    .fv-chat-fab { background: var(--primary, #0f172a); color: #fff; border: none; border-radius: 999px; padding: 12px 18px; font-weight: 600; cursor: pointer; box-shadow: 0 8px 20px rgba(15,23,42,.25); }
    .fv-chat-panel { width: min(350px, calc(100vw - 32px)); height: 420px; background: #fff; border: 1px solid #cbd5e1; border-radius: 14px; display: flex; flex-direction: column; box-shadow: 0 16px 32px rgba(15,23,42,.2); overflow: hidden; }
    .fv-chat-panel__head { padding: 12px 14px; background: #f8fafc; border-bottom: 1px solid #e2e8f0; display: flex; justify-content: space-between; align-items: center; }
    .fv-chat-panel__body { flex: 1; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
    .fv-chat-msg { background: #f1f5f9; padding: 8px 10px; border-radius: 10px; font-size: .86rem; max-width: 86%; }
    .fv-chat-msg--mine { background: #e0f2fe; align-self: flex-end; }
    .fv-chat-msg__meta { display: flex; justify-content: space-between; gap: 8px; font-size: .72rem; color: #475569; margin-bottom: 3px; }
    .fv-chat-msg__actions { display: flex; gap: 8px; margin-top: 4px; }
    .fv-chat-msg__actions button { background: none; border: none; padding: 0; font-size: .72rem; color: #2563eb; cursor: pointer; }
    .fv-chat-panel__form { display: flex; gap: 6px; padding: 10px; border-top: 1px solid #e2e8f0; }
    .fv-chat-panel__form input { flex: 1; padding: 8px 10px; border-radius: 8px; border: 1px solid #cbd5e1; font-size: .88rem; }
  `;
  document.head.appendChild(style);
}

export async function navigateTo(viewName, options = {}) {
  const target = VALID_VIEWS.has(viewName) ? viewName : 'overview';

  // Enforce RAM session guard
  if (!state.session.isAuthenticated && target !== 'auth') {
    state.activeView = 'auth';
    await renderViewIntoRoot('auth');
    initAuthView(() => navigateTo('overview'));
    destroyChatWidget();
    return;
  }

  state.activeView = target;
  if (options.customSlug) {
    state.activeCustomSlug = options.customSlug;
  }

  try {
    await renderViewIntoRoot(target);
  } catch (err) {
    showToast(err.message, 'error');
    return;
  }

  renderDrawerNav();

  switch (target) {
    case 'auth':
      destroyChatWidget();
      initAuthView(() => navigateTo('overview'));
      break;
    case 'overview':
      initOverviewView(navigateTo);
      renderChatWidget();
      break;
    case 'allocations':
      initAllocationsView();
      renderChatWidget();
      break;
    case 'occasions':
      initOccasionsView();
      renderChatWidget();
      break;
    case 'loans':
      initLoansView();
      renderChatWidget();
      break;
    case 'custom':
      initCustomModuleView(options.customSlug || state.activeCustomSlug);
      renderChatWidget();
      break;
    case 'settings':
      initSettingsView();
      renderChatWidget();
      break;
    case 'admin':
      initAdminView();
      renderChatWidget();
      break;
  }
}

function handleLogout() {
  resetState();
  destroyChatWidget();
  showToast('Session locked and RAM keys wiped.', 'info');
  navigateTo('auth');
}

document.addEventListener('DOMContentLoaded', () => {
  injectRuntimeStyles();
  initDrawer(navigateTo);

  window.addEventListener('finevault:logout', handleLogout);
  document.addEventListener('click', (e) => {
    if (e.target.closest('#logoutBtn, [data-logout]')) {
      e.preventDefault();
      handleLogout();
    }
  });

  // Expose helper handle for debugging or inline HTML hooks if needed
  window.FineVault = { state, navigateTo, logout: handleLogout };

  navigateTo('auth');
});
