import { state } from '../state.js';
import { getRemainingCapacity } from './budget-guard.js';
import { formatCurrency, todayISO } from './utils.js';

export function exportExecutiveStatementPdf() {
  if (!window.jspdf || !window.jspdf.jsPDF) {
    throw new Error('jsPDF library is not loaded in index.html.');
  }

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const currency = state.session.currency || 'LKR';
  const { incomes, allocations, occasions, loans } = state.domain;
  const cap = getRemainingCapacity(incomes, allocations);

  let y = 44;
  const left = 40;
  const pageWidth = doc.internal.pageSize.getWidth();

  const checkPage = (needed = 40) => {
    if (y + needed > 780) {
      doc.addPage();
      y = 44;
    }
  };

  // Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 76, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('FineVault-Budget Executive Statement', left, 34);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(
    `Workspace: ${state.session.owner}/${state.session.repo}  |  Generated: ${todayISO()}  |  User: ${state.session.displayName}`,
    left,
    54
  );

  y = 102;
  doc.setTextColor(15, 23, 42);

  // KPI Summary
  const totalSpent = allocations.reduce((s, a) => s + (Number(a.spentAmount) || 0), 0);
  const loanRemaining = loans.reduce((s, l) => {
    const total = Number(l.totalPayable) || 0;
    const paid = (Number(l.paidInstallments) || 0) * (Number(l.installmentAmount) || 0);
    return s + Math.max(0, total - paid);
  }, 0);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('1. Executive Summary', left, y);
  y += 18;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`Monthly Income Capacity: ${formatCurrency(cap.totalIncome, currency)}`, left, y);
  doc.text(`Total Monthly Allocated: ${formatCurrency(cap.totalAllocated, currency)}`, 300, y);
  y += 16;
  doc.text(`Current Cycle Spent: ${formatCurrency(totalSpent, currency)}`, left, y);
  doc.text(`Unallocated Capacity: ${formatCurrency(cap.remainingCapacity, currency)}`, 300, y);
  y += 16;
  doc.text(`Outstanding Loan Balance: ${formatCurrency(loanRemaining, currency)}`, left, y);
  y += 28;

  // Allocations Table
  checkPage(60);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('2. Recurring Allocations', left, y);
  y += 18;
  doc.setFontSize(9);
  doc.text('Title', left, y);
  doc.text('Category', 200, y);
  doc.text('Budgeted', 310, y);
  doc.text('Spent', 405, y);
  doc.text('Status', 495, y);
  y += 6;
  doc.line(left, y, pageWidth - left, y);
  y += 14;

  doc.setFont('helvetica', 'normal');
  if (allocations.length === 0) {
    doc.text('No recurring allocations recorded.', left, y);
    y += 18;
  } else {
    for (const a of allocations) {
      checkPage(20);
      doc.text(String(a.title || '').slice(0, 26), left, y);
      doc.text(String(a.category || 'General').slice(0, 16), 200, y);
      doc.text(formatCurrency(a.budgetedAmount, currency), 310, y);
      doc.text(formatCurrency(a.spentAmount, currency), 405, y);
      doc.text(String(a.status || 'active').toUpperCase(), 495, y);
      y += 16;
    }
  }
  y += 14;

  // Occasions Section
  checkPage(60);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('3. Occasion Budgets', left, y);
  y += 18;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  if (occasions.length === 0) {
    doc.text('No occasions recorded.', left, y);
    y += 18;
  } else {
    for (const occ of occasions) {
      checkPage(20);
      const expPaid = state.domain.occasionExpenses
        .filter((e) => e.occasionId === occ.id)
        .reduce((s, e) => s + (Number(e.paidAmount) || 0), 0);
      doc.text(
        `${occ.title} (${occ.eventDate || 'No date'}) — Budget: ${formatCurrency(occ.targetBudget, currency)} | Paid: ${formatCurrency(expPaid, currency)}`,
        left,
        y
      );
      y += 16;
    }
  }
  y += 14;

  // Loans Section
  checkPage(60);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('4. Loan Facilities', left, y);
  y += 18;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  if (loans.length === 0) {
    doc.text('No loan facilities recorded.', left, y);
  } else {
    for (const l of loans) {
      checkPage(20);
      doc.text(
        `${l.title} (${l.lender}) — Installments: ${l.paidInstallments || 0}/${l.totalInstallments} @ ${formatCurrency(l.installmentAmount, currency)}`,
        left,
        y
      );
      y += 16;
    }
  }

  doc.save(`FineVault_Statement_${todayISO()}.pdf`);
}
