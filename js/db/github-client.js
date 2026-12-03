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
    return "The access token is invalid or expired.";
  }
  if (response.status === 403) {
    return "GitHub denied access. Check that the token has repository contents permission.";
  }
  if (response.status === 404) {
    return "The workspace repository or requested file was not found. Check repository access and setup.";
  }
  return message ? `${fallback}: ${message}` : `${fallback} (HTTP ${response.status}).`;
}

async function githubRequest(path, options = {}) {
  if (!state.githubToken) throw new Error("Please sign in again.");

  const headers = new Headers(options.headers || {});
  headers.set("Accept", "application/vnd.github+json");
  headers.set("Authorization", `Bearer ${state.githubToken}`);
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

async function validateGitHubAccess() {
  const response = await githubRequest(REPOSITORY_PATH);
  if (!response.ok) {
    throw new Error(await responseError(response, "Unable to access the workspace"));
  }
}

async function getFile(filePath) {
  const response = await githubRequest(contentApiPath(filePath));
  if (response.status === 404) {
    state.fileShas[filePath] = null;
    return null;
  }
  if (!response.ok) {
    throw new Error(await responseError(response, `Unable to access ${filePath}`));
  }

  const payload = await response.json();
  if (typeof payload.content !== "string" || typeof payload.sha !== "string" || payload.encoding !== "base64") {
    throw new Error(`GitHub returned an invalid file response for ${filePath}.`);
  }
  state.fileShas[filePath] = payload.sha;
  return { content: payload.content.replace(/\s/g, ""), sha: payload.sha };
}

async function putFile(filePath, content, commitMessage) {
  const body = { message: commitMessage, content };
  if (state.fileShas[filePath]) body.sha = state.fileShas[filePath];
  const response = await githubRequest(contentApiPath(filePath), {
    method: "PUT",
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    throw new Error(await responseError(response, `Unable to save ${filePath}`));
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

async function readKeyring() {
  const file = await getFile(KEYRING_PATH);
  if (!file) return null;
  try {
    return JSON.parse(decodeBase64Text(file.content));
  } catch {
    throw new Error("The encrypted workspace key file is invalid.");
  }
}

async function writeKeyring(keyring) {
  await putFile(
    KEYRING_PATH,
    encodeBase64Text(JSON.stringify(keyring)),
    "Update encrypted workspace key"
  );
  state.keyring = keyring;
}

async function loadDatabase(domain) {
  const schema = DATABASE_SCHEMAS[domain];
  if (!schema) throw new Error(`Unknown database: ${domain}`);
  const file = await getFile(schema.path);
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
}

async function fetchAllDatabases() {
  const results = await Promise.all(
    Object.keys(DATABASE_SCHEMAS).map(domain => loadDatabase(domain))
  );
  Object.assign(state.db, ...results.map(result => result.records));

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
  const content = await serializeDatabase(domain, state.db, state.dataKey);
  await putFile(schema.path, content, `Update encrypted ${domain} database`);

  if (domain !== "customModules") return;
  for (const module of state.db.customModules) {
    const moduleContent = await serializeCustomModule(module, state.dataKey);
    await putFile(customModulePath(module.Module_ID), moduleContent, "Update encrypted custom-module database");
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
  commitDatabase
};
