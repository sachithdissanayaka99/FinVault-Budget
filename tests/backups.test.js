import assert from "node:assert/strict";
import test from "node:test";
import { buildBackupDownload, listBackups } from "../js/db/backups.js";
import { state } from "../js/state.js";

test("previous deployment backups remain downloadable without changing repository files", async () => {
  const previousFetch = globalThis.fetch;
  const previousToken = state.githubToken;
  const previousShas = state.fileShas;
  const archive = {
    id: "previous-release", version: "older-deployment", createdAt: "2026-01-01T00:00:00Z",
    files: [
      { path: "data/salary.xlsx", sha: "1".repeat(40) },
      { path: "data/.vault.json", sha: "2".repeat(40) }
    ]
  };
  const content = Buffer.from("original encrypted backup bytes").toString("base64");
  state.githubToken = "test-token";
  state.fileShas = {};
  globalThis.fetch = async (input, options = {}) => {
    assert.equal(options.method || "GET", "GET", "backup downloads must be read-only");
    const url = new URL(input);
    if (url.pathname.endsWith("/contents/backups/index.json")) {
      return Response.json({
        sha: "index-sha", encoding: "base64",
        content: Buffer.from(JSON.stringify({ format: 1, backups: [archive] })).toString("base64")
      });
    }
    assert.ok(archive.files.some(file => url.pathname.endsWith(`/git/blobs/${file.sha}`)));
    return Response.json({ content, encoding: "base64" });
  };
  try {
    assert.deepEqual(await listBackups(), [archive]);
    const bundle = await buildBackupDownload(archive);
    assert.equal(bundle.format, "FinVault encrypted database backup");
    assert.deepEqual(bundle.archive, archive);
    assert.deepEqual(bundle.files, archive.files.map(file => ({ path: file.path, encoding: "base64", content })));
  } finally {
    globalThis.fetch = previousFetch;
    state.githubToken = previousToken;
    state.fileShas = previousShas;
  }
});
