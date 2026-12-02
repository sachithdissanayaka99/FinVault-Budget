import { strToBytes, bytesToStr, bytesToBase64, base64ToBytes } from '../core/utils.js';

const PBKDF2_ITERATIONS = 250000;

export function generateSalt(length = 16) {
  const salt = crypto.getRandomValues(new Uint8Array(length));
  return bytesToBase64(salt);
}

export async function generateWorkspaceKey() {
  return crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
}

export async function deriveKEK(password, saltBase64, iterations = PBKDF2_ITERATIONS) {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    strToBytes(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: base64ToBytes(saltBase64),
      iterations,
      hash: 'SHA-256'
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptRawBytes(plainBytes, key) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plainBytes
  );
  return `v1.${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(cipherBuffer))}`;
}

async function decryptRawBytes(packedCipher, key) {
  if (!packedCipher || typeof packedCipher !== 'string') {
    throw new Error('Invalid ciphertext payload.');
  }
  const parts = packedCipher.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') {
    throw new Error('Unsupported ciphertext format.');
  }
  const iv = base64ToBytes(parts[1]);
  const ciphertext = base64ToBytes(parts[2]);
  const plainBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    ciphertext
  );
  return new Uint8Array(plainBuffer);
}

export async function wrapWdk(wdkCryptoKey, kek) {
  const rawWdk = await crypto.subtle.exportKey('raw', wdkCryptoKey);
  return encryptRawBytes(new Uint8Array(rawWdk), kek);
}

export async function unwrapWdk(wrappedWdkBase64, kek) {
  const rawWdkBytes = await decryptRawBytes(wrappedWdkBase64, kek);
  return crypto.subtle.importKey(
    'raw',
    rawWdkBytes,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
}

export async function wrapSecretString(secretText, kek) {
  return encryptRawBytes(strToBytes(secretText), kek);
}

export async function unwrapSecretString(wrappedBase64, kek) {
  const bytes = await decryptRawBytes(wrappedBase64, kek);
  return bytesToStr(bytes);
}

export async function encryptPayload(dataObj, wdk) {
  const jsonBytes = strToBytes(JSON.stringify(dataObj));
  return encryptRawBytes(jsonBytes, wdk);
}

export async function decryptPayload(cipherStr, wdk) {
  const jsonBytes = await decryptRawBytes(cipherStr, wdk);
  return JSON.parse(bytesToStr(jsonBytes));
}
