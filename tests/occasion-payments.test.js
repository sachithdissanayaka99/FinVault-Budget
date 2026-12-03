import assert from "node:assert/strict";
import test from "node:test";
import { updateOccasionPayments } from "../js/core/occasion-payments.js";
import { getMonthlyBudget } from "../js/core/monthly-budget.js";

test("occasion paid-amount edits preview their ledger changes without changing the saved budget", () => {
  const expense = { Expense_ID: "item", Occasion_ID: "trip", Planned_Amount: 40, Paid_Amount: 40, Due_Date: "2026-01-03" };
  const db = {
    salaries: [], allocations: [], loans: [], loanPayments: [],
    occasions: [{ Occasion_ID: "trip", Event_Date: "2026-02-10", Total_Budget: 100, Status: "Active" }],
    occasionExpenses: [expense],
    occasionPayments: [{ Payment_ID: "paid", Expense_ID: "item", Occasion_ID: "trip", Month: "2026-01", Amount_Paid: 40, Payment_Date: "2026-01-03T10:00" }]
  };
  const editedExpense = { ...expense, Paid_Amount: 20 };
  const payments = updateOccasionPayments(db.occasionPayments, editedExpense, -20, "2026-01-03T10:00");
  const candidate = { ...db, occasionExpenses: [editedExpense], occasionPayments: payments };
  assert.equal(getMonthlyBudget(candidate, "2026-01").occasionCommitments, 40);
  assert.equal(getMonthlyBudget(candidate, "2026-02").occasionCommitments, 60);
  assert.equal(db.occasionPayments[0].Amount_Paid, 40, "preview must not mutate persisted payments");
  assert.equal(payments[0].Amount_Paid, 20);
});

test("occasion payment reductions use exact cents and preserve other items and payment months", () => {
  const expense = { Expense_ID: "item", Occasion_ID: "trip" };
  const payments = [
    { Payment_ID: "first", Expense_ID: "item", Amount_Paid: 0.1, Payment_Date: "2026-01-01", Month: "2026-01" },
    { Payment_ID: "last", Expense_ID: "item", Amount_Paid: 0.2, Payment_Date: "2026-02-01", Month: "2026-02" },
    { Payment_ID: "other", Expense_ID: "other", Amount_Paid: 10 }
  ];
  const adjusted = updateOccasionPayments(payments, expense, -0.25, "");
  assert.deepEqual(adjusted, [
    { ...payments[0], Amount_Paid: 0.05 },
    payments[2]
  ]);
  const paid = updateOccasionPayments(adjusted, expense, 5, "2026-03-01T10:00");
  assert.equal(paid.at(-1).Amount_Paid, 5);
  assert.equal(paid.at(-1).Month, "2026-03");
  assert.throws(() => updateOccasionPayments(payments, expense, 1, ""), /valid payment date/);
});
