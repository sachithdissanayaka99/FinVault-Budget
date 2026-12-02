import { state } from '../state.js';
import { saveIncomeAllocations } from '../db/excel-store.js';
import { currentMonthKey, currentDayKey, generateId, nowISO } from './utils.js';

export async function runCycleRollover(force = false) {
  const allocations = state.domain.allocations || [];
  if (allocations.length === 0) return { rolledCount: 0, totalSwept: 0 };

  const monthKey = currentMonthKey();
  const dayKey = currentDayKey();
  let rolledCount = 0;
  let totalSwept = 0;

  for (const alloc of allocations) {
    const expectedKey = alloc.frequency === 'daily' ? dayKey : monthKey;
    if (!alloc.cycleKey) {
      alloc.cycleKey = expectedKey;
      continue;
    }

    if (alloc.cycleKey !== expectedKey || force) {
      const budgeted = Number(alloc.budgetedAmount) || 0;
      const spent = Number(alloc.spentAmount) || 0;
      const unspent = Math.max(0, budgeted - spent);
      const swept = alloc.autoSweepToSavings && alloc.status !== 'paused' ? unspent : 0;

      state.domain.allocationHistory.unshift({
        id: generateId('hist'),
        cycleKey: alloc.cycleKey,
        allocationId: alloc.id,
        title: alloc.title,
        category: alloc.category || 'General',
        budgetedAmount: budgeted,
        spentAmount: spent,
        unspentSwept: swept,
        status:
          alloc.status === 'paused'
            ? 'Paused'
            : spent >= budgeted
            ? 'Settled'
            : spent > 0
            ? 'Partial'
            : 'Unspent',
        closedAt: nowISO()
      });

      totalSwept += swept;
      rolledCount += 1;

      if (alloc.status !== 'paused') {
        alloc.spentAmount = 0;
      }
      alloc.cycleKey = expectedKey;
      alloc.updatedAt = nowISO();
    }
  }

  // If surplus was swept, credit a designated Savings Vault allocation if present
  if (totalSwept > 0) {
    const savingsTarget = allocations.find(
      (a) =>
        a.status === 'active' &&
        /saving|vault|reserve/i.test(`${a.title} ${a.category}`)
    );
    if (savingsTarget) {
      savingsTarget.budgetedAmount = (Number(savingsTarget.budgetedAmount) || 0) + totalSwept;
      savingsTarget.notes = `${savingsTarget.notes || ''} [Auto-swept +${totalSwept.toFixed(2)} on ${dayKey}]`.trim();
    }
  }

  if (rolledCount > 0) {
    await saveIncomeAllocations(`chore(cycle): rollover ${rolledCount} allocation(s) to ${monthKey}`);
  }

  return { rolledCount, totalSwept };
}
