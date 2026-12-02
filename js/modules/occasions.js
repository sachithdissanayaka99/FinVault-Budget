import { state } from '../state.js';
import { saveOccasions } from '../db/excel-store.js';
import { validateSettlementAmount } from '../core/budget-guard.js';
import { openModal, closeModal } from '../ui/modal.js';
import { showToast } from '../ui/toast.js';
import {
  escapeHtml,
  formatCurrency,
  calcPercent,
  generateId,
  todayISO,
  nowISO
} from '../core/utils.js';

let selectedOccasionId = null;

export function initOccasionsView() {
  const root = document.getElementById('appRoot');
  const container =
    root.querySelector('#occasionsContent') ||
    root.querySelector('[data-occasions-root]') ||
    root;

  const currency = state.session.currency || 'LKR';
  const occasions = state.domain.occasions || [];

  if (occasions.length === 0) {
    container.innerHTML = `
      <div class="fv-card">
        <h3>No Occasions Configured</h3>
        <p class="fv-muted">Create an occasion budget in <strong>Setup & Settings</strong> first to track itemized payments here.</p>
      </div>
    `;
    return;
  }

  if (!selectedOccasionId || !occasions.some((o) => o.id === selectedOccasionId)) {
    selectedOccasionId = occasions[0].id;
  }

  const activeOcc = occasions.find((o) => o.id === selectedOccasionId);
  const items = state.domain.occasionExpenses.filter((e) => e.occasionId === activeOcc.id);

  const totalEstimated = items.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const totalPaid = items.reduce((s, e) => s + (Number(e.paidAmount) || 0), 0);
  const targetBudget = Number(activeOcc.targetBudget) || 0;
  const pct = calcPercent(totalPaid, targetBudget || totalEstimated);

  container.innerHTML = `
    <div class="fv-section-head">
      <div>
        <h2>Occasion Execution</h2>
        <p class="fv-muted">Streamlined full & partial expense settlement per event.</p>
      </div>
      <div class="fv-btn-group">
        <select id="fvOccSelector" class="fv-select">
          ${occasions
            .map(
              (o) =>
                `<option value="${escapeHtml(o.id)}" ${o.id === activeOcc.id ? 'selected' : ''}>${escapeHtml(o.title)} (${escapeHtml(o.eventDate || 'No date')})</option>`
            )
            .join('')}
        </select>
        <button type="button" class="fv-btn fv-btn--primary" id="fvAddOccItemBtn">+ Add Expense Item</button>
      </div>
    </div>

    <div class="fv-card">
      <div class="fv-card-head">
        <div>
          <h3>${escapeHtml(activeOcc.title)}</h3>
          <small class="fv-muted">Target Budget: ${formatCurrency(targetBudget, currency)} &bull; Paid: ${formatCurrency(totalPaid, currency)} &bull; Remaining: ${formatCurrency(Math.max(0, targetBudget - totalPaid), currency)}</small>
        </div>
        <strong>${pct}% Paid</strong>
      </div>
      <div class="fv-progress"><div class="fv-progress__bar" style="width:${pct}%"></div></div>
    </div>

    <div class="fv-card">
      <div class="fv-table-wrap">
        <table class="fv-table">
          <thead>
            <tr><th>Item / Vendor</th><th>Total Cost</th><th>Paid</th><th>Remaining</th><th>Status</th><th>Actions</th></tr>
          </thead>
          <tbody>
            ${
              items.length === 0
                ? '<tr><td colspan="6" class="fv-muted">No expense items logged for this occasion yet.</td></tr>'
                : items
                    .map((item) => {
                      const cost = Number(item.amount) || 0;
                      const paid = Number(item.paidAmount) || 0;
                      const rem = Math.max(0, cost - paid);
                      const settled = rem <= 0.005;

                      return `
                        <tr>
                          <td><strong>${escapeHtml(item.description)}</strong><div class="fv-muted">${escapeHtml(item.date || '')}</div></td>
                          <td>${formatCurrency(cost, currency)}</td>
                          <td>${formatCurrency(paid, currency)}</td>
                          <td>${formatCurrency(rem, currency)}</td>
                          <td><span class="fv-badge ${settled ? 'fv-badge--ok' : paid > 0 ? 'fv-badge--warn' : ''}">${settled ? 'Paid' : paid > 0 ? 'Partial' : 'Pending'}</span></td>
                          <td class="fv-actions-cell">
                            ${
                              !settled
                                ? `<button type="button" class="fv-btn fv-btn--sm fv-btn--primary" data-occ-full="${escapeHtml(item.id)}">Full Pay</button>
                                   <button type="button" class="fv-btn fv-btn--sm" data-occ-part="${escapeHtml(item.id)}">Partial</button>`
                                : ''
                            }
                            <button type="button" class="fv-btn fv-btn--sm fv-btn--danger" data-occ-del="${escapeHtml(item.id)}">&times;</button>
                          </td>
                        </tr>`;
                    })
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  container.querySelector('#fvOccSelector').addEventListener('change', (e) => {
    selectedOccasionId = e.target.value;
    initOccasionsView();
  });

  // Add Occasion Expense Item
  container.querySelector('#fvAddOccItemBtn').addEventListener('click', () => {
    openModal({
      title: `Add Expense — ${activeOcc.title}`,
      bodyHtml: `
        <form id="fvOccItemForm" class="fv-form">
          <label class="fv-field">
            <span>Description / Vendor</span>
            <input type="text" id="oiDesc" required placeholder="e.g. Hotel Deposit / Catering" />
          </label>
          <div class="fv-grid-2">
            <label class="fv-field">
              <span>Total Cost (${escapeHtml(currency)})</span>
              <input type="number" step="0.01" min="0.01" id="oiCost" required />
            </label>
            <label class="fv-field">
              <span>Initial Paid Now (${escapeHtml(currency)})</span>
              <input type="number" step="0.01" min="0" id="oiPaid" value="0" />
            </label>
          </div>
          <label class="fv-field">
            <span>Date</span>
            <input type="date" id="oiDate" value="${todayISO()}" />
          </label>
          <button type="submit" class="fv-btn fv-btn--primary fv-btn--full">Add Item</button>
        </form>
      `,
      onMount(modalEl) {
        modalEl.querySelector('#fvOccItemForm').addEventListener('submit', async (e) => {
          e.preventDefault();
          const amount = Number(modalEl.querySelector('#oiCost').value);
          const paidAmount = Math.min(amount, Number(modalEl.querySelector('#oiPaid').value) || 0);

          state.domain.occasionExpenses.push({
            id: generateId('oce'),
            occasionId: activeOcc.id,
            description: modalEl.querySelector('#oiDesc').value.trim(),
            amount,
            paidAmount,
            status: paidAmount >= amount ? 'paid' : paidAmount > 0 ? 'partial' : 'pending',
            date: modalEl.querySelector('#oiDate').value,
            updatedAt: nowISO()
          });

          try {
            await saveOccasions(`feat(occasions): add expense to ${activeOcc.title}`);
            closeModal();
            initOccasionsView();
            showToast('Occasion expense added.', 'success');
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      }
    });
  });

  // Full Pay
  container.querySelectorAll('[data-occ-full]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const item = items.find((i) => i.id === btn.dataset.occFull);
      if (!item) return;
      item.paidAmount = Number(item.amount) || 0;
      item.status = 'paid';
      item.updatedAt = nowISO();
      try {
        await saveOccasions(`feat(occasions): full pay ${item.description}`);
        initOccasionsView();
        showToast(`Paid ${item.description} in full.`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Partial Pay
  container.querySelectorAll('[data-occ-part]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = items.find((i) => i.id === btn.dataset.occPart);
      if (!item) return;
      const rem = Math.max(0, (Number(item.amount) || 0) - (Number(item.paidAmount) || 0));

      openModal({
        title: `Partial Payment — ${item.description}`,
        bodyHtml: `
          <form id="fvOccPartForm" class="fv-form">
            <p class="fv-muted">Remaining balance: <strong>${formatCurrency(rem, currency)}</strong></p>
            <label class="fv-field">
              <span>Payment Amount (${escapeHtml(currency)})</span>
              <input type="number" step="0.01" min="0.01" max="${rem}" id="opAmt" required value="${rem}" />
            </label>
            <button type="submit" class="fv-btn fv-btn--primary fv-btn--full">Confirm Payment</button>
          </form>
        `,
        onMount(modalEl) {
          modalEl.querySelector('#fvOccPartForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const pay = Number(modalEl.querySelector('#opAmt').value);
            const check = validateSettlementAmount({ remainingDue: rem, payAmount: pay, currency });
            if (!check.valid) {
              showToast(check.message, 'error');
              return;
            }
            item.paidAmount = (Number(item.paidAmount) || 0) + pay;
            item.status = item.paidAmount >= item.amount ? 'paid' : 'partial';
            item.updatedAt = nowISO();
            try {
              await saveOccasions(`feat(occasions): partial payment on ${item.description}`);
              closeModal();
              initOccasionsView();
              showToast('Occasion payment recorded.', 'success');
            } catch (err) {
              showToast(err.message, 'error');
            }
          });
        }
      });
    });
  });

  // Delete Item
  container.querySelectorAll('[data-occ-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = state.domain.occasionExpenses.findIndex((e) => e.id === btn.dataset.occDel);
      if (idx === -1 || !confirm('Remove this occasion item?')) return;
      state.domain.occasionExpenses.splice(idx, 1);
      try {
        await saveOccasions('chore(occasions): remove expense item');
        initOccasionsView();
        showToast('Item removed.', 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}
