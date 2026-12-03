import {
  clearAllLoanNotifications as clearAll,
  clearLoanNotification as clearOne,
  countUnreadLoanNotifications,
  markLoanNotificationsRead
} from "../core/loan-notifications.js";
import { esc, fmt } from "../core/utils.js";
import { getMonthlyAllocation } from "../core/monthly-plans.js";
import { commitDatabase } from "../db/github-client.js";
import { state } from "../state.js";
import { closeModal, openModal } from "../ui/modal.js";
import { showToast } from "../ui/toast.js";

function renderNotificationBadge() {
  const badge = document.getElementById("notificationCount");
  const button = document.getElementById("notificationButton");
  if (!badge || !button) return;
  const count = countUnreadLoanNotifications(state.db.loanNotifications);
  badge.textContent = count > 99 ? "99+" : String(count);
  badge.classList.toggle("hidden", count === 0);
  button.setAttribute("aria-label", count ? `Notifications, ${count} unread` : "Notifications");
}

function renderNotificationList() {
  const active = state.db.loanNotifications
    .filter(notification => !notification.Cleared_At)
    .sort((a, b) => String(b.Created_At).localeCompare(String(a.Created_At)));

  if (!active.length) return `<div class="empty-state">You're all caught up. Due loan, expense, and occasion payments will appear here.</div>`;

  return active.map(notification => {
    const type = notification.Task_Type || "loan";
    const id = notification.Task_ID || notification.Loan_ID;
    const loan = type === "loan" ? state.db.loans.find(item => item.Loan_ID === id) : null;
    const allocationRecord = type === "allocation" ? state.db.allocations.find(item => item.ID === id) : null;
    const allocation = allocationRecord ? getMonthlyAllocation(allocationRecord,
      notification.Task_Month || allocationRecord.Month || notification.Due_Date.slice(0, 7)) : null;
    const expense = type === "occasionExpense" ? state.db.occasionExpenses.find(item => item.Expense_ID === id) : null;
    const occasion = type === "occasion" ? state.db.occasions.find(item => item.Occasion_ID === id) : null;
    const name = loan?.Loan_Name || allocation?.Category_Name || expense?.Item_Name || occasion?.Occasion_Name || "Payment";
    const amount = loan ? Math.min(Number(loan.Total_Amount) - Number(loan.Amount_Paid || 0), Number(loan.Installment_Amount) - Number(loan.Current_Installment_Paid || 0))
      : allocation ? Number(allocation.Allocated_Amount) - Number(allocation.Actual_Used || 0)
        : expense ? Number(expense.Planned_Amount) - Number(expense.Paid_Amount || 0)
          : Number(occasion?.Total_Budget || 0) - state.db.occasionExpenses.filter(item => item.Occasion_ID === id)
            .reduce((sum, item) => sum + Math.max(Number(item.Planned_Amount || 0), Number(item.Paid_Amount || 0)), 0);
    const title = `${type === "loan" ? "Loan payment" : type === "allocation" ? "Expense payment" : type === "occasion" ? "Occasion planning" : "Occasion payment"} overdue`;
    const detail = `${name} - ${fmt(Math.max(0, amount))} remaining, due ${notification.Due_Date.replace("T", " ")}.`;
    return `
      <article class="notification-item ${notification.Read_At ? "" : "unread"}">
        <div class="notification-copy">
          <strong>${esc(title)}</strong>
          <p>${esc(detail)}</p>
        </div>
        <div class="actions-cell"><button class="btn btn-xs btn-success" onclick="openNotificationPayment('${esc(notification.Notification_ID)}')">${occasion ? "Plan expenses" : "Pay / Partial"}</button>
        <button class="btn btn-xs btn-outline" onclick="clearLoanNotification('${esc(notification.Notification_ID)}')">Clear</button></div>
      </article>
    `;
  }).join("");
}

function openNotificationPayment(id) {
  const notification = state.db.loanNotifications.find(item => item.Notification_ID === id);
  if (!notification) return;
  const taskId = notification.Task_ID || notification.Loan_ID;
  const type = notification.Task_Type || "loan";
  if (type === "allocation") {
    const allocation = state.db.allocations.find(item => item.ID === taskId);
    window.openAllocationPayment(taskId, notification.Task_Month || allocation?.Month || notification.Due_Date.slice(0, 7));
  }
  else if (type === "occasionExpense") window.openExecuteExpenseModal(taskId, "partial");
  else if (type === "occasion") window.openOccExpenseModal(taskId);
  else window.openPayInstallmentModal(taskId);
}

async function saveNotificationChanges() {
  try {
    await commitDatabase("loans");
  } catch (error) {
    showToast(`Notification update could not be saved: ${error.message}`);
  }
}

async function openNotifications() {
  const { refreshLoanNotifications } = await import("../main.js");
  try {
    await refreshLoanNotifications();
  } catch (error) {
    showToast(`Payment reminders could not be saved: ${error.message}`);
  }
  const result = markLoanNotificationsRead(state.db.loanNotifications);
  state.db.loanNotifications = result.notifications;
  renderNotificationBadge();
  openModal("Notifications", `
    <div class="notification-list">${renderNotificationList()}</div>
    ${state.db.loanNotifications.some(notification => !notification.Cleared_At)
      ? `<button class="btn btn-outline" style="width:100%; margin-top:0.75rem;" onclick="clearAllLoanNotifications()">Clear all</button>`
      : ""}
  `);
  if (result.changed) void saveNotificationChanges();
}

function clearLoanNotification(notificationId) {
  const result = clearOne(state.db.loanNotifications, notificationId);
  state.db.loanNotifications = result.notifications;
  renderNotificationBadge();
  openNotifications();
  if (result.changed) void saveNotificationChanges();
}

function clearAllLoanNotifications() {
  const result = clearAll(state.db.loanNotifications);
  state.db.loanNotifications = result.notifications;
  renderNotificationBadge();
  closeModal();
  openNotifications();
  if (result.changed) void saveNotificationChanges();
}

export {
  openNotifications,
  clearLoanNotification,
  clearAllLoanNotifications,
  renderNotificationBadge,
  openNotificationPayment
};
