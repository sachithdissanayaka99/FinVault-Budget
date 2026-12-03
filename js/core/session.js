import { decryptText, encryptText } from "./crypto.js";

const SESSION_DURATION_MS = 24 * 60 * 60 * 1000;
let pendingSessionOperation = Promise.resolve();

function queueSessionOperation(action) {
  const operation = pendingSessionOperation.then(action, action);
  pendingSessionOperation = operation;
  return operation;
}

async function sessionStore(mode, action) {
  const database = await new Promise((resolve, reject) => {
    const request = indexedDB.open("finvault-session", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("sessions");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  database.onversionchange = () => database.close();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction("sessions", mode);
      const request = action(transaction.objectStore("sessions"));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error || new Error("Session storage was interrupted."));
      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

function deleteStoredSession() {
  return sessionStore("readwrite", store => store.delete("active"));
}

function clearRememberedSession() {
  return queueSessionOperation(deleteStoredSession);
}

function saveRememberedSession(accessToken, expiresAt = Date.now() + SESSION_DURATION_MS) {
  return queueSessionOperation(async () => {
    const now = Date.now();
    if (!accessToken || !Number.isFinite(expiresAt) || expiresAt <= now || expiresAt > now + SESSION_DURATION_MS) {
      throw new Error("A valid access token and one-day session expiry are required.");
    }
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    const credential = await encryptText(accessToken, key);
    await sessionStore("readwrite", store => store.put({ version: 1, expiresAt, key, credential }, "active"));
    return expiresAt;
  });
}

function loadRememberedSession(now = Date.now()) {
  return queueSessionOperation(async () => {
    const record = await sessionStore("readonly", store => store.get("active"));
    if (!record) return null;
    if (record.version !== 1 || !Number.isFinite(record.expiresAt) ||
        record.expiresAt > now + SESSION_DURATION_MS) {
      await deleteStoredSession();
      throw new Error("The saved session is invalid. Sign in again.");
    }
    if (record.expiresAt <= now) {
      await deleteStoredSession();
      return null;
    }
    try {
      if (!record.key || record.key.extractable || record.key.algorithm.name !== "AES-GCM") {
        throw new Error("Invalid device session key.");
      }
      const accessToken = await decryptText(record.credential, record.key);
      if (!accessToken.trim()) throw new Error("The saved credential is empty.");
      return { accessToken, expiresAt: record.expiresAt };
    } catch (error) {
      await deleteStoredSession();
      throw new Error("The saved session could not be unlocked. Sign in again.", { cause: error });
    }
  });
}

export { SESSION_DURATION_MS, saveRememberedSession, loadRememberedSession, clearRememberedSession };
