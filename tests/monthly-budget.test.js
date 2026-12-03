import assert from "node:assert/strict";
import test from "node:test";
import { getMonthlyBudget } from "../js/core/monthly-budget.js";

function emptyDb() {
  return {
    salaries: [{ ID: "salary-1", Amount: 1000, Date: "2026-01-01", Frequency: "monthly" }],
    allocations: [],
    loans: [],
    loanPayments: [],
    occasions: [],
    occasionExpenses: [],
    occasionPayments: []
  };
}

test("monthly availability includes actual allocations, due loans, and occasion budgets", () => {
  const db = emptyDb();
  db.allocations.push({
    ID: "allocation-1",
    Month: "2026-01",
    Allocated_Amount: 300,
    Actual_Used: 350
  });
  db.loans.push({
    Loan_ID: "loan-1",
    Total_Amount: 5000,
    Installment_Amount: 200,
    Amount_Paid: 0,
    Next_Due_Date: "2026-01-10",
    Next_Due_Time: "09:00",
    Payment_Frequency: "monthly",
    Payment_Interval: 1,
    Payment_Anchor_Day: 10,
    Status: "Active"
  });
  db.loanPayments.push({ Loan_ID: "loan-1", Month: "2026-01", Amount_Paid: 100 });
  db.occasions.push({
    Occasion_ID: "occasion-1",
    Event_Date: "2026-01-20",
    Total_Budget: 500,
    Status: "Active"
  });
  db.occasionExpenses.push({ Occasion_ID: "occasion-1", Paid_Amount: 125 });

  const budget = getMonthlyBudget(db, "2026-01");
  assert.equal(budget.projectedIncome, 1000);
  assert.equal(budget.allocated, 350);
  assert.equal(budget.loanCommitments, 200);
  assert.equal(budget.occasionCommitments, 375);
  assert.equal(budget.available, 75);
  assert.equal(getMonthlyBudget(db, "2026-01", "allocation-1").available, 425);
});

test("future occasions do not reduce this month's allocation capacity", () => {
  const db = emptyDb();
  db.occasions.push({
    Occasion_ID: "future-occasion",
    Event_Date: "2026-02-01",
    Total_Budget: 750,
    Status: "Active"
  });

  assert.equal(getMonthlyBudget(db, "2026-01").available, 1000);
});

test("payments for a future occasion are deducted in the month they are paid", () => {
  const db = emptyDb();
  db.occasions.push({
    Occasion_ID: "future-occasion",
    Event_Date: "2026-02-01",
    Total_Budget: 750,
    Status: "Active"
  });
  db.occasionExpenses.push({ Occasion_ID: "future-occasion", Paid_Amount: 100 });
  db.occasionPayments.push({
    Payment_ID: "payment-1",
    Occasion_ID: "future-occasion",
    Month: "2026-01",
    Amount_Paid: 100,
    Payment_Date: "2026-01-20T09:00"
  });

  assert.equal(getMonthlyBudget(db, "2026-01").occasionCommitments, 100);
  assert.equal(getMonthlyBudget(db, "2026-02").occasionCommitments, 650);
});
