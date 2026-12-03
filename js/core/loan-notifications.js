import { getLoanDueStatus, getLoanDueDate, toLocalDateTimeValue } from "./payment-schedule.js";
import { uid } from "./utils.js";

function reconcileLoanNotifications(loans, notifications, now = new Date()) {
  return reconcileDueTasks(loanTasks(loans), notifications, now);
}

function loanTasks(loans) {
  return loans.filter(loan => getLoanDueStatus(loan).status !== "Settled").map(loan => ({
    type: "loan", id: loan.Loan_ID, due: getLoanDueDate(loan)
  }));
}

function reconcileWorkspaceNotifications(db, now = new Date()) {
  const date = value => {
    if (!value) return null;
    const raw = String(value);
    const parsed = new Date(raw.length === 10 ? `${raw}T23:59` : raw);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  };
  const activeOccasions = new Set(db.occasions.filter(occasion =>
    occasion.Status !== "Completed" && occasion.Status !== "On Hold"
  ).map(occasion => occasion.Occasion_ID));
  const tasks = [
    ...loanTasks(db.loans),
    ...db.allocations.filter(item => Number(item.Actual_Used || 0) < Number(item.Allocated_Amount))
      .map(item => ({ type: "allocation", id: item.ID, due: date(item.Due_Date) })),
    ...db.occasionExpenses.filter(item => activeOccasions.has(item.Occasion_ID) &&
      Number(item.Paid_Amount || 0) < Number(item.Planned_Amount))
      .map(item => ({
        type: "occasionExpense", id: item.Expense_ID,
        due: date(item.Due_Date || db.occasions.find(occasion => occasion.Occasion_ID === item.Occasion_ID)?.Event_Date)
      })),
    ...db.occasions.filter(item => activeOccasions.has(item.Occasion_ID) &&
      !db.occasionExpenses.some(expense => expense.Occasion_ID === item.Occasion_ID))
      .map(item => ({ type: "occasion", id: item.Occasion_ID, due: date(item.Event_Date) }))
  ];
  return reconcileDueTasks(tasks, db.loanNotifications, now);
}

function reconcileDueTasks(tasks, notifications, now) {
  const updated = notifications.map(notification => ({ ...notification }));
  const key = item => `${item.Task_Type || "loan"}:${item.Task_ID || item.Loan_ID}`;
  const dueByTask = new Map(tasks.map(task => [
    `${task.type}:${task.id}`, task.due ? toLocalDateTimeValue(task.due) : ""
  ]));
  let changed = false;

  updated.forEach(notification => {
    if (notification.Cleared_At) return;
    if (dueByTask.get(key(notification)) !== notification.Due_Date) {
      notification.Cleared_At = now.toISOString();
      notification.Clear_Reason = "completed";
      changed = true;
    }
  });

  tasks.forEach(task => {
    const due = task.due;
    if (!due || due > now) return;
    const dueDate = toLocalDateTimeValue(due);
    const existing = updated.find(notification =>
      key(notification) === `${task.type}:${task.id}` && notification.Due_Date === dueDate
    );
    if (existing) {
      if (existing.Cleared_At && existing.Clear_Reason === "completed") {
        existing.Read_At = "";
        existing.Cleared_At = "";
        existing.Clear_Reason = "";
        existing.Created_At = now.toISOString();
        changed = true;
      }
      return;
    }

    updated.push({
      Notification_ID: uid("NOT"),
      Loan_ID: task.type === "loan" ? task.id : "",
      Task_Type: task.type,
      Task_ID: task.id,
      Due_Date: dueDate,
      Created_At: now.toISOString(),
      Read_At: "",
      Cleared_At: "",
      Clear_Reason: ""
    });
    changed = true;
  });

  return { notifications: updated, changed };
}

function markLoanNotificationsRead(notifications, now = new Date()) {
  let changed = false;
  const updated = notifications.map(notification => {
    if (notification.Cleared_At || notification.Read_At) return notification;
    changed = true;
    return { ...notification, Read_At: now.toISOString() };
  });
  return { notifications: updated, changed };
}

function clearLoanNotification(notifications, notificationId, now = new Date()) {
  let changed = false;
  const updated = notifications.map(notification => {
    if (notification.Notification_ID !== notificationId || notification.Cleared_At) return notification;
    changed = true;
    const timestamp = now.toISOString();
    return {
      ...notification,
      Read_At: notification.Read_At || timestamp,
      Cleared_At: timestamp,
      Clear_Reason: "dismissed"
    };
  });
  return { notifications: updated, changed };
}

function clearAllLoanNotifications(notifications, now = new Date()) {
  let changed = false;
  const updated = notifications.map(notification => {
    if (notification.Cleared_At) return notification;
    changed = true;
    const timestamp = now.toISOString();
    return {
      ...notification,
      Read_At: notification.Read_At || timestamp,
      Cleared_At: timestamp,
      Clear_Reason: "dismissed"
    };
  });
  return { notifications: updated, changed };
}

function countUnreadLoanNotifications(notifications) {
  return notifications.filter(notification => !notification.Read_At && !notification.Cleared_At).length;
}

export {
  reconcileLoanNotifications,
  reconcileWorkspaceNotifications,
  markLoanNotificationsRead,
  clearLoanNotification,
  clearAllLoanNotifications,
  countUnreadLoanNotifications
};
