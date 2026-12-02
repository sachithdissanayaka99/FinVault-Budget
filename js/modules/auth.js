import { state } from '../state.js';
import { deriveKEK, unwrapWdk, unwrapSecretString } from '../db/crypto.js';
import {
  fetchUsersWorkbook,
  provisionDatabase,
  loadAllDomainData
} from '../db/excel-store.js';
import { verifyRepoAccess } from '../db/github-client.js';
import { runCycleRollover } from '../core/cycle-engine.js';
import { showToast } from '../ui/toast.js';
import { escapeHtml } from '../core/utils.js';

const PREFS_KEY = 'finevault_repo_hints_v1';

function loadSavedHints() {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
  } catch {
    return {};
  }
}

function saveHints({ owner, repo, username }) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ owner, repo, username }));
  } catch {
    // Ignore storage restrictions
  }
}

export function initAuthView(onAuthenticated) {
  const root = document.getElementById('appRoot');
  const hints = loadSavedHints();

  const target =
    root.querySelector('#authContent') ||
    root.querySelector('[data-auth-root]') ||
    root;

  target.innerHTML = `
    <div class="fv-auth-wrap">
      <div class="fv-card fv-auth-card">
        <div class="fv-auth-tabs">
          <button type="button" class="fv-tab active" data-auth-tab="signin">Sign In</button>
          <button type="button" class="fv-tab" data-auth-tab="provision">First-Time Setup</button>
        </div>

        <form id="fvSignInForm" class="fv-form">
          <h2>Unlock FineVault Workspace</h2>
          <p class="fv-muted">Zero-knowledge AES-256-GCM decryption happens strictly in RAM.</p>

          <div class="fv-grid-2">
            <label class="fv-field">
              <span>GitHub Owner</span>
              <input type="text" id="fvLoginOwner" required value="${escapeHtml(hints.owner || 'sachithdissanayaka99')}" placeholder="username" />
            </label>
            <label class="fv-field">
              <span>Repository Name</span>
              <input type="text" id="fvLoginRepo" required value="${escapeHtml(hints.repo || 'FineVault-Budget')}" placeholder="FineVault-Budget" />
            </label>
          </div>

          <label class="fv-field">
            <span>GitHub Fine-Grained PAT (Contents Read/Write)</span>
            <input type="password" id="fvLoginPat" required placeholder="github_pat_... (used to fetch encrypted users.xlsx)" />
          </label>

          <div class="fv-grid-2">
            <label class="fv-field">
              <span>Workspace Username</span>
              <input type="text" id="fvLoginUser" required value="${escapeHtml(hints.username || '')}" placeholder="admin" />
            </label>
            <label class="fv-field">
              <span>Master Password</span>
              <input type="password" id="fvLoginPass" required placeholder="••••••••••••" />
            </label>
          </div>

          <button type="submit" class="fv-btn fv-btn--primary fv-btn--full" id="fvSignInBtn">
            Decrypt & Enter Workspace
          </button>
        </form>

        <form id="fvProvisionForm" class="fv-form hidden">
          <h2>Provision New Encrypted Database</h2>
          <p class="fv-muted">Creates <code>data/*.xlsx</code> encrypted with a fresh 256-bit Workspace Data Key.</p>

          <div class="fv-grid-2">
            <label class="fv-field">
              <span>GitHub Owner</span>
              <input type="text" id="fvInitOwner" required value="${escapeHtml(hints.owner || 'sachithdissanayaka99')}" />
            </label>
            <label class="fv-field">
              <span>Repository Name</span>
              <input type="text" id="fvInitRepo" required value="${escapeHtml(hints.repo || 'FineVault-Budget')}" />
            </label>
          </div>

          <label class="fv-field">
            <span>GitHub Personal Access Token (PAT)</span>
            <input type="password" id="fvInitPat" required placeholder="github_pat_..." />
          </label>

          <div class="fv-grid-2">
            <label class="fv-field">
              <span>Admin Username</span>
              <input type="text" id="fvInitUser" required value="admin" />
            </label>
            <label class="fv-field">
              <span>Display Name</span>
              <input type="text" id="fvInitName" required value="Workspace Admin" />
            </label>
          </div>

          <div class="fv-grid-2">
            <label class="fv-field">
              <span>Admin Master Password</span>
              <input type="password" id="fvInitPass" required minlength="8" placeholder="Min 8 characters" />
            </label>
            <label class="fv-field">
              <span>Base Currency</span>
              <input type="text" id="fvInitCurrency" required value="LKR" maxlength="6" />
            </label>
          </div>

          <button type="submit" class="fv-btn fv-btn--primary fv-btn--full" id="fvProvisionBtn">
            Initialize Encrypted Vaults on Main
          </button>
        </form>
      </div>
    </div>
  `;

  // Tab switcher
  target.querySelectorAll('[data-auth-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      target.querySelectorAll('[data-auth-tab]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const mode = btn.dataset.authTab;
      target.querySelector('#fvSignInForm').classList.toggle('hidden', mode !== 'signin');
      target.querySelector('#fvProvisionForm').classList.toggle('hidden', mode !== 'provision');
    });
  });

  // Sign-In handler
  target.querySelector('#fvSignInForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = target.querySelector('#fvSignInBtn');
    const owner = target.querySelector('#fvLoginOwner').value.trim();
    const repo = target.querySelector('#fvLoginRepo').value.trim();
    const pat = target.querySelector('#fvLoginPat').value.trim();
    const username = target.querySelector('#fvLoginUser').value.trim().toLowerCase();
    const password = target.querySelector('#fvLoginPass').value;

    btn.disabled = true;
    btn.textContent = 'Verifying & Decrypting...';

    try {
      await verifyRepoAccess({ owner, repo, pat });
      const usersWorkbook = await fetchUsersWorkbook({ owner, repo, pat, branch: 'main' });

      if (!usersWorkbook.exists) {
        showToast('No database found in data/users.xlsx. Switch to First-Time Setup to provision.', 'warning', 5000);
        target.querySelector('[data-auth-tab="provision"]').click();
        return;
      }

      const userRecord = usersWorkbook.users.find(
        (u) => String(u.username || '').trim().toLowerCase() === username
      );

      if (!userRecord) {
        throw new Error('Username not found in workspace vault.');
      }
      if (userRecord.status === 'suspended') {
        throw new Error('This account has been suspended by the workspace admin.');
      }

      const kek = await deriveKEK(password, userRecord.salt);
      const wdk = await unwrapWdk(userRecord.wrappedWdk, kek);
      const unwrappedPat = userRecord.wrappedPat
        ? await unwrapSecretString(userRecord.wrappedPat, kek)
        : pat;

      state.session.owner = owner;
      state.session.repo = repo;
      state.session.pat = unwrappedPat || pat;
      state.session.wdk = wdk;
      state.session.username = userRecord.username;
      state.session.displayName = userRecord.displayName || userRecord.username;
      state.session.role = userRecord.role || 'member';
      state.session.isAuthenticated = true;

      saveHints({ owner, repo, username });

      await loadAllDomainData();
      const rollover = await runCycleRollover(false);
      if (rollover.rolledCount > 0) {
        showToast(`Rolled over ${rollover.rolledCount} cycle(s) automatically.`, 'info');
      }

      showToast(`Welcome back, ${state.session.displayName}!`, 'success');
      onAuthenticated();
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Authentication failed. Check password or PAT.', 'error', 5000);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Decrypt & Enter Workspace';
    }
  });

  // First-Time Provisioning handler
  target.querySelector('#fvProvisionForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = target.querySelector('#fvProvisionBtn');
    const owner = target.querySelector('#fvInitOwner').value.trim();
    const repo = target.querySelector('#fvInitRepo').value.trim();
    const pat = target.querySelector('#fvInitPat').value.trim();
    const adminUsername = target.querySelector('#fvInitUser').value.trim();
    const adminDisplayName = target.querySelector('#fvInitName').value.trim();
    const adminPassword = target.querySelector('#fvInitPass').value;
    const currency = target.querySelector('#fvInitCurrency').value.trim().toUpperCase() || 'LKR';

    btn.disabled = true;
    btn.textContent = 'Provisioning Encrypted Excel DB...';

    try {
      await verifyRepoAccess({ owner, repo, pat });
      await provisionDatabase({
        owner,
        repo,
        pat,
        adminUsername,
        adminDisplayName,
        adminPassword,
        currency
      });

      saveHints({ owner, repo, username: adminUsername.toLowerCase() });
      showToast('All encrypted Excel databases provisioned to data/ on main!', 'success', 4500);
      onAuthenticated();
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Database provisioning failed.', 'error', 5000);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Initialize Encrypted Vaults on Main';
    }
  });
}
