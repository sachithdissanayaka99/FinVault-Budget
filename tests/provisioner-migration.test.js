import assert from "node:assert/strict";
import test from "node:test";
import * as XLSX from "xlsx";
import { unwrapWorkspaceKey, createWorkspaceKeyring } from "../js/core/crypto.js";
import { parseDatabase, serializeDatabase } from "../js/db/excel-adapter.js";
import { DATABASE_SCHEMAS, KEYRING_PATH } from "../js/db/schema-registry.js";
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
  } finally {
    globalThis.fetch = previousFetch;
    state.githubToken = previousState.githubToken;
    state.dataKey = previousState.dataKey;
    state.keyring = previousState.keyring;
    state.fileShas = previousState.fileShas;
    state.db = previousState.db;
  }
});
