import { exportPdf } from "./core/pdf-export.js";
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
import { confirmInstallmentDone, deleteLoan, deleteLoanPayment, openLoanModal, openPayInstallmentModal, renderLoansView, saveLoanForm } from "./modules/loans.js";
import { applyPartialExpense, deleteOccExpense, deleteOccasion, openExecuteExpenseModal, openOccExpenseModal, openOccasionModal, renderOccasionsView, saveOccExpenseForm, saveOccasionForm } from "./modules/occasions.js";
import { renderOverviewView } from "./modules/overview.js";
import { changeActiveMonth, deleteAlloc, deleteHistory, deleteSalary, openAllocModal, openCloseMonthModal, openSalaryModal, renderExpensesView, renderSalaryView, saveAllocForm, saveMonthHistory, saveSalaryForm } from "./modules/salary.js";
import { currentYM } from "./state.js";
import { closeDrawer, openDrawer } from "./ui/drawer.js";
import { closeModal } from "./ui/modal.js";
import { goTab } from "./ui/navigation.js";
import { showToast } from "./ui/toast.js";

async function persistAndRender(commitMsg, domain) {
    try {
      if (!domain) throw new Error("The changed database domain was not specified.");
      renderAllUserViews();
      updateChatBadge();
      await commitDatabase(domain);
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
  deleteHistory,
  deleteLoan,
  deleteLoanPayment,
  deleteOccExpense,
  deleteOccasion,
  deleteSalary,
  exportPdf,
  goTab,
  handleChatSubmit,
  handleLogin,
  logout,
  openAllocModal,
  openChatDrawer,
  openCloseMonthModal,
  openDrawer,
  openExecuteExpenseModal,
  openLoanModal,
  openOccExpenseModal,
  openOccasionModal,
  openPayInstallmentModal,
  openAccessTokenModal,
  openSalaryModal,
  refreshChatMessages,
  renderSalaryView,
  saveAllocForm,
  saveLoanForm,
  saveMonthHistory,
  saveOccExpenseForm,
  saveOccasionForm,
  saveSalaryForm,
  startEditChat,
  updateAccessToken
});
document.getElementById("activeMonth").value = currentYM;

export { persistAndRender, renderAllUserViews };
