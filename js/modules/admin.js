import { state } from '../state.js';
import {
  generateSalt,
  deriveKEK,
  wrapWdk,
  wrapSecretString
} from '../db/crypto.js';
import { saveUsersAndConfig, loadAllDomainData } from '../db/excel-store.js';
import { sendCredentialsEmail } from '../core/email-service.js';
import { openModal, closeModal } from '../ui/modal.js';
import { showToast } from '../ui/toast.js';
import { escapeHtml, generateId, nowISO, formatDate } from '../core/utils.js';

export function initAdminView() {
  const root = document.getElementById('appRoot');
  const container =
    root.querySelector('#adminContent') ||
    root.querySelector('[data-admin-root]') ||
    root;

  if (state.session.role !== 'admin') {
    container.innerHTML = `
      <div class="fv-card">
        <h3>Access Restricted</h3>
        <p class="fv-muted">Only workspace administrators can manage users, EmailJS keys, and database provisioning.</p>
      </div>
    `;
    return;
  }

  const users = state.domain.users || [];
  const emailjs = state.session.emailjs || { serviceId: '', templateId: '', publicKey: '' };

  container.innerHTML = `
    <div class="fv-section-head">
      <div>
        <h2>Admin Portal</h2>
        <p class="fv-muted">Zero-knowledge user key wrapping, EmailJS delivery & Excel DB health.</p>
      </div>
      <div class="fv-btn-group">
        <button type="button" class="fv-btn fv-btn--primary" id="fvAddUserBtn">+ Add User</button>
        <button type="button" class="fv-btn" id="fvSyncDbBtn">Sync All .xlsx</button>
      </div>
    </div>

    <div class="fv-card">
      <h3>Workspace Users (${users.length})</h3>
      <div class="fv-table-wrap">
        <table class="fv-table">
          <thead>
            <tr>
              <th>User</th>
              <th>Role</th>
              <th>Status</th>
              <th>Created</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${users
              .map(
                (u) => `
              <tr>
                <td><strong>${escapeHtml(u.displayName)}</strong><br/><small class="fv-muted">@${escapeHtml(u.username)}</small></td>
                <td><span class="fv-badge">${escapeHtml(u.role)}</span></td>
                <td><span class="fv-badge ${u.status === 'active' ? 'fv-badge--ok' : 'fv-badge--warn'}">${escapeHtml(u.status)}</span></td>
                <td>${formatDate(u.createdAt)}</td>
                <td class="fv-actions-cell">
                  <button type="button" class="fv-btn fv-btn--sm" data-reset-user="${escapeHtml(u.id)}">Reset Password</button>
                  ${
                    u.username !== state.session.username
                      ? `<button type="button" class="fv-btn fv-btn--sm" data-toggle-user="${escapeHtml(u.id)}">${
                          u.status === 'active' ? 'Suspend' : 'Activate'
                        }</button>
                         <button type="button" class="fv-btn fv-btn--sm fv-btn--danger" data-del-user="${escapeHtml(u.id)}">Delete</button>`
                      : ''
                  }
                </td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="fv-grid-2">
      <div class="fv-card">
        <h3>EmailJS Credential Delivery</h3>
        <form id="fvEmailJsForm" class="fv-form">
          <label class="fv-field">
            <span>Service ID</span>
            <input type="text" id="fvEjsService" value="${escapeHtml(emailjs.serviceId || '')}" placeholder="service_xxxxxxx" />
          </label>
          <label class="fv-field">
            <span>Template ID</span>
            <input type="text" id="fvEjsTemplate" value="${escapeHtml(emailjs.templateId || '')}" placeholder="template_xxxxxxx" />
          </label>
          <label class="fv-field">
            <span>Public Key</span>
            <input type="text" id="fvEjsKey" value="${escapeHtml(emailjs.publicKey || '')}" placeholder="user_xxxxxxxxx" />
          </label>
          <label class="fv-field">
            <span>Workspace Currency</span>
            <input type="text" id="fvCfgCurrency" value="${escapeHtml(state.session.currency || 'LKR')}" maxlength="6" />
          </label>
          <button type="submit" class="fv-btn fv-btn--primary">Save Encrypted Config</button>
        </form>
      </div>

      <div class="fv-card">
        <h3>Encrypted Excel Vault SHAs (<code>data/</code>)</h3>
        <ul class="fv-list">
          <li><strong>users.xlsx:</strong> <code>${escapeHtml((state.shas.users || 'Not loaded').slice(0, 14))}</code></li>
          <li><strong>income_allocations.xlsx:</strong> <code>${escapeHtml((state.shas.income_allocations || 'Not loaded').slice(0, 14))}</code></li>
          <li><strong>occasions.xlsx:</strong> <code>${escapeHtml((state.shas.occasions || 'Not loaded').slice(0, 14))}</code></li>
          <li><strong>loans.xlsx:</strong> <code>${escapeHtml((state.shas.loans || 'Not loaded').slice(0, 14))}</code></li>
          <li><strong>chat.xlsx:</strong> <code>${escapeHtml((state.shas.chat || 'Not loaded').slice(0, 14))}</code></li>
          <li><strong>Custom Modules:</strong> ${state.domain.customModules.length} workbook(s)</li>
        </ul>
      </div>
    </div>
  `;

  // Save EmailJS & Currency Config
  container.querySelector('#fvEmailJsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    state.session.emailjs = {
      serviceId: container.querySelector('#fvEjsService').value.trim(),
      templateId: container.querySelector('#fvEjsTemplate').value.trim(),
      publicKey: container.querySelector('#fvEjsKey').value.trim()
    };
    state.session.currency =
      container.querySelector('#fvCfgCurrency').value.trim().toUpperCase() || 'LKR';

    try {
      await saveUsersAndConfig('chore(admin): update encrypted EmailJS & currency config');
      showToast('Configuration encrypted & saved to data/users.xlsx.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Sync All
  container.querySelector('#fvSyncDbBtn').addEventListener('click', async () => {
    try {
      await loadAllDomainData();
      initAdminView();
      showToast('All encrypted Excel files synchronized.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Add New User Modal
  container.querySelector('#fvAddUserBtn').addEventListener('click', () => {
    openModal({
      title: 'Provision New Workspace User',
      bodyHtml: `
        <form id="fvNewUserForm" class="fv-form">
          <label class="fv-field">
            <span>Username</span>
            <input type="text" id="nuUsername" required placeholder="e.g. kasun" />
          </label>
          <label class="fv-field">
            <span>Display Name</span>
            <input type="text" id="nuDisplay" required placeholder="e.g. Kasun Perera" />
          </label>
          <label class="fv-field">
            <span>Role</span>
            <select id="nuRole">
              <option value="member">Member</option>
              <option value="admin">Admin</option>
            </select>
          </label>
          <label class="fv-field">
            <span>Temporary Password</span>
            <input type="password" id="nuPass" required minlength="6" placeholder="Min 6 characters" />
          </label>
          <label class="fv-field">
            <span>Recipient Email (for credential dispatch)</span>
            <input type="email" id="nuEmail" placeholder="user@example.com" />
          </label>
          <button type="submit" class="fv-btn fv-btn--primary fv-btn--full">Wrap Keys & Create User</button>
        </form>
      `,
      onMount(modalEl) {
        modalEl.querySelector('#fvNewUserForm').addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const username = modalEl.querySelector('#nuUsername').value.trim().toLowerCase();
          const displayName = modalEl.querySelector('#nuDisplay').value.trim();
          const role = modalEl.querySelector('#nuRole').value;
          const tempPassword = modalEl.querySelector('#nuPass').value;
          const toEmail = modalEl.querySelector('#nuEmail').value.trim();

          if (state.domain.users.some((u) => u.username === username)) {
            showToast('Username already exists.', 'error');
            return;
          }

          try {
            const salt = generateSalt();
            const kek = await deriveKEK(tempPassword, salt);
            const wrappedWdk = await wrapWdk(state.session.wdk, kek);
            const wrappedPat = await wrapSecretString(state.session.pat, kek);

            state.domain.users.push({
              id: generateId('usr'),
              username,
              displayName,
              role,
              status: 'active',
              salt,
              wrappedWdk,
              wrappedPat,
              createdAt: nowISO()
            });

            await saveUsersAndConfig(`feat(admin): add user ${username}`);
            if (toEmail) {
              await sendCredentialsEmail({ toEmail, username, tempPassword });
            }
            closeModal();
            initAdminView();
            showToast(`User ${username} created with wrapped zero-knowledge keys.`, 'success');
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      }
    });
  });

  // Reset Password
  container.querySelectorAll('[data-reset-user]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const user = state.domain.users.find((u) => u.id === btn.dataset.resetUser);
      if (!user) return;
      openModal({
        title: `Reset Password — ${user.username}`,
        bodyHtml: `
          <form id="fvResetPassForm" class="fv-form">
            <label class="fv-field">
              <span>New Password</span>
              <input type="password" id="rpNewPass" required minlength="6" />
            </label>
            <label class="fv-field">
              <span>Recipient Email (optional)</span>
              <input type="email" id="rpEmail" placeholder="user@example.com" />
            </label>
            <button type="submit" class="fv-btn fv-btn--primary fv-btn--full">Re-Wrap WDK & Save</button>
          </form>
        `,
        onMount(modalEl) {
          modalEl.querySelector('#fvResetPassForm').addEventListener('submit', async (ev) => {
            ev.preventDefault();
            const newPass = modalEl.querySelector('#rpNewPass').value;
            const toEmail = modalEl.querySelector('#rpEmail').value.trim();
            try {
              const salt = generateSalt();
              const kek = await deriveKEK(newPass, salt);
              user.salt = salt;
              user.wrappedWdk = await wrapWdk(state.session.wdk, kek);
              user.wrappedPat = await wrapSecretString(state.session.pat, kek);
              await saveUsersAndConfig(`chore(admin): reset credentials for ${user.username}`);
              if (toEmail) {
                await sendCredentialsEmail({
                  toEmail,
                  username: user.username,
                  tempPassword: newPass
                });
              }
              closeModal();
              showToast(`Keys re-wrapped for ${user.username}.`, 'success');
            } catch (err) {
              showToast(err.message, 'error');
            }
          });
        }
      });
    });
  });

  // Toggle Status
  container.querySelectorAll('[data-toggle-user]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const user = state.domain.users.find((u) => u.id === btn.dataset.toggleUser);
      if (!user) return;
      user.status = user.status === 'active' ? 'suspended' : 'active';
      try {
        await saveUsersAndConfig(`chore(admin): set ${user.username} status to ${user.status}`);
        initAdminView();
        showToast(`User ${user.username} is now ${user.status}.`, 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Delete User
  container.querySelectorAll('[data-del-user]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = state.domain.users.findIndex((u) => u.id === btn.dataset.delUser);
      if (idx === -1) return;
      const removed = state.domain.users[idx];
      if (!confirm(`Delete user "${removed.username}"?`)) return;
      state.domain.users.splice(idx, 1);
      try {
        await saveUsersAndConfig(`chore(admin): delete user ${removed.username}`);
        initAdminView();
        showToast(`Deleted user ${removed.username}.`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}
