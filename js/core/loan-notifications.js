import { getLoanDueStatus, getLoanDueDate, toLocalDateTimeValue } from "./payment-schedule.js";
import { uid } from "./utils.js";
import { getAllocationDueOccurrences, getDeadlineDate } from "./monthly-plans.js";

function reconcileLoanNotifications(loans, notifications, now = new Date()) {
  return reconcileDueTasks(loanTasks(loans), notifications, now);
}

function loanTasks(loans) {
  return loans.filter(loan => getLoanDueStatus(loan).status !== "Settled").map(loan => ({
    type: "loan", id: loan.Loan_ID, due: getLoanDueDate(loan)
  }));
}

function reconcileWorkspaceNotifications(db, now = new Date()) {
  const activeOccasions = new Set(db.occasions.filter(occasion =>
    occasion.Status !== "Completed" && occasion.Status !== "On Hold"
  ).map(occasion => occasion.Occasion_ID));
  const tasks = [
    ...loanTasks(db.loans),
    ...getAllocationDueOccurrences(db.allocations, toLocalDateTimeValue(now).slice(0, 7))
      .map(item => ({ type: "allocation", id: item.ID, month: item.Month, due: getDeadlineDate(item.Due_Date) })),
    ...db.occasionExpenses.filter(item => activeOccasions.has(item.Occasion_ID) &&
      Number(item.Paid_Amount || 0) < Number(item.Planned_Amount))
      .map(item => ({
        type: "occasionExpense", id: item.Expense_ID,
        due: getDeadlineDate(item.Due_Date || db.occasions.find(occasion => occasion.Occasion_ID === item.Occasion_ID)?.Event_Date)
      })),
    ...db.occasions.filter(item => activeOccasions.has(item.Occasion_ID) &&
      Number(item.Total_Budget || 0) > db.occasionExpenses.filter(expense => expense.Occasion_ID === item.Occasion_ID)
        .reduce((sum, expense) => sum + Math.max(Number(expense.Planned_Amount || 0), Number(expense.Paid_Amount || 0)), 0))
      .map(item => ({ type: "occasion", id: item.Occasion_ID, due: getDeadlineDate(item.Event_Date) }))
  ];
  return reconcileDueTasks(tasks, db.loanNotifications, now);
}

function reconcileDueTasks(tasks, notifications, now) {
  const updated = notifications.map(notification => ({ ...notification }));
  const key = item => `${item.Task_Type || "loan"}:${item.Task_ID || item.Loan_ID}:${item.Task_Month || ""}`;
  const dueByTask = new Map(tasks.map(task => [
    `${task.type}:${task.id}:${task.month || ""}`, task.due ? toLocalDateTimeValue(task.due) : ""
  ]));
  let changed = false;

  updated.forEach(notification => {
    if (notification.Task_Type === "allocation" && !notification.Task_Month) {
      const task = tasks.find(item => item.type === "allocation" && item.id === notification.Task_ID &&
        item.due && toLocalDateTimeValue(item.due) === notification.Due_Date);
      if (task) {
        notification.Task_Month = task.month;
        changed = true;
      }
    }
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
      key(notification) === `${task.type}:${task.id}:${task.month || ""}` && notification.Due_Date === dueDate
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
      Task_Month: task.month || "",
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
