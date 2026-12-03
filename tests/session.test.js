import assert from "node:assert/strict";
import test, { after, beforeEach } from "node:test";
import { IDBFactory } from "fake-indexeddb";
import { clearRememberedSession, loadRememberedSession, saveRememberedSession, SESSION_DURATION_MS } from "../js/core/session.js";

const previousIndexedDB = globalThis.indexedDB;
beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });
after(() => { globalThis.indexedDB = previousIndexedDB; });

async function storedSession(change) {
  const database = await new Promise((resolve, reject) => {
    const request = indexedDB.open("finvault-session", 1);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction("sessions", change ? "readwrite" : "readonly");
      const store = transaction.objectStore("sessions");
      const request = store.get("active");
      request.onsuccess = () => { if (change) store.put(change(request.result), "active"); };
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

test("saved access is encrypted with a non-exportable key and restores without extending its one-day expiry", async () => {
  const start = Date.now();
  const expiresAt = start + SESSION_DURATION_MS;
  await saveRememberedSession("test-secret-token", expiresAt);
  const record = await storedSession();
  assert.ok(!JSON.stringify(record).includes("test-secret-token"));
  assert.equal(record.key.extractable, false);
  await assert.rejects(crypto.subtle.exportKey("raw", record.key));
  assert.deepEqual(await loadRememberedSession(start + 60_000),
    { accessToken: "test-secret-token", expiresAt });
  assert.equal((await storedSession()).expiresAt, expiresAt);
});

test("one-day expiry and explicit logout remove saved credentials", async () => {
  const expiresAt = Date.now() + SESSION_DURATION_MS;
  await saveRememberedSession("test-token", expiresAt);
  assert.equal(await loadRememberedSession(expiresAt), null);
  assert.equal(await storedSession(), undefined);
  await saveRememberedSession("test-token");
  await clearRememberedSession();
  assert.equal(await loadRememberedSession(), null);
});

test("updating access replaces remembered credentials without extending the session", async () => {
  const expiresAt = Date.now() + 60_000;
  await saveRememberedSession("old-test-token", expiresAt);
  await saveRememberedSession("new-test-token", expiresAt);
  assert.deepEqual(await loadRememberedSession(), { accessToken: "new-test-token", expiresAt });
});

test("logout waits for an in-flight session save and cannot leave remembered access behind", async () => {
  const saving = saveRememberedSession("test-token");
  const signingOut = clearRememberedSession();
  await Promise.all([saving, signingOut]);
  assert.equal(await loadRememberedSession(), null);
});

test("tampered remembered credentials are rejected and removed", async () => {
  await saveRememberedSession("test-token");
  await storedSession(record => ({ ...record, credential: { ...record.credential, ciphertext: "AAAA" } }));
  await assert.rejects(loadRememberedSession(), /could not be unlocked/);
  assert.equal(await storedSession(), undefined);
});

test("invalid expiry metadata is rejected and unavailable device storage reports an error", async () => {
  await saveRememberedSession("test-token");
  await storedSession(record => ({ ...record, expiresAt: Infinity }));
  await assert.rejects(loadRememberedSession(), /saved session is invalid/);
  assert.equal(await storedSession(), undefined);
  globalThis.indexedDB = { open() { throw new Error("Device storage is blocked"); } };
  await assert.rejects(saveRememberedSession("test-token"), /storage is blocked/);
});
