import { exportPdf } from "./core/pdf-export.js";
import { reconcileWorkspaceNotifications } from "./core/loan-notifications.js";
import { commitDatabase } from "./db/github-client.js";
import {
  cancelWorkspaceMigration,
  completeWorkspaceMigration,
  handleLogin,
  logout,
  openAccessTokenModal,
  updateAccessToken
} from "./modules/auth.js";
import { cancelEditChat, closeChatDrawer, deleteChatMessage, handleChatSubmit, openChatDrawer, refreshChatMessages, startEditChat, updateChatBadge } from "./modules/chat.js";
import { downloadDatabaseBackup, openDatabaseBackups } from "./modules/backups.js";
import { confirmInstallmentDone, deleteLoan, deleteLoanPayment, openLoanModal, openPayInstallmentModal, renderLoansView, saveLoanForm } from "./modules/loans.js";
import { applyPartialExpense, deleteOccExpense, deleteOccasion, openExecuteExpenseModal, openOccExpenseModal, openOccasionModal, renderOccasionsView, saveOccExpenseForm, saveOccasionForm } from "./modules/occasions.js";
import { renderOverviewView } from "./modules/overview.js";
import { clearAllLoanNotifications, clearLoanNotification, openNotifications, openNotificationPayment, renderNotificationBadge } from "./modules/notifications.js";
import { changeActiveMonth, deleteAlloc, deleteSalary, openAllocationPayment, saveAllocationPayment, openAllocModal, openSalaryModal, renderExpensesView, renderSalaryView, saveAllocForm, saveSalaryForm, syncSalaryStart, syncAllocationStart } from "./modules/salary.js";
import { currentYM, state } from "./state.js";
import { closeDrawer, openDrawer } from "./ui/drawer.js";
import { closeModal } from "./ui/modal.js";
import { goTab } from "./ui/navigation.js";
import { showToast } from "./ui/toast.js";

let notificationTimer = null;
let loanNotificationsDirty = false;
let lastNotificationMonitorError = "";

function reconcileNotificationsInMemory() {
    const result = reconcileWorkspaceNotifications(state.db);
    if (result.changed) {
      state.db.loanNotifications = result.notifications;
      loanNotificationsDirty = true;
    }
    renderNotificationBadge();
    return result.changed;
  }

async function refreshLoanNotifications() {
    const changed = reconcileNotificationsInMemory();
    if (loanNotificationsDirty) {
      await commitDatabase("loans");
      loanNotificationsDirty = false;
    }
    return changed;
  }

function startLoanNotificationMonitor() {
    if (notificationTimer) clearInterval(notificationTimer);
    notificationTimer = setInterval(checkPaymentDeadlines, 60_000);
    window.addEventListener("focus", resumePaymentDeadlines);
    document.addEventListener("visibilitychange", resumePaymentDeadlines);
  }

function checkPaymentDeadlines() {
      if (!state.currentSession || state.currentSession.expiresAt <= Date.now()) return;
      refreshLoanNotifications().then(changed => {
        lastNotificationMonitorError = "";
        if (changed && state.currentSession) renderAllUserViews();
      }).catch(error => {
        if (error.message !== lastNotificationMonitorError) {
          showToast(`Payment reminder update failed: ${error.message}`);
          lastNotificationMonitorError = error.message;
        }
        console.error("FinVault payment reminder check failed:", error);
      });
}

function resumePaymentDeadlines() {
  if (!document.hidden) checkPaymentDeadlines();
}

function stopLoanNotificationMonitor() {
    if (notificationTimer) clearInterval(notificationTimer);
    notificationTimer = null;
    lastNotificationMonitorError = "";
    window.removeEventListener("focus", resumePaymentDeadlines);
    document.removeEventListener("visibilitychange", resumePaymentDeadlines);
  }

async function persistAndRender(commitMsg, domain) {
    try {
      if (!domain) throw new Error("The changed database domain was not specified.");
      reconcileNotificationsInMemory();
      renderAllUserViews();
      updateChatBadge();
      await commitDatabase(domain);
      if (domain === "loans") {
        loanNotificationsDirty = false;
      } else if (loanNotificationsDirty) {
        await commitDatabase("loans");
        loanNotificationsDirty = false;
      }
      renderAllUserViews();
      updateChatBadge();
      showToast("Saved");
    } catch (e) {
      showToast(`Error: ${e.message}`);
    }
  }

function renderAllUserViews() {
    renderSalaryView();
    renderExpensesView();
    renderOccasionsView();
    renderLoansView();
    renderOverviewView();
    renderNotificationBadge();
  }

// Existing markup and generated forms retain their inline event handlers.
Object.assign(window, {
  applyPartialExpense,
  changeActiveMonth,
  cancelWorkspaceMigration,
  cancelEditChat,
  closeChatDrawer,
  closeDrawer,
  closeModal,
  completeWorkspaceMigration,
  confirmInstallmentDone,
  deleteAlloc,
  deleteChatMessage,
  deleteLoan,
  deleteLoanPayment,
  deleteOccExpense,
  deleteOccasion,
  deleteSalary,
  downloadDatabaseBackup,
  exportPdf,
  goTab,
  handleChatSubmit,
  handleLogin,
  logout,
  openAllocModal,
  openAllocationPayment,
  saveAllocationPayment,
  openChatDrawer,
  openDrawer,
  openDatabaseBackups,
  openExecuteExpenseModal,
  openLoanModal,
  openOccExpenseModal,
  openOccasionModal,
  openPayInstallmentModal,
  openNotifications,
  openNotificationPayment,
  clearLoanNotification,
  clearAllLoanNotifications,
  openAccessTokenModal,
  openSalaryModal,
  refreshChatMessages,
  renderSalaryView,
  saveAllocForm,
  saveLoanForm,
  saveOccExpenseForm,
  saveOccasionForm,
  saveSalaryForm,
  syncSalaryStart,
  syncAllocationStart,
  startEditChat,
  updateAccessToken
});
document.getElementById("activeMonth").value = currentYM;

export {
  persistAndRender,
  renderAllUserViews,
  refreshLoanNotifications,
  startLoanNotificationMonitor,
  stopLoanNotificationMonitor
};
