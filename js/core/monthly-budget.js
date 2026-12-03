import { getIncomeProjection } from "./cashflow.js";
import { getLoanScheduledAmount } from "./payment-schedule.js";
import { getMonthlyAllocations } from "./monthly-plans.js";

function sumMonthLoanPayments(payments, loanId, month) {
  return payments
    .filter(payment => payment.Loan_ID === loanId && payment.Month === month)
    .reduce((sum, payment) => sum + Number(payment.Amount_Paid || 0), 0);
}

function getMonthlyBudget(db, month, excludeAllocationId = "") {
  const projectedIncome = getIncomeProjection(db.salaries, month);
  const allocations = getMonthlyAllocations(db.allocations, month)
    .filter(allocation => allocation.ID !== excludeAllocationId);
  const allocated = allocations.reduce((sum, allocation) => sum + Math.max(
    Number(allocation.Allocated_Amount || 0),
    Number(allocation.Actual_Used || 0)
  ), 0);

  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const loanCommitments = db.loans.reduce((sum, loan) => {
    const scheduled = getLoanScheduledAmount(loan, month, month === currentMonth);
    const paid = sumMonthLoanPayments(db.loanPayments, loan.Loan_ID, month);
    return sum + scheduled + paid;
  }, 0);

  const occasionCommitments = db.occasions.reduce((sum, occasion) => {
    if (!occasion.Event_Date) return sum;
    return sum + getOccasionMonthlyCommitment(db, occasion, month);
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
    available: Math.round((projectedIncome.projected - commitments) * 100) / 100
  };
}

function getOccasionMonthlySummary(db, month) {
  const occasions = db.occasions.filter(occasion => String(occasion.Event_Date || "").slice(0, 7) === month);
  const ids = new Set(occasions.map(occasion => occasion.Occasion_ID));
  const totalBudget = occasions.reduce((sum, occasion) => sum + Number(occasion.Total_Budget || 0), 0);
  const totalPaid = db.occasionExpenses.filter(expense => ids.has(expense.Occasion_ID))
    .reduce((sum, expense) => sum + Number(expense.Paid_Amount || 0), 0);
  return { occasions, totalBudget, totalPaid, remaining: totalBudget - totalPaid };
}

function getOccasionMonthlyCommitment(db, occasion, month) {
  const items = db.occasionExpenses.filter(expense => expense.Occasion_ID === occasion.Occasion_ID);
  const planned = items.reduce((sum, expense) => sum + Math.max(Number(expense.Planned_Amount || 0), Number(expense.Paid_Amount || 0)), 0);
  const reservesInMonth = date => String(date || occasion.Event_Date).slice(0, 7) === month;
  const active = occasion.Status !== "Completed" && occasion.Status !== "On Hold";
  const unassigned = active && reservesInMonth(occasion.Event_Date)
    ? Math.max(0, Number(occasion.Total_Budget || 0) - planned) : 0;
  const unpaid = active ? items.filter(expense => reservesInMonth(expense.Due_Date))
    .reduce((sum, expense) => sum + Math.max(0, Number(expense.Planned_Amount || 0) - Number(expense.Paid_Amount || 0)), 0) : 0;
  const paidThisMonth = (db.occasionPayments || [])
    .filter(payment => payment.Occasion_ID === occasion.Occasion_ID && payment.Month === month)
    .reduce((sum, payment) => sum + Number(payment.Amount_Paid || 0), 0);
  return Math.round((unassigned + unpaid + paidThisMonth) * 100) / 100;
}

export { getMonthlyBudget, getOccasionMonthlyCommitment, getOccasionMonthlySummary };
