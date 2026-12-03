import { rewrapWorkspaceKey, unwrapWorkspaceKey } from "../core/crypto.js";
import { validateGitHubAccess, readKeyring, resetDatabaseTracking, writeKeyring } from "../db/github-client.js";
import { initializeWorkspace } from "../db/provisioner.js";
import { state } from "../state.js";
import { closeDrawer } from "../ui/drawer.js";
import { closeModal, openModal } from "../ui/modal.js";
import { showToast } from "../ui/toast.js";
import { closeChatDrawer, updateChatBadge } from "./chat.js";

const LEGACY_TOKEN_KEYS = ["ws_pat_vault", "ws_pat_vault_pending", "ws_repo_key"];

function setAuthMsg(text, type = "err") {
  const element = document.getElementById("authFeedback");
  if (!text) {
    element.classList.add("hidden");
    return;
  }
  element.textContent = text;
  element.className = `auth-msg ${type}`;
}

function clearLegacyTokens() {
  try {
    LEGACY_TOKEN_KEYS.forEach(key => localStorage.removeItem(key));
  } catch (error) {
    console.error("FinVault could not clear a legacy browser token:", error);
  }
}

function clearWorkspaceSession() {
  state.githubToken = "";
  state.dataKey = null;
  state.keyring = null;
  state.fileShas = {};
  resetDatabaseTracking();
}

function showMigrationError(message) {
  const element = document.getElementById("workspaceMigrationError");
  if (!element) return;
  element.textContent = message;
  element.classList.remove("hidden");
}

function showAccessTokenError(message) {
  const element = document.getElementById("accessTokenError");
  if (!element) return;
  element.textContent = message;
  element.classList.remove("hidden");
}

function openWorkspaceMigrationModal() {
  openModal("Unlock your workspace", `
    <p class="workspace-security-note">
      This workspace is protected by your previous password. Enter it once to protect the existing encryption key with this access token. Your financial data remains encrypted.
    </p>
    <div class="field">
      <label for="existingWorkspacePassword">Previous workspace password</label>
      <input type="password" id="existingWorkspacePassword" autocomplete="current-password" required />
    </div>
    <div id="workspaceMigrationError" class="auth-msg err hidden"></div>
    <div style="display:flex; justify-content:flex-end; gap:0.6rem;">
      <button class="btn btn-outline" onclick="cancelWorkspaceMigration()">Cancel</button>
      <button class="btn btn-accent" id="workspaceMigrationSubmit" onclick="completeWorkspaceMigration()">Continue</button>
    </div>
  `);
}

async function enterWorkspace() {
  state.currentSession = { role: "user", username: "admin", fullName: "Shared Workspace" };
  document.getElementById("authScreen").classList.add("hidden");
  document.getElementById("userApp").classList.remove("hidden");
  document.getElementById("drawerUserLabel").textContent = "FinVault Account";
  document.getElementById("chatFab").classList.remove("hidden");
  updateChatBadge();
  const { refreshLoanNotifications, renderAllUserViews, startLoanNotificationMonitor } = await import("../main.js");
  try {
    await refreshLoanNotifications();
  } catch (error) {
    showToast(`Workspace opened, but payment reminders could not be saved: ${error.message}`);
  }
  renderAllUserViews();
  startLoanNotificationMonitor();
}

async function handleLogin(event) {
  event.preventDefault();
  setAuthMsg("");
  clearLegacyTokens();
  const accessToken = document.getElementById("loginPass").value.trim();
  const button = document.getElementById("loginSubmitBtn");
  if (!accessToken) return;

  button.disabled = true;
  button.textContent = "Checking access...";
  try {
    state.githubToken = accessToken;
    await validateGitHubAccess();
    button.textContent = "Loading workspace...";
    await initializeWorkspace(accessToken);
    document.getElementById("loginPass").value = "";
    await enterWorkspace();
  } catch (error) {
    if (error.code === "WORKSPACE_REWRAP_REQUIRED") {
      document.getElementById("loginPass").value = "";
      openWorkspaceMigrationModal();
      return;
    }

    clearWorkspaceSession();
    console.error("FinVault sign-in failed:", error);
    setAuthMsg(error.message || "We couldn't sign you in. Check your password and try again.");
  } finally {
    button.disabled = false;
    button.textContent = "Sign in";
  }
}

async function completeWorkspaceMigration() {
  const passwordInput = document.getElementById("existingWorkspacePassword");
  const button = document.getElementById("workspaceMigrationSubmit");
  const previousPassword = passwordInput.value;
  if (!previousPassword) {
    showMigrationError("Enter your previous workspace password.");
    return;
  }

  button.disabled = true;
  try {
    await initializeWorkspace(state.githubToken, previousPassword);
    passwordInput.value = "";
    closeModal();
    await enterWorkspace();
  } catch (error) {
    console.error("FinVault workspace unlock failed:", error);
    showMigrationError(error.code === "INVALID_EXISTING_WORKSPACE_PASSWORD"
      ? "The previous workspace password is incorrect."
      : error.message || "We couldn't unlock the existing workspace.");
  } finally {
    button.disabled = false;
  }
}

function cancelWorkspaceMigration() {
  clearWorkspaceSession();
  closeModal();
  setAuthMsg("");
}

function openAccessTokenModal() {
  closeDrawer();
  openModal("Update access token", `
    <p class="workspace-security-note">
      Create a replacement token with access to this workspace before continuing. The encrypted workspace key will be protected with the new token.
    </p>
    <div class="field">
      <label for="replacementAccessToken">New access token</label>
      <input type="password" id="replacementAccessToken" autocomplete="new-password" required />
    </div>
    <div id="accessTokenError" class="auth-msg err hidden"></div>
    <button class="btn btn-accent" style="width:100%;" onclick="updateAccessToken()">Update token</button>
  `);
}

function equalBytes(left, right) {
  if (left.length !== right.length) return false;
  return left.every((byte, index) => byte === right[index]);
}

async function updateAccessToken() {
  const input = document.getElementById("replacementAccessToken");
  const replacementToken = input.value.trim();
  if (!replacementToken) {
    showAccessTokenError("Enter the replacement access token.");
    return;
  }

  const previousToken = state.githubToken;
  try {
    const latestKeyring = await readKeyring();
    if (!latestKeyring) throw new Error("The encrypted workspace key file is missing.");

    const latestDataKey = await unwrapWorkspaceKey(latestKeyring, previousToken);
    const currentRawKey = new Uint8Array(await crypto.subtle.exportKey("raw", state.dataKey));
    const latestRawKey = new Uint8Array(await crypto.subtle.exportKey("raw", latestDataKey));
    if (!equalBytes(currentRawKey, latestRawKey)) {
      throw new Error("The workspace key changed in another session. Sign out and sign in again before updating the token.");
    }

    state.githubToken = replacementToken;
    await validateGitHubAccess();
    const nextKeyring = await rewrapWorkspaceKey(latestKeyring, latestDataKey, replacementToken);
    await writeKeyring(nextKeyring);
    input.value = "";
    closeModal();
    showToast("Access token updated. Sign in with the new token next time.");
  } catch (error) {
    state.githubToken = previousToken;
    console.error("FinVault access-token update failed:", error);
    showAccessTokenError(error.message || "We couldn't update the access token.");
  }
}

async function logout() {
  const { stopLoanNotificationMonitor } = await import("../main.js");
  stopLoanNotificationMonitor();
  clearWorkspaceSession();
  state.currentSession = null;
  state.db = {
    users: [],
    salaries: [],
    allocations: [],
    monthlyHistory: [],
    occasions: [],
    occasionExpenses: [],
    occasionPayments: [],
    loans: [],
    loanPayments: [],
    loanNotifications: [],
    customModules: [],
    chatMessages: []
  };
  document.getElementById("chatFab").classList.add("hidden");
  document.getElementById("userApp").classList.add("hidden");
  document.getElementById("authScreen").classList.remove("hidden");
  document.getElementById("loginPass").value = "";
  closeDrawer();
  closeChatDrawer();
  closeModal();
  setAuthMsg("");
  clearLegacyTokens();
}

export {
  handleLogin,
  openAccessTokenModal,
  updateAccessToken,
  completeWorkspaceMigration,
  cancelWorkspaceMigration,
  enterWorkspace,
  logout
};
