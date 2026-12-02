import { formatCurrency } from './utils.js';

export function normalizeMonthlyIncome(income) {
  if (!income || income.active === false) return 0;
  const amt = Number(income.amount) || 0;
  switch (income.frequency) {
    case 'weekly':
      return amt * 4.33;
    case 'biweekly':
      return amt * 2.17;
    case 'one-time':
      return amt;
    case 'monthly':
    default:
      return amt;
  }
}

export function calculateMonthlyIncomeTotal(incomes = []) {
  return incomes.reduce((sum, inc) => sum + normalizeMonthlyIncome(inc), 0);
}

export function normalizeMonthlyAllocation(alloc) {
  if (!alloc) return 0;
  const amt = Number(alloc.budgetedAmount) || 0;
  return alloc.frequency === 'daily' ? amt * 30 : amt;
}

export function calculateAllocatedTotal(allocations = [], excludeId = null) {
  return allocations
    .filter((a) => a.id !== excludeId)
    .reduce((sum, a) => sum + normalizeMonthlyAllocation(a), 0);
}

export function getRemainingCapacity(incomes = [], allocations = [], excludeId = null) {
  const totalIncome = calculateMonthlyIncomeTotal(incomes);
  const totalAllocated = calculateAllocatedTotal(allocations, excludeId);
  const remainingCapacity = totalIncome - totalAllocated;
  const utilizationPercent =
    totalIncome > 0 ? Math.round((totalAllocated / totalIncome) * 1000) / 10 : 0;

  return {
    totalIncome,
    totalAllocated,
    remainingCapacity,
    utilizationPercent
  };
}

export function validateAllocationCap({
  incomes,
  allocations,
  candidateAmount,
  frequency = 'monthly',
  excludeId = null,
  currency = 'LKR'
}) {
  const num = Number(candidateAmount);
  if (Number.isNaN(num) || num <= 0) {
    return { valid: false, message: 'Allocation amount must be greater than zero.' };
  }

  const normalizedCandidate = frequency === 'daily' ? num * 30 : num;
  const { totalIncome, remainingCapacity } = getRemainingCapacity(
    incomes,
    allocations,
    excludeId
  );

  if (totalIncome <= 0) {
    return {
      valid: false,
      message: 'Add at least one active income stream before creating allocations.'
    };
  }

  if (normalizedCandidate > remainingCapacity + 0.005) {
    const shortfall = normalizedCandidate - Math.max(0, remainingCapacity);
    return {
      valid: false,
      message: `Allocation exceeds available income capacity by ${formatCurrency(shortfall, currency)}. Remaining capacity: ${formatCurrency(Math.max(0, remainingCapacity), currency)}.`
    };
  }

  return { valid: true, message: 'Within budget capacity.' };
}

export function validateSettlementAmount({ remainingDue, payAmount, currency = 'LKR' }) {
  const pay = Number(payAmount);
  const rem = Number(remainingDue) || 0;
  if (Number.isNaN(pay) || pay <= 0) {
    return { valid: false, message: 'Payment amount must be greater than zero.' };
  }
  if (pay > rem + 0.005) {
    return {
      valid: false,
      message: `Amount exceeds remaining balance of ${formatCurrency(rem, currency)}.`
    };
  }
  return { valid: true, message: 'Valid settlement.' };
}
