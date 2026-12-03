import { rewrapWorkspaceKey, unwrapWorkspaceKey } from "../core/crypto.js";
import { normalizeAccessToken } from "../core/access-token.js";
import { clearRememberedSession, loadRememberedSession, saveRememberedSession, SESSION_DURATION_MS } from "../core/session.js";
import { validateGitHubAccess, readKeyring, resetDatabaseTracking, writeKeyring } from "../db/github-client.js";
import { initializeWorkspace } from "../db/provisioner.js";
import { state } from "../state.js";
import { closeDrawer } from "../ui/drawer.js";
import { closeModal, openModal } from "../ui/modal.js";
import { showToast } from "../ui/toast.js";
import { closeChatDrawer, updateChatBadge } from "./chat.js";

const LEGACY_TOKEN_KEYS = ["ws_pat_vault", "ws_pat_vault_pending", "ws_repo_key"];
let sessionExpiryTimer = null;
let tokenUpdateInProgress = false;
const sessionChannel = typeof BroadcastChannel === "function" ? new BroadcastChannel("finvault-session") : null;

sessionChannel?.addEventListener("message", event => {
  if (event.data === "logout" && state.currentSession) void logout("", false);
  if (event.data === "access-token-updated") void synchronizeAccessToken();
});

async function synchronizeAccessToken() {
  const session = state.currentSession;
  if (!session) return;
  try {
    const saved = await loadRememberedSession();
    if (!saved) {
      showToast("Workspace access changed in another tab. Update the access token here or sign in again.");
      return;
    }
    if (state.currentSession !== session) return;
    state.githubToken = saved.accessToken;
  } catch (error) {
    console.error("FinVault could not synchronize updated access:", error);
    showToast("Workspace access changed in another tab, but could not be restored here. Sign in again.");
  }
}

function checkSessionExpiry() {
  if (!state.currentSession) return;
  const remaining = state.currentSession.expiresAt - Date.now();
  if (remaining <= 0) {
    void logout("Your session expired. Please sign in again.");
  } else {
    clearTimeout(sessionExpiryTimer);
    sessionExpiryTimer = setTimeout(checkSessionExpiry, remaining);
  }
}

document.addEventListener("visibilitychange", checkSessionExpiry);
window.addEventListener("focus", checkSessionExpiry);

async function rememberAccessToken(expiresAt) {
  try {
    await saveRememberedSession(state.githubToken, expiresAt);
    return "";
  } catch (error) {
    console.error("FinVault could not remember this sign-in:", error);
    try {
      await clearRememberedSession();
    } catch (clearError) {
      console.error("FinVault could not remove the previous saved sign-in:", clearError);
    }
    return "This browser could not remember your sign-in. You may need to sign in again after refreshing.";
  }
}

async function enterRememberedWorkspace() {
  const expiresAt = Date.now() + SESSION_DURATION_MS;
  const warning = await rememberAccessToken(expiresAt);
  try {
    await enterWorkspace(expiresAt);
  } catch (error) {
    await logout();
    throw error;
  }
  if (warning) showToast(warning);
}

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

async function enterWorkspace(expiresAt = Date.now() + SESSION_DURATION_MS) {
  state.currentSession = { role: "user", username: "admin", fullName: "Shared Workspace", expiresAt };
  clearTimeout(sessionExpiryTimer);
  sessionExpiryTimer = setTimeout(checkSessionExpiry, Math.max(0, expiresAt - Date.now()));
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
  let accessToken;
  try {
    accessToken = normalizeAccessToken(document.getElementById("loginPass").value);
  } catch (error) {
    setAuthMsg(error.message);
    return;
  }
  const button = document.getElementById("loginSubmitBtn");

  button.disabled = true;
  button.textContent = "Checking access...";
  try {
    state.githubToken = accessToken;
    await validateGitHubAccess();
    button.textContent = "Loading workspace...";
    await initializeWorkspace(accessToken);
    document.getElementById("loginPass").value = "";
    await enterRememberedWorkspace();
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
    await enterRememberedWorkspace();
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
      <input type="password" id="replacementAccessToken" autocomplete="new-password" autocapitalize="none" autocorrect="off" spellcheck="false" required />
    </div>
    <div id="accessTokenError" class="auth-msg err hidden"></div>
    <button class="btn btn-accent" id="accessTokenSubmit" style="width:100%;" onclick="updateAccessToken()">Update token</button>
  `);
}

function equalBytes(left, right) {
  if (left.length !== right.length) return false;
  return left.every((byte, index) => byte === right[index]);
}

async function updateAccessToken() {
  if (tokenUpdateInProgress) return;
  const input = document.getElementById("replacementAccessToken");
  let replacementToken;
  try {
    replacementToken = normalizeAccessToken(input.value);
  } catch (error) {
    showAccessTokenError(error.message);
    return;
  }

  const session = state.currentSession;
  if (!session || session.expiresAt <= Date.now()) {
    showAccessTokenError("Your session expired. Sign in again before updating access.");
    return;
  }
  const previousToken = state.githubToken;
  const button = document.getElementById("accessTokenSubmit");
  tokenUpdateInProgress = true;
  button.disabled = true;
  const feedback = document.getElementById("accessTokenError");
  feedback.classList.add("hidden");
  try {
    await validateGitHubAccess(replacementToken);
    const latestKeyring = await readKeyring(replacementToken);
    if (!latestKeyring) throw new Error("The encrypted workspace key file is missing.");

    let latestDataKey;
    try {
      latestDataKey = await unwrapWorkspaceKey(latestKeyring, previousToken);
    } catch (error) {
      if (error.name !== "OperationError") throw error;
      try {
        latestDataKey = await unwrapWorkspaceKey(latestKeyring, replacementToken);
      } catch (replacementError) {
        if (replacementError.name !== "OperationError") throw replacementError;
        throw new Error("Workspace access was changed in another session. Sign out and unlock the workspace with its current password before updating access.");
      }
    }
    const currentRawKey = new Uint8Array(await crypto.subtle.exportKey("raw", state.dataKey));
    const latestRawKey = new Uint8Array(await crypto.subtle.exportKey("raw", latestDataKey));
    if (!equalBytes(currentRawKey, latestRawKey)) {
      throw new Error("The workspace key changed in another session. Sign out and sign in again before updating the token.");
    }

    if (state.currentSession !== session) return;
    const nextKeyring = await rewrapWorkspaceKey(latestKeyring, latestDataKey, replacementToken);
    if (state.currentSession !== session) return;
    await writeKeyring(nextKeyring, replacementToken);
    if (state.currentSession !== session) {
      clearWorkspaceSession();
      return;
    }
    state.githubToken = replacementToken;
    const warning = await rememberAccessToken(session.expiresAt);
    if (state.currentSession !== session) return;
    sessionChannel?.postMessage("access-token-updated");
    input.value = "";
    closeModal();
    showToast(warning || "Access token updated. Your saved sign-in now uses the new token.");
  } catch (error) {
    console.error("FinVault access-token update failed:", error);
    if (state.currentSession === session) {
      showAccessTokenError(error.message || "We couldn't update the access token.");
    }
  } finally {
    tokenUpdateInProgress = false;
    button.disabled = false;
  }
}

async function restoreSession() {
  const button = document.getElementById("loginSubmitBtn");
  const input = document.getElementById("loginPass");
  const form = document.getElementById("loginForm");
  const status = document.getElementById("sessionRestoreStatus");
  form.classList.add("hidden");
  status.classList.remove("hidden");
  button.disabled = true;
  input.disabled = true;
  button.textContent = "Restoring session...";
  clearLegacyTokens();
  try {
    const saved = await loadRememberedSession();
    if (!saved) return;
    state.githubToken = saved.accessToken;
    await initializeWorkspace(saved.accessToken);
    if (saved.expiresAt <= Date.now()) throw new Error("Your session expired. Please sign in again.");
    await enterWorkspace(saved.expiresAt);
  } catch (error) {
    console.error("FinVault could not restore the saved sign-in:", error);
    await logout("We couldn't restore your session. Please sign in again.");
  } finally {
    status.classList.add("hidden");
    form.classList.remove("hidden");
    button.disabled = false;
    input.disabled = false;
    button.textContent = "Sign in";
  }
}

async function logout(message = "", broadcast = true) {
  clearTimeout(sessionExpiryTimer);
  sessionExpiryTimer = null;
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
  document.getElementById("loginPass").value = "";
  closeDrawer();
  closeChatDrawer();
  closeModal();
  clearLegacyTokens();
  if (broadcast) sessionChannel?.postMessage("logout");
  try {
    await clearRememberedSession();
  } catch (error) {
    console.error("FinVault could not clear the saved sign-in:", error);
    message = "Signed out of this page, but saved access could not be cleared. Clear this site's browser data before leaving this device.";
  }
  document.getElementById("authScreen").classList.remove("hidden");
  setAuthMsg(message);
}

export {
  handleLogin,
  openAccessTokenModal,
  updateAccessToken,
  completeWorkspaceMigration,
  cancelWorkspaceMigration,
  enterWorkspace,
  restoreSession,
  logout
};
