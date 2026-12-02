/**
 * RAM-only runtime state.
 * Decrypted Workspace Data Key (wdk) and GitHub PAT (pat) live strictly in memory
 * and are automatically wiped on sign-out or tab close.
 */
export const state = {
  repo: {
    owner: "",
    name: "",
    branch: "main"
  },
  session: null,      // { id, username, fullName, role: "admin" | "user" }
  pat: null,          // Decrypted GitHub Personal Access Token (RAM only)
  wdk: null,          // Decrypted CryptoKey (AES-256-GCM) for domain Excel data (RAM only)
  emailConfig: null,  // { serviceId, templateId, publicKey } decrypted from users.xlsx
  shas: {},           // File path -> GitHub blob SHA for safe atomic commits
  activeView: "overview",
  activeSettingsTab: "incomes",
  activeCustomModuleId: null,
  chatEditingId: null,
  lastSeenChatCount: 0,

  db: {
    users: [],
    adminVault: null,
    incomes: [],
    allocations: [],
    cycleHistory: [],
    savingsLedger: [],
    occasions: [],
    occasionExpenses: [],
    loans: [],
    loanPayments: [],
    chat: [],
    customModules: [] // [{ id, name, filePath, columns: [], rows: [] }]
  }
};

export function detectRepoConfig() {
  const host = window.location.hostname;
  const parts = window.location.pathname.split("/").filter(Boolean);
  if (host.endsWith(".github.io")) {
    state.repo.owner = host.replace(".github.io", "");
    state.repo.name = parts.length > 0 ? parts[0] : host;
  } else {
    state.repo.owner = localStorage.getItem("fl_repo_owner") || "";
    state.repo.name = localStorage.getItem("fl_repo_name") || "";
  }
}

export function clearRuntimeSecurity() {
  state.session = null;
  state.pat = null;
  state.wdk = null;
  state.emailConfig = null;
  state.shas = {};
  state.chatEditingId = null;
  state.db = {
    users: [],
    adminVault: null,
    incomes: [],
    allocations: [],
    cycleHistory: [],
    savingsLedger: [],
    occasions: [],
    occasionExpenses: [],
    loans: [],
    loanPayments: [],
    chat: [],
    customModules: []
  };
}
