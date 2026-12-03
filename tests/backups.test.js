import assert from "node:assert/strict";
import test from "node:test";
import * as XLSX from "xlsx";
import { createWorkspaceKeyring } from "../js/core/crypto.js";
import { buildBackupDownload, listBackups, prepareDeploymentDatabases } from "../js/db/backups.js";
import { parseDatabase, serializeDatabase } from "../js/db/excel-adapter.js";
import { DEPLOYMENT_PATH, resetDatabaseTracking } from "../js/db/github-client.js";
import { DATABASE_SCHEMAS, KEYRING_PATH } from "../js/db/schema-registry.js";
import { state } from "../js/state.js";

globalThis.XLSX = XLSX;

function response(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

async function archiveFixture({ concurrentUpdate = false, rejectUpdates = false } = {}) {
  const previousFetch = globalThis.fetch;
  const previousState = { ...state };
  const { dataKey, keyring } = await createWorkspaceKeyring("backup-password");
  keyring.initialized = true;
  const blobs = new Map();
  const commits = new Map();
  const trees = new Map();
  const requests = [];
  let counter = 0;
  const sha = () => (++counter).toString(16).padStart(40, "0");
  const storeBlob = content => {
    const id = sha();
    blobs.set(id, content);
    return id;
  };
  const initial = new Map([
    [KEYRING_PATH, storeBlob(Buffer.from(JSON.stringify(keyring)).toString("base64"))],
    ["data/custom_legacy.xlsx", storeBlob(Buffer.from("custom encrypted bytes").toString("base64"))],
    ["data/.gitkeep", storeBlob("")],
    ["README.md", storeBlob(Buffer.from("keep source files unchanged").toString("base64"))]
  ]);
  const salaries = { salaries: [{ ID: "salary-1", Amount: 100 }], allocations: [], monthlyHistory: [] };
  initial.set("data/salary.xlsx", storeBlob(await serializeDatabase("salary", salaries, dataKey)));
  const initialTree = sha();
  trees.set(initialTree, initial);
  let head = sha();
  commits.set(head, { tree: { sha: initialTree } });
  let updates = 0;
  let concurrentSalarySha;
  const prefix = "/repos/sachithdissanayaka99/FinVault-Budget";
  state.githubToken = "test-token";
  state.dataKey = dataKey;
  state.keyring = keyring;
  state.fileShas = {};
  resetDatabaseTracking();
  const activeTree = () => trees.get(commits.get(head).tree.sha);
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input);
    const path = url.pathname.slice(prefix.length);
    const method = options.method || "GET";
    const body = options.body ? JSON.parse(options.body) : null;
    requests.push({ path, method, body });
    if (path === "" && method === "GET") return response({ default_branch: "main" });
    if (path.startsWith("/contents/") && method === "GET") {
      const ref = url.searchParams.get("ref") || head;
      const fileSha = trees.get(commits.get(ref).tree.sha).get(decodeURIComponent(path.slice("/contents/".length)));
      return fileSha ? response({ sha: fileSha, content: blobs.get(fileSha), encoding: "base64" })
        : response({ message: "Not Found" }, 404);
    }
    if (path === "/git/ref/heads/main") return response({ object: { sha: head } });
    if (path.startsWith("/git/commits/") && method === "GET") {
      return response(commits.get(path.split("/").pop()));
    }
    if (path.startsWith("/git/trees/") && method === "GET") {
      const entries = trees.get(path.split("/").pop());
      return response({ truncated: false, tree: [...entries].map(([path, sha]) => ({ path, sha, type: "blob", mode: "100644" })) });
    }
    if (path === "/git/blobs" && method === "POST") return response({ sha: storeBlob(body.content) });
    if (path.startsWith("/git/blobs/") && method === "GET") {
      return response({ content: blobs.get(path.split("/").pop()), encoding: "base64" });
    }
    if (path === "/git/trees" && method === "POST") {
      const next = new Map(trees.get(body.base_tree));
      for (const entry of body.tree) {
        if (entry.sha === null) next.delete(entry.path);
        else next.set(entry.path, entry.sha || storeBlob(Buffer.from(entry.content).toString("base64")));
      }
      const id = sha();
      trees.set(id, next);
      return response({ sha: id });
    }
    if (path === "/git/commits" && method === "POST") {
      const id = sha();
      commits.set(id, { tree: { sha: body.tree }, parents: body.parents });
      return response({ sha: id });
    }
    if (path === "/git/refs/heads/main" && method === "PATCH") {
      assert.equal(body.force, false);
      updates += 1;
      if (rejectUpdates) return response({ message: "Branch protected" }, 403);
      if (concurrentUpdate && updates === 1) {
        const changed = new Map(activeTree());
        concurrentSalarySha = storeBlob(await serializeDatabase("salary", {
          ...salaries, salaries: [{ ID: "salary-1", Amount: 250 }]
        }, dataKey));
        changed.set("data/salary.xlsx", concurrentSalarySha);
        const treeId = sha();
        trees.set(treeId, changed);
        head = sha();
        commits.set(head, { tree: { sha: treeId } });
        return response({ message: "Not a fast forward" }, 422);
      }
      if (commits.get(body.sha).parents[0] !== head) return response({ message: "Conflict" }, 409);
      head = body.sha;
      return response({ object: { sha: head } });
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  };
  return {
    dataKey, initial, requests, activeTree, blobs,
    get concurrentSalarySha() { return concurrentSalarySha; },
    get updates() { return updates; },
    cleanup() {
      globalThis.fetch = previousFetch;
      Object.assign(state, previousState);
      resetDatabaseTracking();
    }
  };
}

test("deployment reset archives all workbooks and key atomically and creates every fresh database once", async () => {
  const fixture = await archiveFixture();
  try {
    await prepareDeploymentDatabases("release-1");
    const backups = await listBackups();
    assert.equal(backups.length, 1);
    const archive = backups[0];
    for (const path of [KEYRING_PATH, "data/salary.xlsx", "data/custom_legacy.xlsx"]) {
      assert.equal(fixture.activeTree().get(`backups/${archive.id}/${path}`), fixture.initial.get(path));
    }
    assert.equal(fixture.activeTree().get(KEYRING_PATH), fixture.initial.get(KEYRING_PATH));
    assert.equal(fixture.activeTree().get("README.md"), fixture.initial.get("README.md"));
    assert.ok(!fixture.activeTree().has("data/custom_legacy.xlsx"));
    for (const [domain, schema] of Object.entries(DATABASE_SCHEMAS)) {
      const records = await parseDatabase(fixture.blobs.get(fixture.activeTree().get(schema.path)), domain, fixture.dataKey);
      assert.deepEqual(records, domain === "customModules" ? []
        : Object.fromEntries(schema.sheets.map(({ store }) => [store, []])));
    }
    const marker = JSON.parse(Buffer.from(fixture.blobs.get(fixture.activeTree().get(DEPLOYMENT_PATH)), "base64"));
    assert.equal(marker.version, "release-1");
    assert.equal(fixture.updates, 1);
    await prepareDeploymentDatabases("release-1");
    assert.equal(fixture.updates, 1, "same deployment must not reset again");
    const bundle = await buildBackupDownload(archive);
    assert.equal(bundle.format, "FinVault encrypted database backup");
    for (const file of bundle.files) {
      assert.equal(file.content, fixture.blobs.get(fixture.initial.get(file.path)));
    }
    await prepareDeploymentDatabases("release-2");
    assert.equal((await listBackups()).length, 2, "subsequent releases must retain older archives");
    await assert.rejects(prepareDeploymentDatabases("release-1"), /older application version/);
    assert.equal(fixture.updates, 2, "an older application must not reset a newer workspace");
  } finally {
    fixture.cleanup();
  }
});

test("archive retries a concurrent write and backs up the latest workbook, not a stale copy", async () => {
  const fixture = await archiveFixture({ concurrentUpdate: true });
  try {
    await prepareDeploymentDatabases("release-1");
    const [backup] = await listBackups();
    assert.equal(fixture.updates, 2);
    assert.equal(backup.files.find(file => file.path === "data/salary.xlsx").sha, fixture.concurrentSalarySha);
    assert.equal(fixture.activeTree().get(`backups/${backup.id}/data/salary.xlsx`), fixture.concurrentSalarySha);
  } finally {
    fixture.cleanup();
  }
});

test("failed archive publication leaves active databases and key untouched", async () => {
  const fixture = await archiveFixture({ rejectUpdates: true });
  try {
    await assert.rejects(prepareDeploymentDatabases("release-1"), /denied access/);
    assert.deepEqual(fixture.activeTree(), fixture.initial);
    assert.ok(!fixture.activeTree().has(DEPLOYMENT_PATH));
  } finally {
    fixture.cleanup();
  }
});
