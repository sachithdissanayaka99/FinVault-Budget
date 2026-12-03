import assert from "node:assert/strict";
import test from "node:test";
import {
  getLoanDueStatus,
  getLoanScheduleCount,
  getNextDueAfterPayment,
  toLocalDateTimeValue
} from "../js/core/payment-schedule.js";

function sampleLoan(overrides = {}) {
  return {
    Loan_ID: "loan-1",
    Loan_Name: "Personal loan",
    Total_Amount: 10_000,
    Installment_Amount: 100,
    Paid_Installments: 0,
    Amount_Paid: 0,
    Next_Due_Date: "2026-01-31",
    Next_Due_Time: "09:00",
    Payment_Frequency: "monthly",
    Payment_Interval: 1,
    Payment_Anchor_Day: 31,
    Status: "Active",
    ...overrides
  };
}

test("loan due status changes at the scheduled date and time", () => {
  const loan = sampleLoan();
  assert.equal(getLoanDueStatus(loan, new Date("2026-01-31T08:59")).status, "Upcoming");
  assert.equal(getLoanDueStatus(loan, new Date("2026-01-31T09:00")).status, "Overdue");
  assert.equal(getLoanDueStatus(sampleLoan({ Status: "Settled" }), new Date("2026-01-31T10:00")).status, "Settled");
});

test("payment schedules advance by the selected interval", () => {
  const fiveMinute = sampleLoan({
    Next_Due_Date: "2026-01-01",
    Next_Due_Time: "12:00",
    Payment_Frequency: "minute",
    Payment_Interval: 5
  });
  assert.equal(
    toLocalDateTimeValue(getNextDueAfterPayment(fiveMinute, new Date("2026-01-01T12:12"))),
    "2026-01-01T12:15"
  );

  const monthly = sampleLoan();
  assert.equal(
    toLocalDateTimeValue(getNextDueAfterPayment(monthly, new Date("2026-03-01T10:00"))),
    "2026-03-31T09:00"
  );
});

test("month-end schedule counts preserve end-of-month dates and cap at remaining balance", () => {
  const monthly = sampleLoan({
    Next_Due_Date: "2026-02-28",
    Payment_Anchor_Day: 31
  });
  assert.equal(getLoanScheduleCount(monthly, "2026-03"), 1);
  assert.equal(getLoanScheduleCount(monthly, "2026-04"), 1);

  const fiveMinute = sampleLoan({
    Next_Due_Date: "2026-01-01",
    Next_Due_Time: "00:00",
    Payment_Frequency: "minute",
    Payment_Interval: 5,
    Total_Amount: 500,
    Installment_Amount: 100
  });
  assert.equal(getLoanScheduleCount(fiveMinute, "2026-01"), 5);
});
