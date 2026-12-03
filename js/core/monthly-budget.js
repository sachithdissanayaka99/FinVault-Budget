import { getIncomeProjection } from "./cashflow.js";
import { getLoanScheduleCount } from "./payment-schedule.js";

function sumMonthLoanPayments(payments, loanId, month) {
  return payments
    .filter(payment => payment.Loan_ID === loanId && payment.Month === month)
    .reduce((sum, payment) => sum + Number(payment.Amount_Paid || 0), 0);
}

function getMonthlyBudget(db, month, excludeAllocationId = "") {
  const projectedIncome = getIncomeProjection(db.salaries, month);
  const allocations = db.allocations.filter(allocation =>
    allocation.Month === month && allocation.ID !== excludeAllocationId
  );
  const allocated = allocations.reduce((sum, allocation) => sum + Math.max(
    Number(allocation.Allocated_Amount || 0),
    Number(allocation.Actual_Used || 0)
  ), 0);

  const loanCommitments = db.loans.reduce((sum, loan) => {
    const scheduled = getLoanScheduleCount(loan, month) * Number(loan.Installment_Amount || 0);
    const paid = sumMonthLoanPayments(db.loanPayments, loan.Loan_ID, month);
    return sum + Math.max(scheduled, paid);
  }, 0);

  const occasionCommitments = db.occasions.reduce((sum, occasion) => {
    if (!occasion.Event_Date) return sum;
    const dueMonth = String(occasion.Event_Date).slice(0, 7);
    const paid = db.occasionExpenses
      .filter(expense => expense.Occasion_ID === occasion.Occasion_ID)
      .reduce((expenseSum, expense) => expenseSum + Number(expense.Paid_Amount || 0), 0);
    const paidThisMonth = (db.occasionPayments || [])
      .filter(payment => payment.Occasion_ID === occasion.Occasion_ID && payment.Month === month)
      .reduce((paymentSum, payment) => paymentSum + Number(payment.Amount_Paid || 0), 0);
    const remaining = Math.max(0, Number(occasion.Total_Budget || 0) - paid);
    if (dueMonth > month || (occasion.Status === "Completed" && dueMonth < month)) {
      return sum + paidThisMonth;
    }
    return sum + Math.max(remaining, paidThisMonth);
  }, 0);

  const commitments = allocated + loanCommitments + occasionCommitments;
  return {
    month,
    projectedIncome: projectedIncome.projected,
    accruedIncome: projectedIncome.accrued,
    allocated,
    loanCommitments,
    occasionCommitments,
    commitments,
    available: projectedIncome.projected - commitments
  };
}

export { getMonthlyBudget };
