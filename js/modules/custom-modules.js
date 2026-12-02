import { state } from '../state.js';
import { saveCustomModule } from '../db/excel-store.js';
import { openModal, closeModal } from '../ui/modal.js';
import { showToast } from '../ui/toast.js';
import { escapeHtml, generateId, nowISO } from '../core/utils.js';

export function initCustomModuleView(slug = null) {
  const root = document.getElementById('appRoot');
  const container =
    root.querySelector('#customContent') ||
    root.querySelector('[data-custom-root]') ||
    root;

  const modules = state.domain.customModules || [];
  if (modules.length === 0) {
    container.innerHTML = `
      <div class="fv-card">
        <h3>No Custom Modules</h3>
        <p class="fv-muted">Create custom encrypted modules (e.g. Subscriptions, Assets, Investments) inside <strong>Setup & Settings</strong>.</p>
      </div>
    `;
    return;
  }

  const targetSlug = slug || state.activeCustomSlug || modules[0].slug;
  const mod = modules.find((m) => m.slug === targetSlug) || modules[0];
  state.activeCustomSlug = mod.slug;

  const fields = mod.fields || [];
  const entries = mod.entries || [];

  container.innerHTML = `
    <div class="fv-section-head">
      <div>
        <h2>${escapeHtml(mod.title)}</h2>
        <p class="fv-muted">${escapeHtml(mod.description || `Encrypted workbook: data/${mod.fileName}`)}</p>
      </div>
      <div class="fv-btn-group">
        ${
          modules.length > 1
            ? `<select id="fvCustomModSelect" class="fv-select">
                ${modules
                  .map(
                    (m) =>
                      `<option value="${escapeHtml(m.slug)}" ${m.slug === mod.slug ? 'selected' : ''}>${escapeHtml(m.title)}</option>`
                  )
                  .join('')}
              </select>`
            : ''
        }
        <button type="button" class="fv-btn fv-btn--primary" id="fvAddCustomEntryBtn">+ Add Entry</button>
      </div>
    </div>

    <div class="fv-card">
      <div class="fv-table-wrap">
        <table class="fv-table">
          <thead>
            <tr>
              ${fields.map((f) => `<th>${escapeHtml(f.label)}</th>`).join('')}
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${
              entries.length === 0
                ? `<tr><td colspan="${fields.length + 1}" class="fv-muted">No encrypted entries in ${escapeHtml(mod.title)} yet.</td></tr>`
                : entries
                    .map(
                      (entry) => `
                  <tr>
                    ${fields.map((f) => `<td>${escapeHtml(entry[f.key] ?? '—')}</td>`).join('')}
                    <td class="fv-actions-cell">
                      <button type="button" class="fv-btn fv-btn--sm" data-edit-centry="${escapeHtml(entry.id)}">Edit</button>
                      <button type="button" class="fv-btn fv-btn--sm fv-btn--danger" data-del-centry="${escapeHtml(entry.id)}">Delete</button>
                    </td>
                  </tr>`
                    )
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  container.querySelector('#fvCustomModSelect')?.addEventListener('change', (e) => {
    initCustomModuleView(e.target.value);
  });

  const openEntryModal = (existing = null) => {
    openModal({
      title: `${existing ? 'Edit' : 'New'} ${mod.title} Entry`,
      bodyHtml: `
        <form id="fvCustomEntryForm" class="fv-form">
          ${fields
            .map(
              (f) => `
            <label class="fv-field">
              <span>${escapeHtml(f.label)}</span>
              <input type="${escapeHtml(f.type || 'text')}" step="any" data-field-key="${escapeHtml(f.key)}" value="${escapeHtml(
                existing ? existing[f.key] ?? '' : ''
              )}" required />
            </label>`
            )
            .join('')}
          <button type="submit" class="fv-btn fv-btn--primary fv-btn--full">Encrypt & Save Entry</button>
        </form>
      `,
      onMount(modalEl) {
        modalEl.querySelector('#fvCustomEntryForm').addEventListener('submit', async (e) => {
          e.preventDefault();
          const record = {
            id: existing?.id || generateId('ce'),
            updatedAt: nowISO()
          };
          modalEl.querySelectorAll('[data-field-key]').forEach((inp) => {
            const key = inp.dataset.fieldKey;
            record[key] = inp.type === 'number' ? Number(inp.value) : inp.value.trim();
          });

          if (existing) {
            Object.assign(existing, record);
          } else {
            mod.entries.push(record);
          }

          try {
            await saveCustomModule(mod);
            closeModal();
            initCustomModuleView(mod.slug);
            showToast('Entry encrypted & saved.', 'success');
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      }
    });
  };

  container.querySelector('#fvAddCustomEntryBtn').addEventListener('click', () => openEntryModal(null));
  container.querySelectorAll('[data-edit-centry]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const entry = entries.find((x) => x.id === btn.dataset.editCentry);
      if (entry) openEntryModal(entry);
    });
  });
  container.querySelectorAll('[data-del-centry]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = entries.findIndex((x) => x.id === btn.dataset.delCentry);
      if (idx === -1 || !confirm('Delete this entry?')) return;
      entries.splice(idx, 1);
      try {
        await saveCustomModule(mod);
        initCustomModuleView(mod.slug);
        showToast('Entry deleted.', 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}
