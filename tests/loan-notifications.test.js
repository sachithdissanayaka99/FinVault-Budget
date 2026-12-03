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
