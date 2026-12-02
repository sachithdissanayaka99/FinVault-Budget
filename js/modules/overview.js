import { state } from '../state.js';
import { getRemainingCapacity } from '../core/budget-guard.js';
import { runCycleRollover } from '../core/cycle-engine.js';
import { exportExecutiveStatementPdf } from '../core/pdf-export.js';
import { loadAllDomainData } from '../db/excel-store.js';
import { showToast } from '../ui/toast.js';
import {
  escapeHtml,
  formatCurrency,
  calcPercent,
  daysUntilDue
} from '../core/utils.js';

export function initOverviewView(onNavigate) {
  const root = document.getElementById('appRoot');
  const container =
    root.querySelector('#overviewContent') ||
    root.querySelector('[data-overview-root]') ||
    root;

  const currency = state.session.currency || 'LKR';
  const { incomes, allocations, occasions, occasionExpenses, loans } = state.domain;
  const cap = getRemainingCapacity(incomes, allocations);

  const activeAllocs = allocations.filter((a) => a.status !== 'paused');
  const totalBudgeted = activeAllocs.reduce((s, a) => s + (Number(a.budgetedAmount) || 0), 0);
  const totalSpent = activeAllocs.reduce((s, a) => s + (Number(a.spentAmount) || 0), 0);
  const spendPct = calcPercent(totalSpent, totalBudgeted);

  const activeLoans = loans.filter((l) => l.status !== 'closed');
  const totalLoanBalance = activeLoans.reduce((s, l) => {
    const remInst = Math.max(0, (Number(l.totalInstallments) || 0) - (Number(l.paidInstallments) || 0));
    return s + remInst * (Number(l.installmentAmount) || 0);
  }, 0);

  const activeOccasions = occasions.filter((o) => o.status !== 'completed');
  const totalOccasionRemaining = activeOccasions.reduce((s, occ) => {
    const paid = occasionExpenses
      .filter((e) => e.occasionId === occ.id)
      .reduce((sum, e) => sum + (Number(e.paidAmount) || 0), 0);
    return s + Math.max(0, (Number(occ.targetBudget) || 0) - paid);
  }, 0);

  // Upcoming commitments due within next 10 days
  const upcoming = [
    ...activeAllocs
      .filter((a) => (Number(a.spentAmount) || 0) < (Number(a.budgetedAmount) || 0))
      .map((a) => ({
        type: 'Allocation',
        title: a.title,
        dueIn: daysUntilDue(a.dueDay),
        amount: (Number(a.budgetedAmount) || 0) - (Number(a.spentAmount) || 0),
        view: 'allocations'
      })),
    ...activeLoans.map((l) => ({
      type: 'Loan Installment',
      title: `${l.title} (${l.lender})`,
      dueIn: daysUntilDue(l.dueDay),
      amount: Number(l.installmentAmount) || 0,
      view: 'loans'
    }))
  ]
    .filter((item) => item.dueIn !== null && item.dueIn <= 12)
    .sort((a, b) => a.dueIn - b.dueIn);

  container.innerHTML = `
    <div class="fv-section-head">
      <div>
        <h2>Executive Overview</h2>
        <p class="fv-muted">Real-time encrypted workspace snapshot for <strong>${escapeHtml(state.session.owner)}/${escapeHtml(state.session.repo)}</strong></p>
      </div>
      <div class="fv-btn-group">
        <button type="button" class="fv-btn" id="fvOvSyncBtn">Refresh</button>
        <button type="button" class="fv-btn" id="fvOvRolloverBtn">Cycle Rollover</button>
        <button type="button" class="fv-btn fv-btn--primary" id="fvOvPdfBtn">Export PDF</button>
      </div>
    </div>

    <div class="fv-kpi-grid">
      <div class="fv-card fv-kpi">
        <span class="fv-kpi__label">Monthly Income</span>
        <strong class="fv-kpi__val">${formatCurrency(cap.totalIncome, currency)}</strong>
        <small class="fv-muted">${incomes.filter((i) => i.active !== false).length} active stream(s)</small>
      </div>
      <div class="fv-card fv-kpi">
        <span class="fv-kpi__label">Cycle Budgeted / Spent</span>
        <strong class="fv-kpi__val">${formatCurrency(totalSpent, currency)}</strong>
        <small class="fv-muted">of ${formatCurrency(totalBudgeted, currency)} (${spendPct}%)</small>
        <div class="fv-progress"><div class="fv-progress__bar" style="width:${spendPct}%"></div></div>
      </div>
      <div class="fv-card fv-kpi">
        <span class="fv-kpi__label">Unallocated Capacity</span>
        <strong class="fv-kpi__val">${formatCurrency(cap.remainingCapacity, currency)}</strong>
        <small class="fv-muted">${cap.utilizationPercent}% income allocated</small>
      </div>
      <div class="fv-card fv-kpi">
        <span class="fv-kpi__label">Outstanding Loans</span>
        <strong class="fv-kpi__val">${formatCurrency(totalLoanBalance, currency)}</strong>
        <small class="fv-muted">${activeLoans.length} active facility(ies)</small>
      </div>
    </div>

    <div class="fv-grid-2">
      <div class="fv-card">
        <div class="fv-card-head">
          <h3>Upcoming Due Commitments (Next 12 Days)</h3>
        </div>
        ${
          upcoming.length === 0
            ? '<p class="fv-muted">No pending allocations or loan installments due in the next 12 days.</p>'
            : `<ul class="fv-list">
                ${upcoming
                  .map(
                    (u) => `
                  <li class="fv-list-row">
                    <div>
                      <strong>${escapeHtml(u.title)}</strong>
                      <div class="fv-muted">${escapeHtml(u.type)} &bull; ${u.dueIn === 0 ? 'Due Today' : `In ${u.dueIn} day(s)`}</div>
                    </div>
                    <button type="button" class="fv-btn fv-btn--sm" data-jump-view="${u.view}">
                      ${formatCurrency(u.amount, currency)}
                    </button>
                  </li>`
                  )
                  .join('')}
              </ul>`
        }
      </div>

      <div class="fv-card">
        <h3>Quick Execution</h3>
        <div class="fv-quick-grid">
          <button type="button" class="fv-btn fv-btn--full" data-jump-view="allocations">Settle Recurring Allocations</button>
          <button type="button" class="fv-btn fv-btn--full" data-jump-view="occasions">Log Occasion Payments (${formatCurrency(totalOccasionRemaining, currency)} left)</button>
          <button type="button" class="fv-btn fv-btn--full" data-jump-view="loans">Pay Loan Installments</button>
          <button type="button" class="fv-btn fv-btn--full" data-jump-view="settings">Configure Incomes & Budgets</button>
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-jump-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (onNavigate) onNavigate(btn.dataset.jumpView);
    });
  });

  container.querySelector('#fvOvPdfBtn').addEventListener('click', () => {
    try {
      exportExecutiveStatementPdf();
      showToast('Executive PDF statement downloaded.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  container.querySelector('#fvOvSyncBtn').addEventListener('click', async () => {
    try {
      await loadAllDomainData();
      initOverviewView(onNavigate);
      showToast('Encrypted data refreshed from GitHub.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  container.querySelector('#fvOvRolloverBtn').addEventListener('click', async () => {
    if (!confirm('Archive current cycle balances and reset active allocations for a new cycle?')) return;
    try {
      const res = await runCycleRollover(true);
      initOverviewView(onNavigate);
      showToast(
        `Rolled over ${res.rolledCount} allocation(s). Swept ${formatCurrency(res.totalSwept, currency)} to savings.`,
        'success'
      );
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}
