import { state } from '../state.js';
import { saveIncomeAllocations } from '../db/excel-store.js';
import { validateSettlementAmount } from '../core/budget-guard.js';
import { openModal, closeModal } from '../ui/modal.js';
import { showToast } from '../ui/toast.js';
import {
  escapeHtml,
  formatCurrency,
  calcPercent,
  nowISO,
  formatDate
} from '../core/utils.js';

let historyCycleFilter = 'all';
let historyCategoryFilter = 'all';

export function initAllocationsView() {
  const root = document.getElementById('appRoot');
  const container =
    root.querySelector('#allocationsContent') ||
    root.querySelector('[data-allocations-root]') ||
    root;

  const currency = state.session.currency || 'LKR';
  const allocations = state.domain.allocations || [];
  const history = state.domain.allocationHistory || [];

  const uniqueCycles = [...new Set(history.map((h) => h.cycleKey).filter(Boolean))];
  const uniqueCategories = [...new Set(history.map((h) => h.category).filter(Boolean))];

  const filteredHistory = history.filter((h) => {
    if (historyCycleFilter !== 'all' && h.cycleKey !== historyCycleFilter) return false;
    if (historyCategoryFilter !== 'all' && h.category !== historyCategoryFilter) return false;
    return true;
  });

  container.innerHTML = `
    <div class="fv-section-head">
      <div>
        <h2>Allocation Execution</h2>
        <p class="fv-muted">Full or partial settlement, pause/resume controls & archived cycle history.</p>
      </div>
    </div>

    <div class="fv-card">
      <h3>Current Cycle Commitments (${allocations.length})</h3>
      <div class="fv-table-wrap">
        <table class="fv-table">
          <thead>
            <tr>
              <th>Allocation</th>
              <th>Budgeted</th>
              <th>Spent / Remaining</th>
              <th>Progress</th>
              <th>Status</th>
              <th>Execution</th>
            </tr>
          </thead>
          <tbody>
            ${
              allocations.length === 0
                ? '<tr><td colspan="6" class="fv-muted">No allocations configured. Add them in Setup & Settings.</td></tr>'
                : allocations
                    .map((a) => {
                      const budgeted = Number(a.budgetedAmount) || 0;
                      const spent = Number(a.spentAmount) || 0;
                      const remaining = Math.max(0, budgeted - spent);
                      const pct = calcPercent(spent, budgeted);
                      const isPaused = a.status === 'paused';
                      const isSettled = !isPaused && remaining <= 0.005;

                      return `
                        <tr>
                          <td>
                            <strong>${escapeHtml(a.title)}</strong>
                            <div class="fv-muted">${escapeHtml(a.category || 'General')} &bull; Due Day ${escapeHtml(a.dueDay || 1)}</div>
                          </td>
                          <td>${formatCurrency(budgeted, currency)}</td>
                          <td>
                            <div>Spent: <strong>${formatCurrency(spent, currency)}</strong></div>
                            <small class="fv-muted">Left: ${formatCurrency(remaining, currency)}</small>
                          </td>
                          <td style="min-width:110px;">
                            <div class="fv-progress"><div class="fv-progress__bar" style="width:${pct}%"></div></div>
                            <small>${pct}%</small>
                          </td>
                          <td>
                            <span class="fv-badge ${
                              isPaused ? 'fv-badge--warn' : isSettled ? 'fv-badge--ok' : ''
                            }">${isPaused ? 'Paused' : isSettled ? 'Settled' : 'Active'}</span>
                          </td>
                          <td class="fv-actions-cell">
                            ${
                              !isPaused && !isSettled
                                ? `<button type="button" class="fv-btn fv-btn--sm fv-btn--primary" data-full-settle="${escapeHtml(a.id)}">Full Settle</button>
                                   <button type="button" class="fv-btn fv-btn--sm" data-part-settle="${escapeHtml(a.id)}">Partial</button>`
                                : ''
                            }
                            <button type="button" class="fv-btn fv-btn--sm" data-toggle-pause="${escapeHtml(a.id)}">
                              ${isPaused ? 'Resume' : 'Pause'}
                            </button>
                          </td>
                        </tr>`;
                    })
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </div>

    <div class="fv-card">
      <div class="fv-card-head">
        <h3>Archived Cycle History (${filteredHistory.length})</h3>
        <div class="fv-btn-group">
          <select id="fvHistCycleFilter" class="fv-select">
            <option value="all">All Cycles</option>
            ${uniqueCycles
              .map(
                (c) =>
                  `<option value="${escapeHtml(c)}" ${historyCycleFilter === c ? 'selected' : ''}>${escapeHtml(c)}</option>`
              )
              .join('')}
          </select>
          <select id="fvHistCatFilter" class="fv-select">
            <option value="all">All Categories</option>
            ${uniqueCategories
              .map(
                (c) =>
                  `<option value="${escapeHtml(c)}" ${historyCategoryFilter === c ? 'selected' : ''}>${escapeHtml(c)}</option>`
              )
              .join('')}
          </select>
        </div>
      </div>

      <div class="fv-table-wrap">
        <table class="fv-table">
          <thead>
            <tr><th>Cycle</th><th>Allocation</th><th>Budgeted</th><th>Spent</th><th>Swept to Savings</th><th>Status</th><th>Closed</th></tr>
          </thead>
          <tbody>
            ${
              filteredHistory.length === 0
                ? '<tr><td colspan="7" class="fv-muted">No archived history matching current filters.</td></tr>'
                : filteredHistory
                    .map(
                      (h) => `
                  <tr>
                    <td><code>${escapeHtml(h.cycleKey)}</code></td>
                    <td><strong>${escapeHtml(h.title)}</strong> <small class="fv-muted">(${escapeHtml(h.category)})</small></td>
                    <td>${formatCurrency(h.budgetedAmount, currency)}</td>
                    <td>${formatCurrency(h.spentAmount, currency)}</td>
                    <td>${formatCurrency(h.unspentSwept, currency)}</td>
                    <td><span class="fv-badge">${escapeHtml(h.status)}</span></td>
                    <td>${formatDate(h.closedAt)}</td>
                  </tr>`
                    )
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  // Full Settle
  container.querySelectorAll('[data-full-settle]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const alloc = allocations.find((a) => a.id === btn.dataset.fullSettle);
      if (!alloc) return;
      alloc.spentAmount = Number(alloc.budgetedAmount) || 0;
      alloc.updatedAt = nowISO();
      try {
        await saveIncomeAllocations(`feat(allocations): full settle ${alloc.title}`);
        initAllocationsView();
        showToast(`Settled ${alloc.title} in full.`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Partial Settle Modal
  container.querySelectorAll('[data-part-settle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const alloc = allocations.find((a) => a.id === btn.dataset.partSettle);
      if (!alloc) return;
      const remaining = Math.max(0, (Number(alloc.budgetedAmount) || 0) - (Number(alloc.spentAmount) || 0));

      openModal({
        title: `Partial Settlement — ${alloc.title}`,
        bodyHtml: `
          <form id="fvPartSettleForm" class="fv-form">
            <p class="fv-muted">Remaining balance: <strong>${formatCurrency(remaining, currency)}</strong></p>
            <label class="fv-field">
              <span>Amount to Settle (${escapeHtml(currency)})</span>
              <input type="number" step="0.01" min="0.01" max="${remaining}" id="psAmount" required value="${remaining}" />
            </label>
            <label class="fv-field">
              <span>Note (optional)</span>
              <input type="text" id="psNote" placeholder="e.g. Paid via bank transfer" />
            </label>
            <button type="submit" class="fv-btn fv-btn--primary fv-btn--full">Record Payment</button>
          </form>
        `,
        onMount(modalEl) {
          modalEl.querySelector('#fvPartSettleForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const payAmount = Number(modalEl.querySelector('#psAmount').value);
            const note = modalEl.querySelector('#psNote').value.trim();

            const check = validateSettlementAmount({ remainingDue: remaining, payAmount, currency });
            if (!check.valid) {
              showToast(check.message, 'error');
              return;
            }

            alloc.spentAmount = (Number(alloc.spentAmount) || 0) + payAmount;
            if (note) alloc.notes = note;
            alloc.updatedAt = nowISO();

            try {
              await saveIncomeAllocations(`feat(allocations): partial settle ${alloc.title}`);
              closeModal();
              initAllocationsView();
              showToast(`Recorded ${formatCurrency(payAmount, currency)} toward ${alloc.title}.`, 'success');
            } catch (err) {
              showToast(err.message, 'error');
            }
          });
        }
      });
    });
  });

  // Pause / Resume Toggle
  container.querySelectorAll('[data-toggle-pause]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const alloc = allocations.find((a) => a.id === btn.dataset.togglePause);
      if (!alloc) return;
      alloc.status = alloc.status === 'paused' ? 'active' : 'paused';
      alloc.updatedAt = nowISO();
      try {
        await saveIncomeAllocations(`chore(allocations): ${alloc.status} ${alloc.title}`);
        initAllocationsView();
        showToast(`${alloc.title} is now ${alloc.status}.`, 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // History Filters
  container.querySelector('#fvHistCycleFilter').addEventListener('change', (e) => {
    historyCycleFilter = e.target.value;
    initAllocationsView();
  });
  container.querySelector('#fvHistCatFilter').addEventListener('change', (e) => {
    historyCategoryFilter = e.target.value;
    initAllocationsView();
  });
}
