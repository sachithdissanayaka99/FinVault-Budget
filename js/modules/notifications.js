import { getLoanDueStatus } from "../core/payment-schedule.js";
import {
  clearAllLoanNotifications as clearAll,
  clearLoanNotification as clearOne,
  countUnreadLoanNotifications,
  markLoanNotificationsRead
} from "../core/loan-notifications.js";
import { esc, fmt } from "../core/utils.js";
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

  if (!active.length) return `<div class="empty-state">You're all caught up. New due loan payments will appear here.</div>`;

  return active.map(notification => {
    const loan = state.db.loans.find(item => item.Loan_ID === notification.Loan_ID);
    const status = loan ? getLoanDueStatus(loan).status : "Resolved";
    const title = status === "Overdue" ? "Loan payment overdue" : "Loan payment reminder";
    const detail = loan
      ? `${loan.Loan_Name} - ${fmt(loan.Installment_Amount)} was due ${notification.Due_Date.replace("T", " ")}.`
      : `The scheduled loan payment due ${notification.Due_Date.replace("T", " ")} is no longer active.`;
    return `
      <article class="notification-item ${notification.Read_At ? "" : "unread"}">
        <div class="notification-copy">
          <strong>${esc(title)}</strong>
          <p>${esc(detail)}</p>
        </div>
        <button class="btn btn-xs btn-outline" onclick="clearLoanNotification('${esc(notification.Notification_ID)}')">Clear</button>
      </article>
    `;
  }).join("");
}

async function saveNotificationChanges() {
  try {
    await commitDatabase("loans");
  } catch (error) {
    showToast(`Notification update could not be saved: ${error.message}`);
  }
}

function openNotifications() {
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
  renderNotificationBadge
};
