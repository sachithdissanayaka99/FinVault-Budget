import { getLoanDueStatus, getLoanDueDate, toLocalDateTimeValue } from "./payment-schedule.js";
import { uid } from "./utils.js";

function reconcileLoanNotifications(loans, notifications, now = new Date()) {
  const updated = notifications.map(notification => ({ ...notification }));
  const dueByLoan = new Map(loans.map(loan => {
    const due = getLoanDueDate(loan);
    const status = getLoanDueStatus(loan, now).status;
    return [loan.Loan_ID, status === "Settled" || !due ? "" : toLocalDateTimeValue(due)];
  }));
  let changed = false;

  updated.forEach(notification => {
    if (notification.Cleared_At) return;
    if (dueByLoan.get(notification.Loan_ID) !== notification.Due_Date) {
      notification.Cleared_At = now.toISOString();
      notification.Clear_Reason = "completed";
      changed = true;
    }
  });

  loans.forEach(loan => {
    const due = getLoanDueDate(loan);
    if (!due || getLoanDueStatus(loan, now).status !== "Overdue") return;
    const dueDate = toLocalDateTimeValue(due);
    const existing = updated.find(notification =>
      notification.Loan_ID === loan.Loan_ID && notification.Due_Date === dueDate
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
      Loan_ID: loan.Loan_ID,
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
  markLoanNotificationsRead,
  clearLoanNotification,
  clearAllLoanNotifications,
  countUnreadLoanNotifications
};
