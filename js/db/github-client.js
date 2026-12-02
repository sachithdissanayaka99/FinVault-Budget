import { state } from '../state.js';
import { bytesToBase64, base64ToBytes } from '../core/utils.js';

const API_BASE = 'https://api.github.com';

function buildHeaders(pat) {
  return {
    Authorization: `Bearer ${pat}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'X-GitHub-Api-Version': '2022-11-28'
  };
}

function getRepoCoords(overrides = {}) {
  const owner = overrides.owner || state.session.owner;
  const repo = overrides.repo || state.session.repo;
  const pat = overrides.pat || state.session.pat;
  const branch = overrides.branch || state.session.branch || 'main';
  if (!owner || !repo || !pat) {
    throw new Error('Missing GitHub repository credentials in session.');
  }
  return { owner, repo, pat, branch };
}

export async function verifyRepoAccess({ owner, repo, pat }) {
  const res = await fetch(`${API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, {
    headers: buildHeaders(pat),
    cache: 'no-store'
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || `Repository access failed (${res.status}).`);
  }
  return res.json();
}

export async function getFile(path, overrides = {}) {
  const { owner, repo, pat, branch } = getRepoCoords(overrides);
  const url = `${API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${path}?ref=${encodeURIComponent(branch)}&_t=${Date.now()}`;

  const res = await fetch(url, {
    headers: buildHeaders(pat),
    cache: 'no-store'
  });

  if (res.status === 404) {
    return { exists: false, sha: null, bytes: null };
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || `Failed to read ${path} (${res.status}).`);
  }

  const data = await res.json();
  const cleanB64 = (data.content || '').replace(/\n/g, '');
  return {
    exists: true,
    sha: data.sha,
    bytes: base64ToBytes(cleanB64)
  };
}

export async function putFile(path, bytes, message, sha = null, overrides = {}) {
  const { owner, repo, pat, branch } = getRepoCoords(overrides);
  const url = `${API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${path}`;

  const payload = {
    message,
    content: bytesToBase64(bytes),
    branch
  };
  if (sha) {
    payload.sha = sha;
  }

  let res = await fetch(url, {
    method: 'PUT',
    headers: buildHeaders(pat),
    body: JSON.stringify(payload)
  });

  // Auto-resolve SHA conflict once if another commit occurred
  if (res.status === 409) {
    const latest = await getFile(path, overrides);
    if (latest.exists && latest.sha) {
      payload.sha = latest.sha;
      res = await fetch(url, {
        method: 'PUT',
        headers: buildHeaders(pat),
        body: JSON.stringify(payload)
      });
    }
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || `Failed to commit ${path} (${res.status}).`);
  }

  const result = await res.json();
  return result.content?.sha || null;
}

export async function listDataDirectory(overrides = {}) {
  const { owner, repo, pat, branch } = getRepoCoords(overrides);
  const url = `${API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/data?ref=${encodeURIComponent(branch)}&_t=${Date.now()}`;

  const res = await fetch(url, {
    headers: buildHeaders(pat),
    cache: 'no-store'
  });

  if (res.status === 404) return [];
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || `Failed to list data/ directory (${res.status}).`);
  }

  const items = await res.json();
  return Array.isArray(items) ? items : [];
}

export async function deleteFile(path, sha, message, overrides = {}) {
  const { owner, repo, pat, branch } = getRepoCoords(overrides);
  const url = `${API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${path}`;

  const res = await fetch(url, {
    method: 'DELETE',
    headers: buildHeaders(pat),
    body: JSON.stringify({ message, sha, branch })
  });

  if (!res.ok && res.status !== 404) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || `Failed to delete ${path} (${res.status}).`);
  }
}
