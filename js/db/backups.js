import { getFile, repositoryJson } from "./github-client.js";

const BACKUP_INDEX = "backups/index.json";

function readJson(file) {
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(file.content), character => character.charCodeAt(0))));
}

async function listBackups(ref) {
  const file = await getFile(BACKUP_INDEX, ref);
  if (!file) return [];
  const index = readJson(file);
  if (index.format !== 1 || !Array.isArray(index.backups)) {
    throw new Error("The database backup index is invalid.");
  }
  for (const backup of index.backups) {
    if (!/^[a-zA-Z0-9_-]+$/.test(backup.id) || !Array.isArray(backup.files) ||
        backup.files.some(file => !/^data\/[^/]+$/.test(file.path) || !/^[a-f0-9]{40}$/.test(file.sha))) {
      throw new Error("The database backup index contains an invalid archive.");
    }
  }
  return index.backups;
}

async function buildBackupDownload(backup) {
  const files = await Promise.all(backup.files.map(async file => {
    const blob = await repositoryJson(`/git/blobs/${file.sha}`);
    if (blob.encoding !== "base64" || typeof blob.content !== "string") {
      throw new Error(`Unable to download archived ${file.path}.`);
    }
    return { path: file.path, encoding: "base64", content: blob.content.replace(/\s/g, "") };
  }));
  return { format: "FinVault encrypted database backup", version: 1, archive: backup, files };
}

export { listBackups, buildBackupDownload };
