import assert from "node:assert/strict";
import test from "node:test";
import {
  clearAllLoanNotifications,
  clearLoanNotification,
  countUnreadLoanNotifications,
  markLoanNotificationsRead,
  reconcileLoanNotifications,
  reconcileWorkspaceNotifications
} from "../js/core/loan-notifications.js";
import { setAllocationActual } from "../js/core/monthly-plans.js";

const now = new Date(2026, 0, 10, 12, 0);

function loan(overrides = {}) {
  return {
    Loan_ID: "loan-1",
    Loan_Name: "Car loan",
    Total_Amount: 1000,
    Amount_Paid: 0,
    Installment_Amount: 100,
    Next_Due_Date: "2026-01-10",
    Next_Due_Time: "09:00",
    Status: "Active",
    ...overrides
  };
}

test("overdue schedules create one notification and repeated checks do not duplicate it", () => {
  const first = reconcileLoanNotifications([loan()], [], now);
  assert.equal(first.changed, true);
  assert.equal(first.notifications.length, 1);
  assert.equal(first.notifications[0].Due_Date, "2026-01-10T09:00");

  const second = reconcileLoanNotifications([loan()], first.notifications, now);
  assert.equal(second.changed, false);
  assert.equal(second.notifications.length, 1);
});

test("future or settled loan schedules do not create reminders", () => {
  const future = reconcileLoanNotifications([
    loan({ Next_Due_Date: "2026-01-11", Next_Due_Time: "09:00" }),
    loan({ Loan_ID: "settled", Status: "Settled" })
  ], [], now);

  assert.equal(future.changed, false);
  assert.deepEqual(future.notifications, []);
});

test("paying or changing the due schedule clears its active reminder", () => {
  const created = reconcileLoanNotifications([loan()], [], now).notifications;
  const updated = reconcileLoanNotifications([
    loan({ Next_Due_Date: "2026-01-11", Next_Due_Time: "09:00" })
  ], created, now);

  assert.equal(updated.changed, true);
  assert.ok(updated.notifications[0].Cleared_At);
  assert.equal(countUnreadLoanNotifications(updated.notifications), 0);
});

test("reverting a payment reopens its completed overdue reminder", () => {
  const created = reconcileLoanNotifications([loan()], [], now).notifications;
  const paid = reconcileLoanNotifications([
    loan({ Next_Due_Date: "2026-01-11", Next_Due_Time: "09:00" })
  ], created, now).notifications;
  const reverted = reconcileLoanNotifications([loan()], paid, now);

  assert.equal(reverted.changed, true);
  assert.equal(reverted.notifications[0].Cleared_At, "");
  assert.equal(countUnreadLoanNotifications(reverted.notifications), 1);
});

test("opening and clearing notifications updates unread and active state", () => {
  const created = reconcileLoanNotifications([loan()], [], now).notifications;
  const read = markLoanNotificationsRead(created, now);
  assert.equal(read.changed, true);
  assert.ok(read.notifications[0].Read_At);
  assert.equal(countUnreadLoanNotifications(read.notifications), 0);

  const cleared = clearLoanNotification(read.notifications, read.notifications[0].Notification_ID, now);
  assert.ok(cleared.notifications[0].Cleared_At);
  assert.equal(cleared.notifications[0].Clear_Reason, "dismissed");
  assert.ok(clearAllLoanNotifications(created, now).notifications[0].Cleared_At);
});

test("expense and occasion deadlines create reminders that remain active after partial payment", () => {
  const db = {
    loans: [], loanNotifications: [],
    allocations: [{ ID: "allocation", Due_Date: "2026-01-10T09:00", Allocated_Amount: 100, Actual_Used: 0 }],
    occasions: [{ Occasion_ID: "trip", Status: "Active", Event_Date: "2026-01-10" }],
    occasionExpenses: [{ Expense_ID: "hotel", Occasion_ID: "trip", Due_Date: "2026-01-10T09:00", Planned_Amount: 200, Paid_Amount: 0 }]
  };
  const created = reconcileWorkspaceNotifications(db, now);
  assert.deepEqual(created.notifications.map(item => item.Task_Type), ["allocation", "occasionExpense"]);
  db.loanNotifications = created.notifications;
  db.allocations[0].Actual_Used = 50;
  db.occasionExpenses[0].Paid_Amount = 100;
  assert.equal(reconcileWorkspaceNotifications(db, now).changed, false);
  db.allocations[0].Actual_Used = 100;
  db.occasionExpenses[0].Paid_Amount = 200;
  const completed = reconcileWorkspaceNotifications(db, now);
  assert.equal(completed.notifications.filter(item => !item.Cleared_At).length, 0);
  db.loanNotifications = completed.notifications;
  db.allocations[0].Actual_Used = 0;
  const reopened = reconcileWorkspaceNotifications(db, now);
  assert.equal(reopened.notifications.filter(item => !item.Cleared_At).length, 1);
});

test("recurring expense reminders retain each overdue month and paying one month does not clear another", () => {
  const db = {
    loans: [], occasions: [], occasionExpenses: [], loanNotifications: [],
    allocations: [{
      ID: "rent", Month: "2026-01", Start_Month: "2026-01", End_Month: "",
      Due_Date: "2026-01-05T09:00", Allocated_Amount: 100, Actual_Used: 0
    }]
  };
  const asOf = new Date(2026, 1, 6, 12);
  const created = reconcileWorkspaceNotifications(db, asOf);
  assert.deepEqual(created.notifications.map(item => item.Task_Month), ["2026-01", "2026-02"]);
  db.loanNotifications = created.notifications;
  assert.equal(reconcileWorkspaceNotifications(db, asOf).changed, false);
  db.allocations[0] = setAllocationActual(db.allocations[0], "2026-01", 100);
  const paidJanuary = reconcileWorkspaceNotifications(db, asOf);
  assert.deepEqual(paidJanuary.notifications.filter(item => !item.Cleared_At).map(item => item.Task_Month), ["2026-02"]);
  db.loanNotifications = paidJanuary.notifications;
  db.allocations[0] = setAllocationActual(db.allocations[0], "2026-02", 50);
  assert.equal(reconcileWorkspaceNotifications(db, asOf).changed, false);
});

test("deadlines trigger at the configured time for loans, expenses and occasions, but not early", () => {
  const db = {
    loans: [loan()], loanNotifications: [],
    allocations: [{ ID: "expense", Month: "2026-01", Due_Date: "2026-01-10T09:00", Allocated_Amount: 100 }],
    occasions: [{ Occasion_ID: "trip", Event_Date: "2026-01-10", Status: "Active", Total_Budget: 500 }],
    occasionExpenses: [{ Expense_ID: "hotel", Occasion_ID: "trip", Due_Date: "2026-01-10T09:00", Planned_Amount: 200, Paid_Amount: 100 }]
  };
  assert.equal(reconcileWorkspaceNotifications(db, new Date(2026, 0, 10, 8, 59)).notifications.length, 0);
  const due = reconcileWorkspaceNotifications(db, new Date(2026, 0, 10, 9));
  assert.deepEqual(due.notifications.map(item => item.Task_Type), ["loan", "allocation", "occasionExpense"]);
  const eventDue = reconcileWorkspaceNotifications(db, new Date(2026, 0, 10, 23, 59));
  assert.equal(eventDue.notifications.filter(item => item.Task_Type === "occasion").length, 1);
});

test("old single-month expense reminders are upgraded without duplicates", () => {
  const db = {
    loans: [], occasions: [], occasionExpenses: [],
    allocations: [{ ID: "old", Month: "2026-01", Due_Date: "2026-02-01T09:00", Allocated_Amount: 100, Actual_Used: 10 }],
    loanNotifications: [{
      Notification_ID: "existing", Task_Type: "allocation", Task_ID: "old",
      Due_Date: "2026-02-01T09:00", Cleared_At: "", Read_At: ""
    }]
  };
  const result = reconcileWorkspaceNotifications(db, new Date(2026, 1, 2));
  assert.equal(result.notifications.length, 1);
  assert.equal(result.notifications[0].Task_Month, "2026-01");
  assert.equal(result.notifications[0].Cleared_At, "");
});
