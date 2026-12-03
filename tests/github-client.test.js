import assert from "node:assert/strict";
import test from "node:test";
import { state } from "../js/state.js";
import { getFile, putFile, validateGitHubAccess } from "../js/db/github-client.js";

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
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
