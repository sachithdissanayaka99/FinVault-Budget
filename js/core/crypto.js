async function sha256Hex(text) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
  }

const KDF_ITERATIONS = 310000;

function randomBytes(length) {
  return crypto.getRandomValues(new Uint8Array(length));
}

function toBase64(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function fromBase64(value) {
  return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}

async function deriveWrappingKey(password, salt) {
  const source = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: KDF_ITERATIONS },
    source,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function createWorkspaceKeyring(password) {
  const rawKey = randomBytes(32);
  const dataKey = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", true, ["encrypt", "decrypt"]);
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const wrappingKey = await deriveWrappingKey(password, salt);
  const wrappedKey = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, wrappingKey, rawKey);
  return {
    dataKey,
    keyring: {
      version: 1,
      kdf: "PBKDF2-SHA-256",
      iterations: KDF_ITERATIONS,
      salt: toBase64(salt),
      iv: toBase64(iv),
      wrappedKey: toBase64(new Uint8Array(wrappedKey)),
      initialized: false
    }
  };
}

async function unwrapWorkspaceKey(keyring, password) {
  if (keyring.version !== 1 || keyring.kdf !== "PBKDF2-SHA-256" || keyring.iterations !== KDF_ITERATIONS) {
    throw new Error("Unsupported encryption key format.");
  }
  const salt = fromBase64(keyring.salt);
  const iv = fromBase64(keyring.iv);
  const wrappingKey = await deriveWrappingKey(password, salt);
  const rawKey = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    wrappingKey,
    fromBase64(keyring.wrappedKey)
  );
  return crypto.subtle.importKey("raw", rawKey, "AES-GCM", true, ["encrypt", "decrypt"]);
}

async function rewrapWorkspaceKey(keyring, dataKey, newPassword) {
  const rawKey = await crypto.subtle.exportKey("raw", dataKey);
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const wrappingKey = await deriveWrappingKey(newPassword, salt);
  const wrappedKey = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, wrappingKey, rawKey);
  return {
    ...keyring,
    iterations: KDF_ITERATIONS,
    salt: toBase64(salt),
    iv: toBase64(iv),
    wrappedKey: toBase64(new Uint8Array(wrappedKey))
  };
}

async function encryptText(plaintext, key) {
  const iv = randomBytes(12);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plaintext)
  );
  return { iv: toBase64(iv), ciphertext: toBase64(new Uint8Array(ciphertext)) };
}

async function decryptText(envelope, key) {
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(envelope.iv) },
    key,
    fromBase64(envelope.ciphertext)
  );
  return new TextDecoder().decode(plaintext);
}

export {
  sha256Hex,
  createWorkspaceKeyring,
  unwrapWorkspaceKey,
  rewrapWorkspaceKey,
  encryptText,
  decryptText
};
