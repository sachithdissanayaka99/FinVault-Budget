import { state } from '../state.js';
import {
  saveIncomeAllocations,
  saveOccasions,
  saveLoans,
  saveCustomModule,
  removeCustomModuleFile
} from '../db/excel-store.js';
import { getRemainingCapacity, validateAllocationCap } from '../core/budget-guard.js';
import { renderDrawerNav } from '../ui/drawer.js';
import { openModal, closeModal } from '../ui/modal.js';
import { showToast } from '../ui/toast.js';
import {
  escapeHtml,
  formatCurrency,
  generateId,
  currentMonthKey,
  currentDayKey,
  nowISO,
  slugify
} from '../core/utils.js';

let activeSettingsTab = 'incomes';

export function initSettingsView() {
  const root = document.getElementById('appRoot');
  const container =
    root.querySelector('#settingsContent') ||
    root.querySelector('[data-settings-root]') ||
    root;

  const currency = state.session.currency || 'LKR';
  const cap = getRemainingCapacity(state.domain.incomes, state.domain.allocations);

  container.innerHTML = `
    <div class="fv-section-head">
      <div>
        <h2>Centralized Setup & Settings</h2>
        <p class="fv-muted">
          Monthly Income: <strong>${formatCurrency(cap.totalIncome, currency)}</strong> &bull;
          Allocated: <strong>${formatCurrency(cap.totalAllocated, currency)}</strong> &bull;
          Remaining Capacity: <strong>${formatCurrency(cap.remainingCapacity, currency)}</strong>
        </p>
      </div>
    </div>

    <div class="fv-tabs">
      <button type="button" class="fv-tab ${activeSettingsTab === 'incomes' ? 'active' : ''}" data-stab="incomes">Income Streams (${state.domain.incomes.length})</button>
      <button type="button" class="fv-tab ${activeSettingsTab === 'allocations' ? 'active' : ''}" data-stab="allocations">Allocations (${state.domain.allocations.length})</button>
      <button type="button" class="fv-tab ${activeSettingsTab === 'occasions' ? 'active' : ''}" data-stab="occasions">Occasions (${state.domain.occasions.length})</button>
      <button type="button" class="fv-tab ${activeSettingsTab === 'loans' ? 'active' : ''}" data-stab="loans">Loans (${state.domain.loans.length})</button>
      <button type="button" class="fv-tab ${activeSettingsTab === 'custom' ? 'active' : ''}" data-stab="custom">Custom Modules (${state.domain.customModules.length})</button>
    </div>

    <div id="fvSettingsTabBody"></div>
  `;

  container.querySelectorAll('[data-stab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeSettingsTab = btn.dataset.stab;
      initSettingsView();
    });
  });

  const body = container.querySelector('#fvSettingsTabBody');
  if (activeSettingsTab === 'incomes') renderIncomesTab(body, currency);
  else if (activeSettingsTab === 'allocations') renderAllocationsTab(body, currency);
  else if (activeSettingsTab === 'occasions') renderOccasionsTab(body, currency);
  else if (activeSettingsTab === 'loans') renderLoansTab(body, currency);
  else if (activeSettingsTab === 'custom') renderCustomModulesTab(body);
}

function renderIncomesTab(body, currency) {
  const incomes = state.domain.incomes;
  body.innerHTML = `
    <div class="fv-card">
      <div class="fv-card-head">
        <h3>Income Streams</h3>
        <button type="button" class="fv-btn fv-btn--primary" id="fvAddIncomeBtn">+ Add Income</button>
      </div>
      <div class="fv-table-wrap">
        <table class="fv-table">
          <thead>
            <tr><th>Title</th><th>Amount</th><th>Frequency</th><th>Pay Day</th><th>Status</th><th>Actions</th></tr>
          </thead>
          <tbody>
            ${
              incomes.length === 0
                ? '<tr><td colspan="6" class="fv-muted">No income streams added yet.</td></tr>'
                : incomes
                    .map(
                      (inc) => `
                  <tr>
                    <td><strong>${escapeHtml(inc.title)}</strong></td>
                    <td>${formatCurrency(inc.amount, currency)}</td>
                    <td>${escapeHtml(inc.frequency)}</td>
                    <td>Day ${escapeHtml(inc.payDay || 1)}</td>
                    <td><span class="fv-badge ${inc.active !== false ? 'fv-badge--ok' : 'fv-badge--warn'}">${inc.active !== false ? 'Active' : 'Inactive'}</span></td>
                    <td class="fv-actions-cell">
                      <button type="button" class="fv-btn fv-btn--sm" data-edit-inc="${escapeHtml(inc.id)}">Edit</button>
                      <button type="button" class="fv-btn fv-btn--sm fv-btn--danger" data-del-inc="${escapeHtml(inc.id)}">Delete</button>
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

  const openIncomeForm = (existing = null) => {
    openModal({
      title: existing ? 'Edit Income Stream' : 'New Income Stream',
      bodyHtml: `
        <form id="fvIncomeForm" class="fv-form">
          <label class="fv-field">
            <span>Income Source Title</span>
            <input type="text" id="incTitle" required value="${escapeHtml(existing?.title || '')}" placeholder="e.g. Primary Salary" />
          </label>
          <div class="fv-grid-2">
            <label class="fv-field">
              <span>Amount (${escapeHtml(currency)})</span>
              <input type="number" step="0.01" min="0.01" id="incAmount" required value="${existing?.amount || ''}" />
            </label>
            <label class="fv-field">
              <span>Frequency</span>
              <select id="incFreq">
                <option value="monthly" ${existing?.frequency === 'monthly' ? 'selected' : ''}>Monthly</option>
                <option value="biweekly" ${existing?.frequency === 'biweekly' ? 'selected' : ''}>Bi-Weekly</option>
                <option value="weekly" ${existing?.frequency === 'weekly' ? 'selected' : ''}>Weekly</option>
                <option value="one-time" ${existing?.frequency === 'one-time' ? 'selected' : ''}>One-Time</option>
              </select>
            </label>
          </div>
          <div class="fv-grid-2">
            <label class="fv-field">
              <span>Expected Pay Day (1–31)</span>
              <input type="number" min="1" max="31" id="incPayDay" value="${existing?.payDay || 25}" />
            </label>
            <label class="fv-field">
              <span>Status</span>
              <select id="incActive">
                <option value="true" ${existing?.active !== false ? 'selected' : ''}>Active</option>
                <option value="false" ${existing?.active === false ? 'selected' : ''}>Inactive</option>
              </select>
            </label>
          </div>
          <button type="submit" class="fv-btn fv-btn--primary fv-btn--full">Save Income Stream</button>
        </form>
      `,
      onMount(modalEl) {
        modalEl.querySelector('#fvIncomeForm').addEventListener('submit', async (e) => {
          e.preventDefault();
          const payload = {
            id: existing?.id || generateId('inc'),
            title: modalEl.querySelector('#incTitle').value.trim(),
            amount: Number(modalEl.querySelector('#incAmount').value),
            frequency: modalEl.querySelector('#incFreq').value,
            payDay: Number(modalEl.querySelector('#incPayDay').value) || 1,
            active: modalEl.querySelector('#incActive').value === 'true',
            updatedAt: nowISO()
          };
          if (existing) {
            Object.assign(existing, payload);
          } else {
            state.domain.incomes.push(payload);
          }
          try {
            await saveIncomeAllocations('feat(settings): save income stream');
            closeModal();
            initSettingsView();
            showToast('Income stream saved.', 'success');
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      }
    });
  };

  body.querySelector('#fvAddIncomeBtn').addEventListener('click', () => openIncomeForm(null));
  body.querySelectorAll('[data-edit-inc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = incomes.find((i) => i.id === btn.dataset.editInc);
      if (item) openIncomeForm(item);
    });
  });
  body.querySelectorAll('[data-del-inc]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = incomes.findIndex((i) => i.id === btn.dataset.delInc);
      if (idx === -1 || !confirm('Delete this income stream?')) return;
      incomes.splice(idx, 1);
      try {
        await saveIncomeAllocations('chore(settings): delete income stream');
        initSettingsView();
        showToast('Income stream deleted.', 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function renderAllocationsTab(body, currency) {
  const allocations = state.domain.allocations;
  body.innerHTML = `
    <div class="fv-card">
      <div class="fv-card-head">
        <h3>Recurring Budget Allocations (Capacity Guarded)</h3>
        <button type="button" class="fv-btn fv-btn--primary" id="fvAddAllocBtn">+ Add Allocation</button>
      </div>
      <div class="fv-table-wrap">
        <table class="fv-table">
          <thead>
            <tr><th>Title</th><th>Category</th><th>Budgeted</th><th>Cycle</th><th>Auto-Sweep</th><th>Actions</th></tr>
          </thead>
          <tbody>
            ${
              allocations.length === 0
                ? '<tr><td colspan="6" class="fv-muted">No recurring allocations configured.</td></tr>'
                : allocations
                    .map(
                      (a) => `
                  <tr>
                    <td><strong>${escapeHtml(a.title)}</strong></td>
                    <td>${escapeHtml(a.category || 'General')}</td>
                    <td>${formatCurrency(a.budgetedAmount, currency)}</td>
                    <td>${escapeHtml(a.frequency)} (Day ${escapeHtml(a.dueDay || 1)})</td>
                    <td>${a.autoSweepToSavings ? 'Yes' : 'No'}</td>
                    <td class="fv-actions-cell">
                      <button type="button" class="fv-btn fv-btn--sm" data-edit-alloc="${escapeHtml(a.id)}">Edit</button>
                      <button type="button" class="fv-btn fv-btn--sm fv-btn--danger" data-del-alloc="${escapeHtml(a.id)}">Delete</button>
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

  const openAllocForm = (existing = null) => {
    openModal({
      title: existing ? 'Edit Allocation' : 'New Recurring Allocation',
      bodyHtml: `
        <form id="fvAllocForm" class="fv-form">
          <div class="fv-grid-2">
            <label class="fv-field">
              <span>Allocation Title</span>
              <input type="text" id="alTitle" required value="${escapeHtml(existing?.title || '')}" placeholder="e.g. Groceries & Dining" />
            </label>
            <label class="fv-field">
              <span>Category</span>
              <input type="text" id="alCat" required value="${escapeHtml(existing?.category || 'Living')}" placeholder="e.g. Housing, Savings, Utilities" />
            </label>
          </div>
          <div class="fv-grid-2">
            <label class="fv-field">
              <span>Budgeted Amount (${escapeHtml(currency)})</span>
              <input type="number" step="0.01" min="0.01" id="alAmount" required value="${existing?.budgetedAmount || ''}" />
            </label>
            <label class="fv-field">
              <span>Cycle Frequency</span>
              <select id="alFreq">
                <option value="monthly" ${existing?.frequency !== 'daily' ? 'selected' : ''}>Monthly</option>
                <option value="daily" ${existing?.frequency === 'daily' ? 'selected' : ''}>Daily</option>
              </select>
            </label>
          </div>
          <div class="fv-grid-2">
            <label class="fv-field">
              <span>Due Day (1–31)</span>
              <input type="number" min="1" max="31" id="alDueDay" value="${existing?.dueDay || 5}" />
            </label>
            <label class="fv-field">
              <span>Unspent Surplus Handling</span>
              <select id="alSweep">
                <option value="true" ${existing?.autoSweepToSavings ? 'selected' : ''}>Auto-Sweep to Savings on Rollover</option>
                <option value="false" ${!existing?.autoSweepToSavings ? 'selected' : ''}>Archive Only</option>
              </select>
            </label>
          </div>
          <button type="submit" class="fv-btn fv-btn--primary fv-btn--full">Validate Cap & Save</button>
        </form>
      `,
      onMount(modalEl) {
        modalEl.querySelector('#fvAllocForm').addEventListener('submit', async (e) => {
          e.preventDefault();
          const candidateAmount = Number(modalEl.querySelector('#alAmount').value);
          const frequency = modalEl.querySelector('#alFreq').value;

          const check = validateAllocationCap({
            incomes: state.domain.incomes,
            allocations: state.domain.allocations,
            candidateAmount,
            frequency,
            excludeId: existing?.id || null,
            currency
          });

          if (!check.valid) {
            showToast(check.message, 'error', 5000);
            return;
          }

          const payload = {
            id: existing?.id || generateId('alc'),
            title: modalEl.querySelector('#alTitle').value.trim(),
            category: modalEl.querySelector('#alCat').value.trim() || 'General',
            budgetedAmount: candidateAmount,
            spentAmount: existing ? Number(existing.spentAmount) || 0 : 0,
            frequency,
            dueDay: Number(modalEl.querySelector('#alDueDay').value) || 1,
            status: existing?.status || 'active',
            autoSweepToSavings: modalEl.querySelector('#alSweep').value === 'true',
            cycleKey: existing?.cycleKey || (frequency === 'daily' ? currentDayKey() : currentMonthKey()),
            updatedAt: nowISO()
          };

          if (existing) {
            Object.assign(existing, payload);
          } else {
            state.domain.allocations.push(payload);
          }

          try {
            await saveIncomeAllocations('feat(settings): save recurring allocation');
            closeModal();
            initSettingsView();
            showToast('Allocation saved within capacity.', 'success');
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      }
    });
  };

  body.querySelector('#fvAddAllocBtn').addEventListener('click', () => openAllocForm(null));
  body.querySelectorAll('[data-edit-alloc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = allocations.find((a) => a.id === btn.dataset.editAlloc);
      if (item) openAllocForm(item);
    });
  });
  body.querySelectorAll('[data-del-alloc]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = allocations.findIndex((a) => a.id === btn.dataset.delAlloc);
      if (idx === -1 || !confirm('Delete this allocation?')) return;
      allocations.splice(idx, 1);
      try {
        await saveIncomeAllocations('chore(settings): delete allocation');
        initSettingsView();
        showToast('Allocation deleted.', 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function renderOccasionsTab(body, currency) {
  const occasions = state.domain.occasions;
  body.innerHTML = `
    <div class="fv-card">
      <div class="fv-card-head">
        <h3>Occasion Budgets</h3>
        <button type="button" class="fv-btn fv-btn--primary" id="fvAddOccBtn">+ Add Occasion</button>
      </div>
      <div class="fv-table-wrap">
        <table class="fv-table">
          <thead>
            <tr><th>Occasion</th><th>Event Date</th><th>Target Budget</th><th>Status</th><th>Actions</th></tr>
          </thead>
          <tbody>
            ${
              occasions.length === 0
                ? '<tr><td colspan="5" class="fv-muted">No occasions set up yet.</td></tr>'
                : occasions
                    .map(
                      (o) => `
                  <tr>
                    <td><strong>${escapeHtml(o.title)}</strong></td>
                    <td>${escapeHtml(o.eventDate || '—')}</td>
                    <td>${formatCurrency(o.targetBudget, currency)}</td>
                    <td><span class="fv-badge">${escapeHtml(o.status || 'active')}</span></td>
                    <td class="fv-actions-cell">
                      <button type="button" class="fv-btn fv-btn--sm" data-edit-occ="${escapeHtml(o.id)}">Edit</button>
                      <button type="button" class="fv-btn fv-btn--sm fv-btn--danger" data-del-occ="${escapeHtml(o.id)}">Delete</button>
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

  const openOccForm = (existing = null) => {
    openModal({
      title: existing ? 'Edit Occasion' : 'New Occasion Budget',
      bodyHtml: `
        <form id="fvOccForm" class="fv-form">
          <label class="fv-field">
            <span>Occasion Title</span>
            <input type="text" id="occTitle" required value="${escapeHtml(existing?.title || '')}" placeholder="e.g. Kandy Trip / New Year" />
          </label>
          <div class="fv-grid-2">
            <label class="fv-field">
              <span>Event Date</span>
              <input type="date" id="occDate" value="${escapeHtml(existing?.eventDate || '')}" />
            </label>
            <label class="fv-field">
              <span>Target Budget (${escapeHtml(currency)})</span>
              <input type="number" step="0.01" min="0" id="occBudget" required value="${existing?.targetBudget || ''}" />
            </label>
          </div>
          <label class="fv-field">
            <span>Status</span>
            <select id="occStatus">
              <option value="active" ${existing?.status !== 'completed' ? 'selected' : ''}>Active</option>
              <option value="completed" ${existing?.status === 'completed' ? 'selected' : ''}>Completed</option>
            </select>
          </label>
          <button type="submit" class="fv-btn fv-btn--primary fv-btn--full">Save Occasion</button>
        </form>
      `,
      onMount(modalEl) {
        modalEl.querySelector('#fvOccForm').addEventListener('submit', async (e) => {
          e.preventDefault();
          const payload = {
            id: existing?.id || generateId('occ'),
            title: modalEl.querySelector('#occTitle').value.trim(),
            eventDate: modalEl.querySelector('#occDate').value,
            targetBudget: Number(modalEl.querySelector('#occBudget').value) || 0,
            status: modalEl.querySelector('#occStatus').value,
            updatedAt: nowISO()
          };
          if (existing) Object.assign(existing, payload);
          else state.domain.occasions.push(payload);

          try {
            await saveOccasions('feat(settings): save occasion budget');
            closeModal();
            initSettingsView();
            showToast('Occasion saved.', 'success');
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      }
    });
  };

  body.querySelector('#fvAddOccBtn').addEventListener('click', () => openOccForm(null));
  body.querySelectorAll('[data-edit-occ]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = occasions.find((o) => o.id === btn.dataset.editOcc);
      if (item) openOccForm(item);
    });
  });
  body.querySelectorAll('[data-del-occ]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = occasions.findIndex((o) => o.id === btn.dataset.delOcc);
      if (idx === -1 || !confirm('Delete this occasion and its expense items?')) return;
      const [removed] = occasions.splice(idx, 1);
      state.domain.occasionExpenses = state.domain.occasionExpenses.filter(
        (e) => e.occasionId !== removed.id
      );
      try {
        await saveOccasions('chore(settings): delete occasion');
        initSettingsView();
        showToast('Occasion deleted.', 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function renderLoansTab(body, currency) {
  const loans = state.domain.loans;
  body.innerHTML = `
    <div class="fv-card">
      <div class="fv-card-head">
        <h3>Loan Facilities</h3>
        <button type="button" class="fv-btn fv-btn--primary" id="fvAddLoanBtn">+ Add Loan</button>
      </div>
      <div class="fv-table-wrap">
        <table class="fv-table">
          <thead>
            <tr><th>Facility</th><th>Lender</th><th>Installment</th><th>Term</th><th>Due Day</th><th>Actions</th></tr>
          </thead>
          <tbody>
            ${
              loans.length === 0
                ? '<tr><td colspan="6" class="fv-muted">No loan facilities configured.</td></tr>'
                : loans
                    .map(
                      (l) => `
                  <tr>
                    <td><strong>${escapeHtml(l.title)}</strong></td>
                    <td>${escapeHtml(l.lender)}</td>
                    <td>${formatCurrency(l.installmentAmount, currency)}</td>
                    <td>${l.paidInstallments || 0} / ${l.totalInstallments}</td>
                    <td>Day ${escapeHtml(l.dueDay || 1)}</td>
                    <td class="fv-actions-cell">
                      <button type="button" class="fv-btn fv-btn--sm" data-edit-loan="${escapeHtml(l.id)}">Edit</button>
                      <button type="button" class="fv-btn fv-btn--sm fv-btn--danger" data-del-loan="${escapeHtml(l.id)}">Delete</button>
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

  const openLoanForm = (existing = null) => {
    openModal({
      title: existing ? 'Edit Loan Facility' : 'New Loan Facility',
      bodyHtml: `
        <form id="fvLoanForm" class="fv-form">
          <div class="fv-grid-2">
            <label class="fv-field">
              <span>Loan Title</span>
              <input type="text" id="lnTitle" required value="${escapeHtml(existing?.title || '')}" placeholder="e.g. Vehicle Lease" />
            </label>
            <label class="fv-field">
              <span>Lender / Bank</span>
              <input type="text" id="lnLender" required value="${escapeHtml(existing?.lender || '')}" placeholder="e.g. Commercial Bank" />
            </label>
          </div>
          <div class="fv-grid-2">
            <label class="fv-field">
              <span>Monthly Installment (${escapeHtml(currency)})</span>
              <input type="number" step="0.01" min="0.01" id="lnInstAmt" required value="${existing?.installmentAmount || ''}" />
            </label>
            <label class="fv-field">
              <span>Total Installments (Months)</span>
              <input type="number" min="1" id="lnTotalInst" required value="${existing?.totalInstallments || 12}" />
            </label>
          </div>
          <div class="fv-grid-2">
            <label class="fv-field">
              <span>Already Paid Installments</span>
              <input type="number" min="0" id="lnPaidInst" value="${existing?.paidInstallments || 0}" />
            </label>
            <label class="fv-field">
              <span>Monthly Due Day (1–31)</span>
              <input type="number" min="1" max="31" id="lnDueDay" value="${existing?.dueDay || 15}" />
            </label>
          </div>
          <button type="submit" class="fv-btn fv-btn--primary fv-btn--full">Save Loan Facility</button>
        </form>
      `,
      onMount(modalEl) {
        modalEl.querySelector('#fvLoanForm').addEventListener('submit', async (e) => {
          e.preventDefault();
          const instAmt = Number(modalEl.querySelector('#lnInstAmt').value);
          const totalInst = Number(modalEl.querySelector('#lnTotalInst').value);
          const paidInst = Math.min(totalInst, Number(modalEl.querySelector('#lnPaidInst').value) || 0);

          const payload = {
            id: existing?.id || generateId('ln'),
            title: modalEl.querySelector('#lnTitle').value.trim(),
            lender: modalEl.querySelector('#lnLender').value.trim(),
            installmentAmount: instAmt,
            totalInstallments: totalInst,
            paidInstallments: paidInst,
            totalPayable: instAmt * totalInst,
            dueDay: Number(modalEl.querySelector('#lnDueDay').value) || 1,
            status: paidInst >= totalInst ? 'closed' : 'active',
            updatedAt: nowISO()
          };

          if (existing) Object.assign(existing, payload);
          else state.domain.loans.push(payload);

          try {
            await saveLoans('feat(settings): save loan facility');
            closeModal();
            initSettingsView();
            showToast('Loan facility saved.', 'success');
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      }
    });
  };

  body.querySelector('#fvAddLoanBtn').addEventListener('click', () => openLoanForm(null));
  body.querySelectorAll('[data-edit-loan]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = loans.find((l) => l.id === btn.dataset.editLoan);
      if (item) openLoanForm(item);
    });
  });
  body.querySelectorAll('[data-del-loan]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = loans.findIndex((l) => l.id === btn.dataset.delLoan);
      if (idx === -1 || !confirm('Delete this loan facility and its payment ledger?')) return;
      const [removed] = loans.splice(idx, 1);
      state.domain.loanPayments = state.domain.loanPayments.filter(
        (p) => p.loanId !== removed.id
      );
      try {
        await saveLoans('chore(settings): delete loan facility');
        initSettingsView();
        showToast('Loan facility deleted.', 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function renderCustomModulesTab(body) {
  const modules = state.domain.customModules;
  body.innerHTML = `
    <div class="fv-card">
      <div class="fv-card-head">
        <h3>Custom Encrypted Excel Modules (<code>data/custom_*.xlsx</code>)</h3>
        <button type="button" class="fv-btn fv-btn--primary" id="fvAddCustomModBtn">+ Create Custom Module</button>
      </div>
      <div class="fv-table-wrap">
        <table class="fv-table">
          <thead>
            <tr><th>Module Title</th><th>File</th><th>Fields</th><th>Entries</th><th>Actions</th></tr>
          </thead>
          <tbody>
            ${
              modules.length === 0
                ? '<tr><td colspan="5" class="fv-muted">No custom modules created yet. Create modules like Subscriptions, Investments, or Assets.</td></tr>'
                : modules
                    .map(
                      (m) => `
                  <tr>
                    <td><strong>${escapeHtml(m.title)}</strong></td>
                    <td><code>data/${escapeHtml(m.fileName)}</code></td>
                    <td>${(m.fields || []).map((f) => escapeHtml(f.label)).join(', ')}</td>
                    <td>${(m.entries || []).length}</td>
                    <td>
                      <button type="button" class="fv-btn fv-btn--sm fv-btn--danger" data-del-cmod="${escapeHtml(m.slug)}">Delete File</button>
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

  body.querySelector('#fvAddCustomModBtn').addEventListener('click', () => {
    openModal({
      title: 'Create Custom Encrypted Module',
      bodyHtml: `
        <form id="fvCustomModForm" class="fv-form">
          <label class="fv-field">
            <span>Module Name</span>
            <input type="text" id="cmTitle" required placeholder="e.g. Subscriptions" />
          </label>
          <label class="fv-field">
            <span>Description</span>
            <input type="text" id="cmDesc" placeholder="Track recurring SaaS & utility subscriptions" />
          </label>
          <label class="fv-field">
            <span>Fields (comma-separated, e.g. Service, Amount:number, RenewalDate:date, Status)</span>
            <input type="text" id="cmFields" required value="Name, Amount:number, DueDate:date, Status" />
          </label>
          <button type="submit" class="fv-btn fv-btn--primary fv-btn--full">Provision custom_*.xlsx</button>
        </form>
      `,
      onMount(modalEl) {
        modalEl.querySelector('#fvCustomModForm').addEventListener('submit', async (e) => {
          e.preventDefault();
          const title = modalEl.querySelector('#cmTitle').value.trim();
          const slug = slugify(title);
          if (state.domain.customModules.some((m) => m.slug === slug)) {
            showToast('A custom module with that name already exists.', 'error');
            return;
          }

          const rawFields = modalEl.querySelector('#cmFields').value.split(',');
          const fields = rawFields
            .map((part) => part.trim())
            .filter(Boolean)
            .map((part) => {
              const [label, typeRaw] = part.split(':').map((s) => s.trim());
              return {
                key: slugify(label),
                label,
                type: ['number', 'date'].includes(typeRaw) ? typeRaw : 'text'
              };
            });

          const newMod = {
            id: generateId('mod'),
            slug,
            fileName: `custom_${slug}.xlsx`,
            title,
            description: modalEl.querySelector('#cmDesc').value.trim(),
            fields,
            entries: []
          };

          try {
            await saveCustomModule(newMod, `feat(custom): provision ${newMod.fileName}`);
            state.domain.customModules.push(newMod);
            renderDrawerNav();
            closeModal();
            initSettingsView();
            showToast(`Created data/${newMod.fileName}.`, 'success');
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      }
    });
  });

  body.querySelectorAll('[data-del-cmod]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const mod = state.domain.customModules.find((m) => m.slug === btn.dataset.delCmod);
      if (!mod || !confirm(`Delete ${mod.title} and its encrypted Excel file from GitHub?`)) return;
      try {
        await removeCustomModuleFile(mod);
        renderDrawerNav();
        initSettingsView();
        showToast(`Deleted ${mod.title}.`, 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}
