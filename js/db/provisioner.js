import { createWorkspaceKeyring, rewrapWorkspaceKey, unwrapWorkspaceKey } from "../core/crypto.js";
import { state } from "../state.js";
import {
  commitDatabase,
  fetchAllDatabases,
  getFile,
  readKeyring,
  writeKeyring
} from "./github-client.js";
import { DATABASE_SCHEMAS } from "./schema-registry.js";
import { prepareDeploymentDatabases } from "./backups.js";

async function assertEmptyWorkspace() {
  const [legacyFile, existingFiles] = await Promise.all([
    getFile("budget_database.xlsx"),
    Promise.all(Object.values(DATABASE_SCHEMAS).map(async schema => {
      const file = await getFile(schema.path);
      return file ? schema.path : null;
    }))
  ]);
  if (legacyFile) {
    throw new Error("The old unencrypted budget_database.xlsx was not changed. Back it up or migrate it before initializing encrypted databases.");
  }

  const existing = existingFiles.filter(Boolean);
  if (existing.length) {
    throw new Error(`Encrypted key is missing but data files already exist (${existing.join(", ")}). They were not overwritten.`);
  }
}

async function provisionDatabases(allowMissing, workspaceWasVerifiedEmpty = false) {
  if (workspaceWasVerifiedEmpty) {
    await Promise.all(Object.keys(DATABASE_SCHEMAS).map(domain => commitDatabase(domain)));
    return;
  }

  const databases = await Promise.all(Object.entries(DATABASE_SCHEMAS).map(async ([domain, schema]) => ({
    domain,
    path: schema.path,
    exists: Boolean(await getFile(schema.path))
  })));
  const missing = databases.filter(database => !database.exists);
  if (!allowMissing && missing.length) {
    throw new Error(`Database file is missing: ${missing[0].path}`);
  }
  await Promise.all(missing.map(database => commitDatabase(database.domain)));
}

function migrationError(message, code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

async function initializeWorkspace(accessToken, existingWorkspacePassword) {
  let keyring = await readKeyring();
  const newWorkspace = !keyring;

  if (!keyring) {
    await assertEmptyWorkspace();
    const created = await createWorkspaceKeyring(accessToken);
    state.dataKey = created.dataKey;
    keyring = created.keyring;
    state.keyring = keyring;
    await writeKeyring(keyring);
  } else {
    if (typeof keyring.initialized !== "boolean") {
      throw new Error("Workspace key file is missing its initialization status.");
    }
    try {
      state.dataKey = await unwrapWorkspaceKey(keyring, accessToken);
    } catch (error) {
      if (error.name !== "OperationError") throw error;
      if (!existingWorkspacePassword) {
        throw migrationError("Enter the current workspace password once to protect the key with this access token.", "WORKSPACE_REWRAP_REQUIRED");
      }

      try {
        state.dataKey = await unwrapWorkspaceKey(keyring, existingWorkspacePassword);
      } catch (passwordError) {
        if (passwordError.name === "OperationError") {
          throw migrationError("The current workspace password is incorrect.", "INVALID_EXISTING_WORKSPACE_PASSWORD");
        }
        throw passwordError;
      }

      keyring = await rewrapWorkspaceKey(keyring, state.dataKey, accessToken);
      await writeKeyring(keyring);
    }
    state.keyring = keyring;
  }

  if (!keyring.initialized) {
    await provisionDatabases(true, newWorkspace);
    keyring = { ...keyring, initialized: true };
    await writeKeyring(keyring);
  }

  await prepareDeploymentDatabases();
  await fetchAllDatabases();
}

export { initializeWorkspace };
