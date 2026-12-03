import assert from "node:assert/strict";
import test from "node:test";
import * as XLSX from "xlsx";
import { createWorkspaceKeyring, rewrapWorkspaceKey, unwrapWorkspaceKey } from "../js/core/crypto.js";
import {
  parseCustomModule,
  parseDatabase,
  serializeCustomModule,
  serializeDatabase
} from "../js/db/excel-adapter.js";
import { state } from "../js/state.js";
import { customModulePath } from "../js/db/schema-registry.js";
import {
  commitDatabase,
  fetchDatabase,
  getFile,
  putFile,
  readKeyring,
  writeKeyring,
  resetDatabaseTracking,
  setWorkspaceGeneration,
  validateGitHubAccess
} from "../js/db/github-client.js";
import { uid } from "../js/core/utils.js";

globalThis.XLSX = XLSX;

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

async function setupSalaryConflictScenario(base, latestRemote, alwaysConflict = false) {
  const previousFetch = globalThis.fetch;
  const previousState = {
    githubToken: state.githubToken,
    dataKey: state.dataKey,
    fileShas: state.fileShas,
    db: state.db
  };
  const { dataKey } = await createWorkspaceKeyring("merge-test");
  const path = "/repos/sachithdissanayaka99/FinVault-Budget/contents/data/salary.xlsx";
  const requests = [];
  let latestContent = await serializeDatabase("salary", base, dataKey);
  let latestSha = "base-sha";
  state.githubToken = "github_pat_test-only";
  state.dataKey = dataKey;
  state.fileShas = {};
  state.db = { salaries: [], allocations: [], monthlyHistory: [] };
  resetDatabaseTracking();
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input);
    const method = options.method || "GET";
    if (url.pathname !== path) throw new Error(`Unexpected GitHub request: ${method} ${url}`);
    requests.push({ method, body: options.body ? JSON.parse(options.body) : null });

    if (method === "GET") {
      return jsonResponse({ content: latestContent, encoding: "base64", sha: latestSha });
    }

    if (method !== "PUT") throw new Error(`Unexpected GitHub method: ${method}`);
    const body = JSON.parse(options.body);
    if (alwaysConflict || body.sha !== latestSha) {
      latestSha = `remote-sha-${requests.length}`;
      return jsonResponse({ message: "sha does not match" }, 409);
    }
    latestContent = body.content;
    latestSha = `saved-sha-${requests.length}`;
    return jsonResponse({ content: { sha: latestSha } });
  };

  await fetchDatabase("salary");
  latestContent = await serializeDatabase("salary", latestRemote, dataKey);
  latestSha = "remote-sha";

  return {
    requests,
    dataKey,
    cleanup() {
      globalThis.fetch = previousFetch;
      state.githubToken = previousState.githubToken;
      state.dataKey = previousState.dataKey;
      state.fileShas = previousState.fileShas;
      state.db = previousState.db;
      resetDatabaseTracking();
    },
    getLatestDatabase() {
      return parseDatabase(latestContent, "salary", dataKey);
    }
  };
}

test("GitHub Contents API uses the in-memory token for repository reads and writes", async () => {
  const previousFetch = globalThis.fetch;
  const previousToken = state.githubToken;
  const previousShas = state.fileShas;
  const requests = [];
  state.githubToken = "github_pat_test-only";
  state.fileShas = {};
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input);
    const method = options.method || "GET";
    const headers = new Headers(options.headers);
    requests.push({ url, method, headers, body: options.body });

    if (url.pathname === "/repos/sachithdissanayaka99/FinVault-Budget") {
      return jsonResponse({ full_name: "sachithdissanayaka99/FinVault-Budget" });
    }
    if (url.pathname === "/repos/sachithdissanayaka99/FinVault-Budget/contents/data/users.xlsx" && method === "GET") {
      return jsonResponse({ content: "ZW5jcnlwdGVk", encoding: "base64", sha: "old-sha" });
    }
    if (url.pathname === "/repos/sachithdissanayaka99/FinVault-Budget/contents/data/users.xlsx" && method === "PUT") {
      return jsonResponse({ content: { sha: "new-sha" } });
    }
    throw new Error(`Unexpected GitHub request: ${method} ${url}`);
  };

  try {
    await validateGitHubAccess();
    assert.deepEqual(await getFile("data/users.xlsx"), { content: "ZW5jcnlwdGVk", sha: "old-sha" });
    await putFile("data/users.xlsx", "encrypted-content", "Update encrypted users database");

    assert.equal(requests.length, 3);
    for (const request of requests) {
      assert.equal(request.url.origin, "https://api.github.com");
      assert.equal(request.headers.get("Authorization"), "Bearer github_pat_test-only");
      assert.equal(request.headers.get("X-GitHub-Api-Version"), "2022-11-28");
    }
    assert.deepEqual(JSON.parse(requests[2].body), {
      message: "Update encrypted users database",
      content: "encrypted-content",
      sha: "old-sha"
    });
    assert.equal(state.fileShas["data/users.xlsx"], "new-sha");
  } finally {
    globalThis.fetch = previousFetch;
    state.githubToken = previousToken;
    state.fileShas = previousShas;
  }
});

test("GitHub rejects invalid access tokens with a clear sign-in error", async () => {
  const previousFetch = globalThis.fetch;
  const previousToken = state.githubToken;
  state.githubToken = "invalid-token";
  globalThis.fetch = async () => jsonResponse({ message: "Bad credentials" }, 401);

  try {
    await assert.rejects(validateGitHubAccess(), /invalid or expired/);
  } finally {
    globalThis.fetch = previousFetch;
    state.githubToken = previousToken;
  }
});

test("key rotation uses the replacement for every GitHub request even after the old token is revoked", async () => {
  const previous = { fetch: globalThis.fetch, token: state.githubToken, shas: state.fileShas, keyring: state.keyring };
  const { keyring, dataKey } = await createWorkspaceKeyring("old-test-token");
  let stored = keyring;
  const requests = [];
  state.githubToken = "old-test-token";
  state.fileShas = {};
  globalThis.fetch = async (input, options) => {
    const token = new Headers(options.headers).get("Authorization");
    requests.push(token);
    if (token !== "Bearer new-test-token") return jsonResponse({ message: "Bad credentials" }, 401);
    if (new URL(input).pathname.endsWith("/FinVault-Budget")) return jsonResponse({});
    if (options.method === "PUT") {
      const body = JSON.parse(options.body);
      assert.equal(body.sha, "original-key-sha");
      stored = JSON.parse(atob(body.content));
      return jsonResponse({ content: { sha: "new-key-sha" } });
    }
    return jsonResponse({ content: btoa(JSON.stringify(stored)), encoding: "base64", sha: "original-key-sha" });
  };
  try {
    await validateGitHubAccess("new-test-token");
    const latest = await readKeyring("new-test-token");
    const unlocked = await unwrapWorkspaceKey(latest, "old-test-token");
    const next = await rewrapWorkspaceKey(latest, unlocked, "new-test-token");
    await writeKeyring(next, "new-test-token");
    const restored = await unwrapWorkspaceKey(stored, "new-test-token");
    assert.deepEqual(await crypto.subtle.exportKey("raw", restored), await crypto.subtle.exportKey("raw", dataKey));
    assert.equal(state.githubToken, "old-test-token");
    assert.deepEqual(requests, Array(3).fill("Bearer new-test-token"));
  } finally {
    globalThis.fetch = previous.fetch;
    state.githubToken = previous.token;
    state.fileShas = previous.shas;
    state.keyring = previous.keyring;
  }
});

test("a replacement without write permission does not change the active token or workspace key", async () => {
  const previous = { fetch: globalThis.fetch, token: state.githubToken, shas: state.fileShas, keyring: state.keyring };
  const original = { version: 1, wrappedKey: "unchanged" };
  state.githubToken = "working-test-token";
  state.fileShas = { "data/.vault.json": "original-sha" };
  state.keyring = original;
  globalThis.fetch = async (input, options) => {
    assert.equal(new Headers(options.headers).get("Authorization"), "Bearer read-only-test-token");
    return jsonResponse({ message: "Resource not accessible by personal access token" }, 403);
  };
  try {
    await assert.rejects(writeKeyring({ ...original, wrappedKey: "replacement" }, "read-only-test-token"), /permission/);
    assert.equal(state.githubToken, "working-test-token");
    assert.equal(state.keyring, original);
    assert.equal(state.fileShas["data/.vault.json"], "original-sha");
  } finally {
    globalThis.fetch = previous.fetch;
    state.githubToken = previous.token;
    state.fileShas = previous.shas;
    state.keyring = previous.keyring;
  }
});

test("rapid salary saves serialize against the latest GitHub file SHA and retain both entries", async () => {
  const previousFetch = globalThis.fetch;
  const previousState = {
    githubToken: state.githubToken,
    dataKey: state.dataKey,
    fileShas: state.fileShas,
    db: state.db
  };
  const { dataKey } = await createWorkspaceKeyring("queue-test");
  let releaseFirstWrite;
  let startedFirstWrite;
  const firstWriteStarted = new Promise(resolve => { startedFirstWrite = resolve; });
  const firstWriteGate = new Promise(resolve => { releaseFirstWrite = resolve; });
  let requestCount = 0;
  let latestContent = "";
  let latestSha = "starting-sha";
  state.githubToken = "github_pat_test-only";
  state.dataKey = dataKey;
  state.fileShas = { "data/salary.xlsx": latestSha };
  state.db = {
    users: [],
    salaries: [{ ID: "first", Month: "2026-01", Source_Name: "First income", Amount: 100, Date: "2026-01-01", Notes: "" }],
    allocations: [],
    monthlyHistory: []
  };
  globalThis.fetch = async (input, options = {}) => {
    assert.equal(options.method, "PUT");
    const body = JSON.parse(options.body);
    requestCount += 1;
    if (requestCount === 1) {
      assert.equal(body.sha, "starting-sha");
      startedFirstWrite();
      await firstWriteGate;
    } else {
      assert.equal(body.sha, "saved-sha-1");
    }
    latestContent = body.content;
    latestSha = `saved-sha-${requestCount}`;
    return jsonResponse({ content: { sha: latestSha } });
  };

  try {
    const firstSave = commitDatabase("salary");
    await firstWriteStarted;
    state.db.salaries.push({
      ID: "second",
      Month: "2026-01",
      Source_Name: "Second income",
      Amount: 200,
      Date: "2026-01-02",
      Notes: ""
    });
    const secondSave = commitDatabase("salary");
    releaseFirstWrite();
    await Promise.all([firstSave, secondSave]);

    assert.equal(requestCount, 2);
    assert.equal(state.fileShas["data/salary.xlsx"], "saved-sha-2");
    assert.deepEqual(await parseDatabase(latestContent, "salary", dataKey), {
      salaries: state.db.salaries,
      allocations: [],
      monthlyHistory: []
    });
  } finally {
    globalThis.fetch = previousFetch;
    state.githubToken = previousState.githubToken;
    state.dataKey = previousState.dataKey;
    state.fileShas = previousState.fileShas;
    state.db = previousState.db;
  }
});

test("stale salary saves merge independent local and remote field edits", async () => {
  const base = {
    salaries: [{ ID: "income", Source_Name: "Salary", Amount: 100, Notes: "base" }],
    allocations: [],
    monthlyHistory: []
  };
  const remote = {
    salaries: [{ ID: "income", Source_Name: "Salary", Amount: 125, Notes: "base" }],
    allocations: [],
    monthlyHistory: []
  };
  const scenario = await setupSalaryConflictScenario(base, remote);

  try {
    state.db.salaries[0].Notes = "local note";
    await commitDatabase("salary");

    const saved = await scenario.getLatestDatabase();
    assert.deepEqual(saved.salaries[0], {
      ID: "income",
      Source_Name: "Salary",
      Amount: 125,
      Notes: "local note"
    });
    assert.equal(scenario.requests.filter(request => request.method === "PUT").length, 2);
    assert.equal(scenario.requests[3].body.sha, "remote-sha-2");
  } finally {
    scenario.cleanup();
  }
});

test("conflicting salary field edits are preserved locally and block subsequent saves", async () => {
  const base = {
    salaries: [{ ID: "income", Source_Name: "Salary", Amount: 100 }],
    allocations: [],
    monthlyHistory: []
  };
  const remote = {
    salaries: [{ ID: "income", Source_Name: "Salary", Amount: 125 }],
    allocations: [],
    monthlyHistory: []
  };
  const scenario = await setupSalaryConflictScenario(base, remote);

  try {
    state.db.salaries[0].Amount = 110;
    await assert.rejects(commitDatabase("salary"), /Conflicting edits to record income.*Amount/);
    assert.equal(state.db.salaries[0].Amount, 110);
    assert.equal(scenario.requests.filter(request => request.method === "PUT").length, 1);
    await assert.rejects(commitDatabase("salary"), /could not be merged/);
    assert.equal(scenario.requests.filter(request => request.method === "PUT").length, 1);
  } finally {
    scenario.cleanup();
  }
});

test("salary saves stop after repeated GitHub SHA conflicts", async () => {
  const base = {
    salaries: [{ ID: "income", Source_Name: "Salary", Amount: 100 }],
    allocations: [],
    monthlyHistory: []
  };
  const scenario = await setupSalaryConflictScenario(base, base, true);

  try {
    state.db.salaries[0].Amount = 110;
    await assert.rejects(commitDatabase("salary"), /keeps changing on GitHub/);
    assert.equal(scenario.requests.filter(request => request.method === "PUT").length, 3);
    assert.equal(scenario.requests.filter(request => request.method === "GET").length, 3);
  } finally {
    scenario.cleanup();
  }
});

test("a salary workbook deleted after login is recreated with the current local records", async () => {
  const previousFetch = globalThis.fetch;
  const previousState = { githubToken: state.githubToken, dataKey: state.dataKey, fileShas: state.fileShas, db: state.db };
  const { dataKey } = await createWorkspaceKeyring("deleted-file-test");
  const base = { salaries: [{ ID: "income", Amount: 100 }], allocations: [], monthlyHistory: [] };
  let content = await serializeDatabase("salary", base, dataKey);
  let exists = true;
  const writes = [];
  resetDatabaseTracking();
  state.githubToken = "test-token";
  state.dataKey = dataKey;
  state.fileShas = {};
  state.db = {};
  globalThis.fetch = async (input, options = {}) => {
    if ((options.method || "GET") === "GET") {
      return exists ? jsonResponse({ content, sha: "original", encoding: "base64" })
        : jsonResponse({ message: "Not Found" }, 404);
    }
    const body = JSON.parse(options.body);
    writes.push(body);
    if (body.sha) return jsonResponse({ message: "File no longer exists" }, 409);
    exists = true;
    content = body.content;
    return jsonResponse({ content: { sha: "recreated" } });
  };
  try {
    await fetchDatabase("salary");
    exists = false;
    state.db.salaries[0].Amount = 200;
    await commitDatabase("salary");
    assert.equal(writes.length, 2);
    assert.equal(writes[1].sha, undefined);
    assert.deepEqual(await parseDatabase(content, "salary", dataKey), state.db);
    assert.equal(state.fileShas["data/salary.xlsx"], "recreated");
  } finally {
    globalThis.fetch = previousFetch;
    Object.assign(state, previousState);
    resetDatabaseTracking();
  }
});

test("a session from before a deployment reset cannot save into the fresh workspace", async () => {
  const previousFetch = globalThis.fetch;
  const previousState = { githubToken: state.githubToken, fileShas: state.fileShas };
  resetDatabaseTracking();
  state.githubToken = "test-token";
  state.fileShas = {};
  setWorkspaceGeneration("old-version");
  const requests = [];
  globalThis.fetch = async (input, options = {}) => {
    requests.push(options.method || "GET");
    assert.ok(new URL(input).pathname.endsWith("/data/.deployment.json"));
    return jsonResponse({
      content: Buffer.from(JSON.stringify({ version: "new-version" })).toString("base64"),
      sha: "marker", encoding: "base64"
    });
  };
  try {
    await assert.rejects(commitDatabase("salary"), error => error.code === "WORKSPACE_REPLACED");
    assert.deepEqual(requests, ["GET"]);
  } finally {
    globalThis.fetch = previousFetch;
    Object.assign(state, previousState);
    resetDatabaseTracking();
  }
});

test("a deployment change during a failed save prevents recreating the old workbook", async () => {
  const previousFetch = globalThis.fetch;
  const previousState = { githubToken: state.githubToken, dataKey: state.dataKey, fileShas: state.fileShas, db: state.db };
  const { dataKey } = await createWorkspaceKeyring("deployment-race-test");
  state.githubToken = "test-token";
  state.dataKey = dataKey;
  state.fileShas = { "data/salary.xlsx": "old-sha" };
  state.db = { salaries: [{ ID: "old-record", Amount: 100 }], allocations: [], monthlyHistory: [] };
  resetDatabaseTracking();
  setWorkspaceGeneration("old-version");
  let writeCount = 0;
  globalThis.fetch = async (input, options = {}) => {
    if (new URL(input).pathname.endsWith("/data/.deployment.json")) {
      return jsonResponse({
        content: Buffer.from(JSON.stringify({ version: writeCount ? "new-version" : "old-version" })).toString("base64"),
        sha: "marker", encoding: "base64"
      });
    }
    assert.equal(options.method, "PUT", "old session should not read/recreate archived workbooks");
    writeCount += 1;
    return jsonResponse({ message: "sha does not match" }, 409);
  };
  try {
    await assert.rejects(commitDatabase("salary"), error => error.code === "WORKSPACE_REPLACED");
    assert.equal(writeCount, 1);
  } finally {
    globalThis.fetch = previousFetch;
    Object.assign(state, previousState);
    resetDatabaseTracking();
  }
});

test("custom-module conflicts merge remote definitions with local workbook changes", async () => {
  const previousFetch = globalThis.fetch;
  const previousState = {
    githubToken: state.githubToken,
    dataKey: state.dataKey,
    fileShas: state.fileShas,
    db: state.db
  };
  const { dataKey } = await createWorkspaceKeyring("custom-module-merge-test");
  const modulePath = customModulePath("module-1");
  const paths = {
    parent: "/repos/sachithdissanayaka99/FinVault-Budget/contents/data/custom_modules.xlsx",
    module: `/repos/sachithdissanayaka99/FinVault-Budget/contents/${modulePath}`
  };
  const baseModule = {
    Module_ID: "module-1",
    Module_Name: "Assets",
    Columns: ["Item"],
    Rows: [{ Item: "base" }]
  };
  const remoteModule = { ...baseModule, Module_Name: "Remote Assets", Rows: [] };
  let parentContent = await serializeDatabase("customModules", { customModules: [baseModule] }, dataKey);
  let parentSha = "parent-base";
  let moduleContent = await serializeCustomModule(baseModule, dataKey);
  let moduleSha = "module-base";
  const requests = [];
  state.githubToken = "github_pat_test-only";
  state.dataKey = dataKey;
  state.fileShas = {};
  state.db = { customModules: [] };
  resetDatabaseTracking();
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input);
    const method = options.method || "GET";
    const body = options.body ? JSON.parse(options.body) : null;
    requests.push({ path: url.pathname, method, body });

    if (url.pathname === paths.parent) {
      if (method === "GET") {
        return jsonResponse({ content: parentContent, encoding: "base64", sha: parentSha });
      }
      if (method === "PUT") {
        if (body.sha !== parentSha) return jsonResponse({ message: "sha does not match" }, 409);
        parentContent = body.content;
        parentSha = "parent-saved";
        return jsonResponse({ content: { sha: parentSha } });
      }
    }

    if (url.pathname === paths.module) {
      if (method === "GET") {
        return jsonResponse({ content: moduleContent, encoding: "base64", sha: moduleSha });
      }
      if (method === "PUT") {
        if (body.sha !== moduleSha) return jsonResponse({ message: "sha does not match" }, 409);
        moduleContent = body.content;
        moduleSha = "module-saved";
        return jsonResponse({ content: { sha: moduleSha } });
      }
    }
    throw new Error(`Unexpected GitHub request: ${method} ${url}`);
  };

  try {
    await fetchDatabase("customModules");
    state.db.customModules[0].Rows.push({ Item: "local" });
    parentContent = await serializeDatabase("customModules", { customModules: [remoteModule] }, dataKey);
    parentSha = "parent-remote";

    await commitDatabase("customModules");

    const savedParent = await parseDatabase(parentContent, "customModules", dataKey);
    const savedRows = await parseCustomModule(moduleContent, baseModule, dataKey);
    assert.equal(savedParent[0].Module_Name, "Remote Assets");
    assert.deepEqual(savedRows, [{ Item: "base" }, { Item: "local" }]);
    assert.equal(requests.filter(request => request.path === paths.parent && request.method === "PUT").length, 2);
    assert.equal(requests.filter(request => request.path === paths.module && request.method === "PUT").length, 1);
  } finally {
    globalThis.fetch = previousFetch;
    state.githubToken = previousState.githubToken;
    state.dataKey = previousState.dataKey;
    state.fileShas = previousState.fileShas;
    state.db = previousState.db;
    resetDatabaseTracking();
  }
});

test("generated record IDs stay unique for rapid additions", () => {
  assert.equal(new Set([uid("ALC"), uid("ALC"), uid("ALC")]).size, 3);
});
