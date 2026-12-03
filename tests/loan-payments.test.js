import assert from "node:assert/strict";
import test from "node:test";
import { applyLoanPayment, revertLoanPayment } from "../js/core/loan-payments.js";
import { getLoanDueStatus, getLoanScheduledAmount } from "../js/core/payment-schedule.js";

function loan(overrides = {}) {
  return {
    Loan_ID: "loan", Total_Amount: 250, Installment_Amount: 100, Amount_Paid: 0,
    Paid_Installments: 0, Current_Installment_Paid: 0,
    Next_Due_Date: "2026-01-31", Next_Due_Time: "09:00",
    Payment_Frequency: "monthly", Payment_Interval: 1, Payment_Anchor_Day: 31,
    Status: "Active", ...overrides
  };
}

test("two partial payments complete one installment and preserve the original due anchor", () => {
  const partial = applyLoanPayment(loan(), 40, "2026-02-05T12:00");
  assert.equal(partial.loan.Next_Due_Date, "2026-01-31");
  assert.equal(partial.loan.Current_Installment_Paid, 40);
  assert.equal(partial.loan.Paid_Installments, 0);
  assert.equal(getLoanDueStatus(partial.loan, new Date("2026-02-05T12:00")).status, "Overdue");
  const completed = applyLoanPayment(partial.loan, 60, "2026-02-05T12:10");
  assert.equal(completed.loan.Next_Due_Date, "2026-02-28");
  assert.equal(completed.loan.Current_Installment_Paid, 0);
  assert.equal(completed.loan.Paid_Installments, 1);
  assert.deepEqual(revertLoanPayment(completed.loan, completed.payment), partial.loan);
});

test("late payments do not skip unpaid schedules and bulk payments advance by the paid count", () => {
  const first = applyLoanPayment(loan(), 100, "2026-04-15T12:00");
  assert.equal(first.loan.Next_Due_Date, "2026-02-28");
  const bulk = applyLoanPayment(loan(), 225, "2026-04-15T12:00");
  assert.equal(bulk.loan.Next_Due_Date, "2026-03-31");
  assert.equal(bulk.loan.Current_Installment_Paid, 25);
  assert.equal(bulk.loan.Paid_Installments, 2);
});

test("forecasts stop at the payoff month and cap the final installment to the remaining balance", () => {
  assert.equal(getLoanScheduledAmount(loan(), "2026-01"), 100);
  assert.equal(getLoanScheduledAmount(loan(), "2026-02"), 100);
  assert.equal(getLoanScheduledAmount(loan(), "2026-03"), 50);
  assert.equal(getLoanScheduledAmount(loan(), "2026-04"), 0);
  const settled = applyLoanPayment(loan(), 250, "2026-01-31T09:00");
  assert.equal(settled.loan.Status, "Settled");
  assert.equal(settled.loan.Paid_Installments, 3);
  assert.equal(getLoanScheduledAmount(settled.loan, "2026-02"), 0);
});

test("fractional installments retain cent precision and reject invalid or excessive payments", () => {
  const first = applyLoanPayment(loan({ Total_Amount: 0.3, Installment_Amount: 0.1 }), 0.1, "2026-01-31T09:00");
  const second = applyLoanPayment(first.loan, 0.2, "2026-01-31T09:01");
  assert.equal(second.loan.Amount_Paid, 0.3);
  assert.equal(second.loan.Paid_Installments, 3);
  for (const amount of [NaN, Infinity, -1, 0, 251]) {
    assert.throws(() => applyLoanPayment(loan(), amount, "2026-01-31T09:00"), /valid payment/);
  }
});
