import assert from "node:assert/strict";
import test from "node:test";
import * as XLSX from "xlsx";
import { createWorkspaceKeyring } from "../js/core/crypto.js";
import { parseDatabase, serializeDatabase } from "../js/db/excel-adapter.js";
import { state } from "../js/state.js";
import {
  commitDatabase,
  fetchDatabase,
  getFile,
  putFile,
  resetDatabaseTracking,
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

test("generated record IDs stay unique for rapid additions", () => {
  assert.equal(new Set([uid("ALC"), uid("ALC"), uid("ALC")]).size, 3);
});
