import assert from "node:assert/strict";
import test from "node:test";
import * as XLSX from "xlsx";
import { unwrapWorkspaceKey, createWorkspaceKeyring } from "../js/core/crypto.js";
import { parseDatabase, serializeCustomModule, serializeDatabase } from "../js/db/excel-adapter.js";
import { DEPLOYMENT_PATH, resetDatabaseTracking } from "../js/db/github-client.js";
import { customModulePath, DATABASE_SCHEMAS, KEYRING_PATH } from "../js/db/schema-registry.js";
import { initializeWorkspace } from "../js/db/provisioner.js";
import { state } from "../js/state.js";

globalThis.XLSX = XLSX;

function emptyDatabase() {
  return {
    users: [],
    salaries: [{ ID: "salary-1", Month: "2026-01", Source_Name: "Private salary", Amount: 1000, Date: "2026-01-01", Notes: "" }],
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
}

function response(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

test("a fully reset workspace initializes with only a new token and preserves its new files on later sign-ins", async () => {
  const previousFetch = globalThis.fetch;
  const previousState = { ...state };
  const files = new Map();
  const writes = [];
  state.githubToken = "fresh-test-token";
  state.dataKey = null;
  state.keyring = null;
  state.fileShas = {};
  state.db = Object.fromEntries(Object.keys(emptyDatabase()).map(store => [store, []]));
  resetDatabaseTracking();
  globalThis.fetch = async (input, options = {}) => {
    assert.equal(new Headers(options.headers).get("Authorization"), "Bearer fresh-test-token");
    const prefix = "/repos/sachithdissanayaka99/FinVault-Budget/contents/";
    const url = new URL(input);
    assert.ok(url.pathname.startsWith(prefix));
    const path = decodeURIComponent(url.pathname.slice(prefix.length));
    const file = files.get(path);
    if ((options.method || "GET") === "GET") {
      return file ? response({ ...file, encoding: "base64" }) : response({}, 404);
    }
    assert.equal(options.method, "PUT");
    const body = JSON.parse(options.body);
    assert.equal(body.sha, file?.sha);
    const sha = `fresh-${writes.length + 1}`;
    files.set(path, { content: body.content, sha });
    writes.push(path);
    return response({ content: { sha } });
  };
  try {
    await initializeWorkspace("fresh-test-token");
    const keyring = JSON.parse(Buffer.from(files.get(KEYRING_PATH).content, "base64").toString("utf8"));
    assert.equal(keyring.initialized, true);
    const key = await unwrapWorkspaceKey(keyring, "fresh-test-token");
    for (const [domain, schema] of Object.entries(DATABASE_SCHEMAS)) {
      assert.ok(files.has(schema.path));
      const parsed = await parseDatabase(files.get(schema.path).content, domain, key);
      assert.ok(domain === "customModules" ? parsed.length === 0 : Object.values(parsed).every(rows => rows.length === 0));
    }
    assert.equal(files.size, Object.keys(DATABASE_SCHEMAS).length + 1);
    writes.length = 0;
    await initializeWorkspace("fresh-test-token");
    assert.deepEqual(writes, [], "the fresh-start reset must not recur on subsequent sign-ins");
  } finally {
    globalThis.fetch = previousFetch;
    Object.assign(state, previousState);
    resetDatabaseTracking();
  }
});

test("existing workbooks are unlocked, preserved, and missing databases are recreated", async () => {
  const previousFetch = globalThis.fetch;
  const previousState = {
    githubToken: state.githubToken,
    dataKey: state.dataKey,
    keyring: state.keyring,
    fileShas: state.fileShas,
    db: state.db
  };
  const files = new Map();
  const writes = [];
  const databaseReadCounts = new Map();
  let concurrentDatabaseReads = 0;
  let maxConcurrentDatabaseReads = 0;
  let sha = 0;
  const { dataKey, keyring: oldKeyring } = await createWorkspaceKeyring("previous workspace password");
  oldKeyring.initialized = true;
  files.set(KEYRING_PATH, {
    content: Buffer.from(JSON.stringify(oldKeyring)).toString("base64"),
    sha: "old-vault-sha"
  });
  files.set(DEPLOYMENT_PATH, {
    content: Buffer.from(JSON.stringify({ version: "older-deployment", backupId: "keep-backup" })).toString("base64"),
    sha: "original-marker-sha"
  });

  const database = emptyDatabase();
  for (const [domain, schema] of Object.entries(DATABASE_SCHEMAS)) {
    files.set(schema.path, {
      content: await serializeDatabase(domain, database, dataKey),
      sha: `old-${domain}-sha`
    });
  }
  const originalWorkbooks = new Map(
    Array.from(files.entries()).filter(([path]) => path !== KEYRING_PATH)
  );

  state.githubToken = "github_pat_new";
  state.dataKey = null;
  state.keyring = null;
  state.fileShas = {};
  state.db = emptyDatabase();
  resetDatabaseTracking();
  globalThis.fetch = async (input, options = {}) => {
    const url = String(input);
    const prefix = "https://api.github.com/repos/sachithdissanayaka99/FinVault-Budget/contents/";
    if (!url.startsWith(prefix)) return response({ message: "Not Found" }, 404);
    const path = url.slice(prefix.length);

    if ((options.method || "GET") === "GET") {
      if (path !== KEYRING_PATH) {
        databaseReadCounts.set(path, (databaseReadCounts.get(path) || 0) + 1);
        concurrentDatabaseReads += 1;
        maxConcurrentDatabaseReads = Math.max(maxConcurrentDatabaseReads, concurrentDatabaseReads);
        await new Promise(resolve => setTimeout(resolve, 1));
        concurrentDatabaseReads -= 1;
      }
      const file = files.get(path);
      return file
        ? response({ content: file.content, encoding: "base64", sha: file.sha })
        : response({ message: "Not Found" }, 404);
    }

    if (options.method === "PUT") {
      writes.push(path);
      const body = JSON.parse(options.body);
      const file = files.get(path);
      if (body.sha && body.sha !== file?.sha) return response({ message: "Conflict" }, 409);
      const nextSha = `new-sha-${++sha}`;
      files.set(path, { content: body.content, sha: nextSha });
      return response({ content: { sha: nextSha } });
    }

    return response({ message: "Unsupported method" }, 405);
  };

  try {
    await assert.rejects(
      initializeWorkspace("github_pat_new"),
      error => error.code === "WORKSPACE_REWRAP_REQUIRED"
    );
    await assert.rejects(
      initializeWorkspace("github_pat_new", "not-the-old-password"),
      error => error.code === "INVALID_EXISTING_WORKSPACE_PASSWORD"
    );
    const missingPath = "data/users.xlsx";
    files.delete(missingPath);
    originalWorkbooks.delete(missingPath);
    await initializeWorkspace("github_pat_new", "previous workspace password");

    const updatedKeyring = JSON.parse(Buffer.from(files.get(KEYRING_PATH).content, "base64").toString("utf8"));
    await unwrapWorkspaceKey(updatedKeyring, "github_pat_new");
    await assert.rejects(
      unwrapWorkspaceKey(updatedKeyring, "previous workspace password"),
      error => error.name === "OperationError"
    );
    assert.equal(state.db.salaries[0].Source_Name, "Private salary");
    assert.ok(maxConcurrentDatabaseReads > 1, "database workbooks should load concurrently");
    for (const schema of Object.values(DATABASE_SCHEMAS)) {
      assert.equal(databaseReadCounts.get(schema.path), 1, `${schema.path} should be requested once`);
    }
    assert.ok(files.has(missingPath), "missing users workbook should be recreated");
    assert.deepEqual(await parseDatabase(files.get(missingPath).content, "users", state.dataKey), { users: [] });
    for (const [path, original] of originalWorkbooks) {
      assert.deepEqual(files.get(path), original);
    }
    assert.equal(files.get(KEYRING_PATH).sha, "new-sha-1");
    assert.deepEqual(writes.sort(), [KEYRING_PATH, missingPath].sort());
    writes.length = 0;
    await initializeWorkspace("github_pat_new");
    assert.deepEqual(writes, [], "subsequent sign-ins must not reset or rewrite existing databases");
  } finally {
    globalThis.fetch = previousFetch;
    state.githubToken = previousState.githubToken;
    state.dataKey = previousState.dataKey;
    state.keyring = previousState.keyring;
    state.fileShas = previousState.fileShas;
    state.db = previousState.db;
    resetDatabaseTracking();
  }
});

test("manually backed-up workbooks and missing custom files recreate only the absent active files", async () => {
  const previousFetch = globalThis.fetch;
  const previousState = { ...state };
  const { dataKey, keyring } = await createWorkspaceKeyring("test-password");
  keyring.initialized = true;
  const db = emptyDatabase();
  db.customModules = [
    { Module_ID: "existing", Module_Name: "Existing", Columns: ["Name"], Rows: [{ Name: "Keep me" }] },
    { Module_ID: "missing", Module_Name: "Missing", Columns: ["Name"], Rows: [] }
  ];
  const files = new Map([[KEYRING_PATH, {
    content: Buffer.from(JSON.stringify(keyring)).toString("base64"), sha: "vault-sha"
  }]]);
  for (const [domain, schema] of Object.entries(DATABASE_SCHEMAS)) {
    files.set(schema.path, { content: await serializeDatabase(domain, db, dataKey), sha: `${domain}-sha` });
  }
  files.set("backups/manual/data/salary.xlsx", files.get("data/salary.xlsx"));
  files.delete("data/salary.xlsx");
  files.set(customModulePath("existing"), {
    content: await serializeCustomModule(db.customModules[0], dataKey), sha: "existing-custom-sha"
  });
  const originalFiles = new Map(files);
  const writes = [];
  state.githubToken = "test-token";
  state.dataKey = null;
  state.fileShas = {};
  state.db = Object.fromEntries(Object.keys(db).map(store => [store, []]));
  resetDatabaseTracking();
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input);
    const prefix = "/repos/sachithdissanayaka99/FinVault-Budget/contents/";
    assert.ok(url.pathname.startsWith(prefix), "initialization must not archive or replace the Git tree");
    const path = decodeURIComponent(url.pathname.slice(prefix.length));
    const file = files.get(path);
    if ((options.method || "GET") === "GET") {
      return file ? response({ ...file, encoding: "base64" }) : response({}, 404);
    }
    assert.equal(options.method, "PUT");
    assert.equal(file, undefined, "existing files must never be overwritten during sign-in");
    writes.push(path);
    const body = JSON.parse(options.body);
    files.set(path, { content: body.content, sha: `created-${writes.length}` });
    return response({ content: { sha: `created-${writes.length}` } });
  };
  try {
    await initializeWorkspace("test-password");
    assert.deepEqual(writes.sort(), ["data/salary.xlsx", customModulePath("missing")].sort());
    assert.deepEqual(await parseDatabase(files.get("data/salary.xlsx").content, "salary", state.dataKey),
      { salaries: [], allocations: [], monthlyHistory: [] });
    assert.deepEqual(state.db.customModules[0].Rows, [{ Name: "Keep me" }]);
    assert.deepEqual(state.db.customModules[1].Rows, []);
    for (const [path, original] of originalFiles) assert.deepEqual(files.get(path), original);
    writes.length = 0;
    await initializeWorkspace("test-password");
    assert.deepEqual(writes, []);
  } finally {
    globalThis.fetch = previousFetch;
    Object.assign(state, previousState);
    resetDatabaseTracking();
  }
});
