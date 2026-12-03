import { state } from "../state.js";
import {
  parseCustomModule,
  parseDatabase,
  serializeCustomModule,
  serializeDatabase
} from "./excel-adapter.js";
import { customModulePath, DATABASE_SCHEMAS, KEYRING_PATH } from "./schema-registry.js";

const GITHUB_API_URL = "https://api.github.com";
const GITHUB_OWNER = import.meta.env?.VITE_GITHUB_OWNER || "sachithdissanayaka99";
const GITHUB_REPO = import.meta.env?.VITE_GITHUB_REPO || "FinVault-Budget";
const REPOSITORY_PATH = `/repos/${encodeURIComponent(GITHUB_OWNER)}/${encodeURIComponent(GITHUB_REPO)}`;
const databaseCommitQueues = new Map();
const databaseSnapshots = new Map();
const conflictedDatabases = new Set();
const DEPLOYMENT_PATH = "data/.deployment.json";
let workspaceGeneration;

function setWorkspaceGeneration(generation) {
  workspaceGeneration = generation;
}

async function trackWorkspaceGeneration() {
  const file = await getFile(DEPLOYMENT_PATH);
  setWorkspaceGeneration(file ? JSON.parse(decodeBase64Text(file.content)).version : null);
}

async function assertWorkspaceGeneration() {
  if (workspaceGeneration === undefined) return;
  const file = await getFile(DEPLOYMENT_PATH);
  const generation = file ? JSON.parse(decodeBase64Text(file.content)).version : null;
  if (generation !== workspaceGeneration) {
    const error = new Error("The workspace databases were replaced by another session. Reload and sign in before making more changes.");
    error.code = "WORKSPACE_REPLACED";
    throw error;
  }
}

function cloneData(value) {
  return JSON.parse(JSON.stringify(value));
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, stableValue(value[key])]));
}

function sameValue(left, right) {
  return JSON.stringify(stableValue(left)) === JSON.stringify(stableValue(right));
}

function captureDatabase(domain, source = state.db) {
  return Object.fromEntries(DATABASE_SCHEMAS[domain].sheets.map(({ store }) => [
    store,
    cloneData(source[store] || [])
  ]));
}

function concurrentEditError(domain, message) {
  conflictedDatabases.add(domain);
  const error = new Error(`${message} Reload the workspace before trying to save again.`);
  error.code = "DATABASE_CONFLICT";
  return error;
}

function mapDatabaseRows(rows, key, domain, store) {
  const mapped = new Map();
  for (const row of rows || []) {
    const id = String(row[key] ?? "");
    if (!id || mapped.has(id)) {
      throw new Error(`The ${store} records in ${domain} cannot be merged because their IDs are missing or duplicated.`);
    }
    mapped.set(id, row);
  }
  return mapped;
}

function mergeRecord(base, local, remote, domain, recordId) {
  if (base === undefined) {
    if (local === undefined) return remote;
    if (remote === undefined || sameValue(local, remote)) return local;
  } else {
    const localChanged = !sameValue(local, base);
    const remoteChanged = !sameValue(remote, base);
    if (!localChanged) return remote;
    if (!remoteChanged || sameValue(local, remote)) return local;
    if (local === undefined && remote === undefined) return undefined;
    if (local === undefined || remote === undefined) {
      throw new Error(`Conflicting delete and edit for record ${recordId} in ${domain}.`);
    }
  }

  const merged = {};
  const fields = new Set([
    ...Object.keys(base || {}),
    ...Object.keys(local || {}),
    ...Object.keys(remote || {})
  ]);
  for (const field of fields) {
    const baseHas = Object.prototype.hasOwnProperty.call(base || {}, field);
    const localHas = Object.prototype.hasOwnProperty.call(local || {}, field);
    const remoteHas = Object.prototype.hasOwnProperty.call(remote || {}, field);
    const baseValue = base?.[field];
    const localValue = local?.[field];
    const remoteValue = remote?.[field];
    const localChanged = localHas !== baseHas || !sameValue(localValue, baseValue);
    const remoteChanged = remoteHas !== baseHas || !sameValue(remoteValue, baseValue);

    if (localChanged && remoteChanged && (localHas !== remoteHas || !sameValue(localValue, remoteValue))) {
      throw new Error(`Conflicting edits to record ${recordId} in ${domain} (${field}).`);
    }
    const hasValue = localChanged ? localHas : remoteChanged ? remoteHas : baseHas;
    const value = localChanged ? localValue : remoteChanged ? remoteValue : baseValue;
    if (hasValue) merged[field] = value;
  }
  return merged;
}

function mergeDatabase(domain, base, local, remote) {
  const merged = {};
  for (const { store, key } of DATABASE_SCHEMAS[domain].sheets) {
    const baseRows = mapDatabaseRows(base[store], key, domain, store);
    const localRows = mapDatabaseRows(local[store], key, domain, store);
    const remoteRows = mapDatabaseRows(remote[store], key, domain, store);
    const order = [...localRows.keys(), ...remoteRows.keys(), ...baseRows.keys()];
    const visited = new Set();
    const rows = [];

    for (const id of order) {
      if (visited.has(id)) continue;
      visited.add(id);
      const row = mergeRecord(baseRows.get(id), localRows.get(id), remoteRows.get(id), domain, id);
      if (row !== undefined) rows.push(row);
    }
    merged[store] = rows;
  }
  return merged;
}

function resetDatabaseTracking() {
  databaseSnapshots.clear();
  conflictedDatabases.clear();
  workspaceGeneration = undefined;
}

function encodeBase64Text(value) {
  return btoa(unescape(encodeURIComponent(value)));
}

function decodeBase64Text(value) {
  return decodeURIComponent(escape(atob(value.replace(/\s/g, ""))));
}

function contentApiPath(filePath) {
  const parts = String(filePath).split("/");
  if (!filePath || parts.some(part => !part || part === "." || part === "..")) {
    throw new Error("Invalid repository file path.");
  }
  return `${REPOSITORY_PATH}/contents/${parts.map(encodeURIComponent).join("/")}`;
}

async function responseError(response, fallback) {
  let message = "";
  try {
    const body = await response.json();
    if (typeof body.message === "string") message = body.message;
  } catch {
    message = "";
  }

  if (response.status === 401) {
    return "GitHub rejected the sign-in token as invalid or expired. Paste the complete current token again; this device may have an older password saved.";
  }
  if (response.status === 403) {
    return "GitHub denied access. Check that the token has repository contents permission.";
  }
  if (response.status === 404) {
    return "The workspace repository or requested file was not found. Check repository access and setup.";
  }
  return message ? `${fallback}: ${message}` : `${fallback} (HTTP ${response.status}).`;
}

async function githubRequest(path, options = {}, accessToken = state.githubToken) {
  if (!accessToken) throw new Error("Please sign in again.");

  const headers = new Headers(options.headers || {});
  headers.set("Accept", "application/vnd.github+json");
  headers.set("Authorization", `Bearer ${accessToken}`);
  headers.set("X-GitHub-Api-Version", "2022-11-28");
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  return fetch(`${GITHUB_API_URL}${path}`, {
    ...options,
    cache: "no-store",
    headers
  });
}

async function validateGitHubAccess(accessToken = state.githubToken) {
  const response = await githubRequest(REPOSITORY_PATH, {}, accessToken);
  if (!response.ok) {
    throw new Error(await responseError(response, "Unable to access the workspace"));
  }
}

async function repositoryJson(path, options = {}) {
  const response = await githubRequest(`${REPOSITORY_PATH}${path}`, options);
  if (!response.ok) {
    const error = new Error(await responseError(response, "Unable to update workspace backups"));
    error.status = response.status;
    throw error;
  }
  return response.json();
}

async function getFile(filePath, ref, accessToken = state.githubToken) {
  const response = await githubRequest(`${contentApiPath(filePath)}${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`, {}, accessToken);
  if (response.status === 404) {
    if (!ref) state.fileShas[filePath] = null;
    return null;
  }
  if (!response.ok) {
    throw new Error(await responseError(response, `Unable to access ${filePath}`));
  }

  const payload = await response.json();
  if (typeof payload.content !== "string" || typeof payload.sha !== "string" || payload.encoding !== "base64") {
    throw new Error(`GitHub returned an invalid file response for ${filePath}.`);
  }
  if (!ref) state.fileShas[filePath] = payload.sha;
  return { content: payload.content.replace(/\s/g, ""), sha: payload.sha };
}

async function putFile(filePath, content, commitMessage, accessToken = state.githubToken) {
  const body = { message: commitMessage, content };
  if (state.fileShas[filePath]) body.sha = state.fileShas[filePath];
  const response = await githubRequest(contentApiPath(filePath), {
    method: "PUT",
    body: JSON.stringify(body)
  }, accessToken);
  if (!response.ok) {
    const message = await responseError(response, `Unable to save ${filePath}`);
    const error = new Error(message);
    if (response.status === 409 || (response.status === 422 && /\b(expected|conflict|sha|already exists)\b/i.test(message))) {
      error.code = "GITHUB_CONTENT_CONFLICT";
    }
    throw error;
  }
  const result = await response.json();
  if (typeof result.content?.sha !== "string") {
    throw new Error("GitHub did not confirm the saved file.");
  }
  state.fileShas[filePath] = result.content.sha;
}

async function removeFile(filePath) {
  const file = await getFile(filePath);
  if (!file) return;
  const response = await githubRequest(contentApiPath(filePath), {
    method: "DELETE",
    body: JSON.stringify({
      message: "Remove encrypted custom-module database",
      sha: file.sha
    })
  });
  if (!response.ok) {
    throw new Error(await responseError(response, `Unable to remove ${filePath}`));
  }
  state.fileShas[filePath] = null;
}

async function readKeyring(accessToken = state.githubToken) {
  const file = await getFile(KEYRING_PATH, undefined, accessToken);
  if (!file) return null;
  try {
    return JSON.parse(decodeBase64Text(file.content));
  } catch {
    throw new Error("The encrypted workspace key file is invalid.");
  }
}

async function writeKeyring(keyring, accessToken = state.githubToken) {
  await putFile(
    KEYRING_PATH,
    encodeBase64Text(JSON.stringify(keyring)),
    "Update encrypted workspace key",
    accessToken
  );
  state.keyring = keyring;
}

async function loadDatabase(domain, sourceFile) {
  const schema = DATABASE_SCHEMAS[domain];
  if (!schema) throw new Error(`Unknown database: ${domain}`);
  const file = sourceFile || await getFile(schema.path);
  if (!file) {
    return {
      records: Object.fromEntries(schema.sheets.map(({ store }) => [store, []])),
      missing: true
    };
  }

  const records = await parseDatabase(file.content, domain, state.dataKey);
  if (domain === "customModules") {
    const moduleResults = await Promise.all(records.map(async module => {
      const moduleFile = await getFile(customModulePath(module.Module_ID));
      if (!moduleFile) {
        return { module: { ...module, Rows: [] }, missing: true };
      }
      return {
        module: { ...module, Rows: await parseCustomModule(moduleFile.content, module, state.dataKey) },
        missing: false
      };
    }));
    return {
      records: { customModules: moduleResults.map(result => result.module) },
      missing: false,
      missingModules: moduleResults.filter(result => result.missing).map(result => result.module)
    };
  }
  return { records, missing: false, missingModules: [] };
}

async function fetchDatabase(domain) {
  const result = await loadDatabase(domain);
  if (result.missing) throw new Error(`Database file is missing: ${DATABASE_SCHEMAS[domain].path}`);
  if (result.missingModules.length) {
    throw new Error(`Custom-module database is missing for "${result.missingModules[0].Module_Name}".`);
  }
  Object.assign(state.db, result.records);
  databaseSnapshots.set(domain, cloneData(result.records));
  conflictedDatabases.delete(domain);
}

async function fetchAllDatabases() {
  const results = await Promise.all(
    Object.keys(DATABASE_SCHEMAS).map(domain => loadDatabase(domain))
  );
  Object.assign(state.db, ...results.map(result => result.records));
  databaseSnapshots.clear();
  conflictedDatabases.clear();
  Object.keys(DATABASE_SCHEMAS).forEach((domain, index) => {
    databaseSnapshots.set(domain, cloneData(results[index].records));
  });

  const missingDomains = Object.keys(DATABASE_SCHEMAS)
    .filter((_, index) => results[index].missing);
  const missingModules = results.flatMap(result => result.missingModules || []);
  await Promise.all([
    ...missingDomains.map(domain => commitDatabase(domain)),
    ...missingModules.map(async module => {
      const content = await serializeCustomModule(module, state.dataKey);
      await putFile(
        customModulePath(module.Module_ID),
        content,
        "Restore missing encrypted custom-module database"
      );
    })
  ]);
}

async function commitDatabaseNow(domain) {
  const schema = DATABASE_SCHEMAS[domain];
  if (!schema) throw new Error(`Unknown database: ${domain}`);
  if (conflictedDatabases.has(domain)) {
    throw concurrentEditError(domain, `Concurrent updates to ${schema.path} could not be merged.`);
  }
  await assertWorkspaceGeneration();

  let base = cloneData(databaseSnapshots.get(domain) || captureDatabase(domain));
  let snapshot = captureDatabase(domain);
  let content = await serializeDatabase(domain, state.db, state.dataKey);
  for (let attempt = 0; ; attempt += 1) {
    try {
      await putFile(schema.path, content, `Update encrypted ${domain} database`);
      databaseSnapshots.set(domain, snapshot);
      break;
    } catch (error) {
      if (error.code !== "GITHUB_CONTENT_CONFLICT") throw error;
      if (attempt >= 2) {
        throw concurrentEditError(domain, `${schema.path} keeps changing on GitHub.`);
      }

      let remote;
      try {
        await assertWorkspaceGeneration();
        const latestFile = await getFile(schema.path);
        if (!latestFile) {
          snapshot = captureDatabase(domain);
          content = await serializeDatabase(domain, snapshot, state.dataKey);
          continue;
        }
        if (domain === "customModules") {
          const latestDatabase = await loadDatabase(domain, latestFile);
          if (latestDatabase.missingModules.length) {
            throw new Error(`The custom-module database for "${latestDatabase.missingModules[0].Module_Name}" is missing.`);
          }
          remote = latestDatabase.records;
        } else {
          remote = await parseDatabase(latestFile.content, domain, state.dataKey);
        }
      } catch (loadError) {
        if (loadError.code === "WORKSPACE_REPLACED") throw loadError;
        throw concurrentEditError(
          domain,
          `GitHub reported a concurrent update, but the latest ${schema.path} could not be loaded: ${loadError.message}`
        );
      }

      let merged;
      try {
        merged = mergeDatabase(domain, base, captureDatabase(domain), remote);
      } catch (mergeError) {
        throw concurrentEditError(domain, mergeError.message);
      }
      Object.assign(state.db, merged);
      base = cloneData(remote);
      snapshot = cloneData(merged);
      databaseSnapshots.set(domain, cloneData(remote));
      content = await serializeDatabase(domain, state.db, state.dataKey);
    }
  }

  if (domain !== "customModules") return;
  for (const module of state.db.customModules) {
    const moduleContent = await serializeCustomModule(module, state.dataKey);
    try {
      await putFile(customModulePath(module.Module_ID), moduleContent, "Update encrypted custom-module database");
    } catch (error) {
      if (error.code === "GITHUB_CONTENT_CONFLICT") {
        throw concurrentEditError(domain, `Custom-module data for "${module.Module_Name}" changed on another device.`);
      }
      throw error;
    }
  }
  for (const moduleId of state.deletedCustomModuleIds) {
    await removeFile(customModulePath(moduleId));
  }
  state.deletedCustomModuleIds = [];
}

async function commitDatabase(domain) {
  const schema = DATABASE_SCHEMAS[domain];
  if (!schema) throw new Error(`Unknown database: ${domain}`);

  const previous = databaseCommitQueues.get(schema.path) || Promise.resolve();
  const operation = previous.catch(() => {}).then(() => commitDatabaseNow(domain));
  databaseCommitQueues.set(schema.path, operation);
  try {
    await operation;
  } finally {
    if (databaseCommitQueues.get(schema.path) === operation) {
      databaseCommitQueues.delete(schema.path);
    }
  }
}

export {
  validateGitHubAccess,
  getFile,
  putFile,
  readKeyring,
  writeKeyring,
  fetchDatabase,
  fetchAllDatabases,
  commitDatabase,
  resetDatabaseTracking,
  repositoryJson,
  setWorkspaceGeneration,
  trackWorkspaceGeneration,
  DEPLOYMENT_PATH
};
