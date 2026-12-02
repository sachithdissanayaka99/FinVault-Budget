import { state } from '../state.js';
import { saveLoans } from '../db/excel-store.js';
import { openModal, closeModal } from '../ui/modal.js';
import { showToast } from '../ui/toast.js';
import {
  escapeHtml,
  formatCurrency,
  calcPercent,
  generateId,
  todayISO,
  nowISO,
  formatDate
} from '../core/utils.js';

export function initLoansView() {
  const root = document.getElementById('appRoot');
  const container =
    root.querySelector('#loansContent') ||
    root.querySelector('[data-loans-root]') ||
    root;

  const currency = state.session.currency || 'LKR';
  const loans = state.domain.loans || [];
  const payments = [...(state.domain.loanPayments || [])].sort((a, b) =>
    String(b.paymentDate || '').localeCompare(String(a.paymentDate || ''))
  );

  container.innerHTML = `
    <div class="fv-section-head">
      <div>
        <h2>Loans & Installment Ledger</h2>
        <p class="fv-muted">Track amortization progress and settle monthly loan installments.</p>
      </div>
    </div>

    <div class="fv-kpi-grid">
      ${
        loans.length === 0
          ? '<div class="fv-card"><p class="fv-muted">No loans configured. Add loan facilities in Setup & Settings.</p></div>'
          : loans
              .map((l) => {
                const paidCount = Number(l.paidInstallments) || 0;
                const totalCount = Number(l.totalInstallments) || 1;
                const instAmt = Number(l.installmentAmount) || 0;
                const remainingBalance = Math.max(0, (totalCount - paidCount) * instAmt);
                const pct = calcPercent(paidCount, totalCount);
                const isClosed = paidCount >= totalCount || l.status === 'closed';

                return `
                  <div class="fv-card">
                    <div class="fv-card-head">
                      <div>
                        <h3>${escapeHtml(l.title)}</h3>
                        <small class="fv-muted">${escapeHtml(l.lender)} &bull; Due Day ${escapeHtml(l.dueDay || 1)}</small>
                      </div>
                      <span class="fv-badge ${isClosed ? 'fv-badge--ok' : ''}">${isClosed ? 'Closed' : 'Active'}</span>
                    </div>
                    <p>
                      Installment: <strong>${formatCurrency(instAmt, currency)}</strong><br/>
                      Progress: <strong>${paidCount} / ${totalCount}</strong> (${pct}%)<br/>
                      Remaining Balance: <strong>${formatCurrency(remainingBalance, currency)}</strong>
                    </p>
                    <div class="fv-progress"><div class="fv-progress__bar" style="width:${pct}%"></div></div>
                    ${
                      !isClosed
                        ? `<button type="button" class="fv-btn fv-btn--primary fv-btn--full" style="margin-top:12px;" data-pay-loan="${escapeHtml(l.id)}">
                            Pay Installment #${paidCount + 1}
                          </button>`
                        : ''
                    }
                  </div>`;
              })
              .join('')
      }
    </div>

    <div class="fv-card">
      <h3>Installment Payment Ledger (${payments.length})</h3>
      <div class="fv-table-wrap">
        <table class="fv-table">
          <thead>
            <tr><th>Date</th><th>Loan Facility</th><th>Installment #</th><th>Amount Paid</th><th>Method / Ref</th></tr>
          </thead>
          <tbody>
            ${
              payments.length === 0
                ? '<tr><td colspan="5" class="fv-muted">No loan payments recorded yet.</td></tr>'
                : payments
                    .map((p) => {
                      const loan = loans.find((l) => l.id === p.loanId);
                      return `
                        <tr>
                          <td>${formatDate(p.paymentDate)}</td>
                          <td><strong>${escapeHtml(loan?.title || 'Loan')}</strong></td>
                          <td>#${escapeHtml(p.installmentNo)}</td>
                          <td>${formatCurrency(p.amountPaid, currency)}</td>
                          <td>${escapeHtml(p.method || 'Bank Transfer')} ${p.notes ? `— ${escapeHtml(p.notes)}` : ''}</td>
                        </tr>`;
                    })
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-pay-loan]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const loan = loans.find((l) => l.id === btn.dataset.payLoan);
      if (!loan) return;
      const nextNo = (Number(loan.paidInstallments) || 0) + 1;

      openModal({
        title: `Settle Installment #${nextNo} — ${loan.title}`,
        bodyHtml: `
          <form id="fvLoanPayForm" class="fv-form">
            <label class="fv-field">
              <span>Amount Paid (${escapeHtml(currency)})</span>
              <input type="number" step="0.01" min="0.01" id="lpAmt" required value="${loan.installmentAmount}" />
            </label>
            <div class="fv-grid-2">
              <label class="fv-field">
                <span>Payment Date</span>
                <input type="date" id="lpDate" required value="${todayISO()}" />
              </label>
              <label class="fv-field">
                <span>Method</span>
                <input type="text" id="lpMethod" value="Bank Transfer" />
              </label>
            </div>
            <label class="fv-field">
              <span>Reference / Notes</span>
              <input type="text" id="lpNotes" placeholder="e.g. Receipt #4821" />
            </label>
            <button type="submit" class="fv-btn fv-btn--primary fv-btn--full">Confirm Installment Payment</button>
          </form>
        `,
        onMount(modalEl) {
          modalEl.querySelector('#fvLoanPayForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const amountPaid = Number(modalEl.querySelector('#lpAmt').value);

            loan.paidInstallments = nextNo;
            if (loan.paidInstallments >= Number(loan.totalInstallments)) {
              loan.status = 'closed';
            }
            loan.updatedAt = nowISO();

            state.domain.loanPayments.unshift({
              id: generateId('lpay'),
              loanId: loan.id,
              installmentNo: nextNo,
              amountPaid,
              paymentDate: modalEl.querySelector('#lpDate').value,
              method: modalEl.querySelector('#lpMethod').value.trim(),
              notes: modalEl.querySelector('#lpNotes').value.trim(),
              updatedAt: nowISO()
            });

            try {
              await saveLoans(`feat(loans): record installment #${nextNo} for ${loan.title}`);
              closeModal();
              initLoansView();
              showToast(`Installment #${nextNo} recorded for ${loan.title}.`, 'success');
            } catch (err) {
              showToast(err.message, 'error');
            }
          });
        }
      });
    });
  });
}
