import { state } from "../state.js";
import { serializeDatabase } from "./excel-adapter.js";
import { DEPLOYMENT_PATH, getFile, repositoryJson, setWorkspaceGeneration } from "./github-client.js";
import { DATABASE_SCHEMAS, KEYRING_PATH } from "./schema-registry.js";

const BACKUP_INDEX = "backups/index.json";
const DEPLOYMENT_VERSION = import.meta.env?.VITE_WORKSPACE_VERSION || "";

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

async function prepareDeploymentDatabases(version = DEPLOYMENT_VERSION) {
  if (!version) {
    const marker = await getFile(DEPLOYMENT_PATH);
    setWorkspaceGeneration(marker ? readJson(marker).version : null);
    return;
  }
  if (!/^[a-zA-Z0-9_-]+$/.test(version)) throw new Error("Invalid deployment version.");
  const marker = await getFile(DEPLOYMENT_PATH);
  if (marker && readJson(marker).version === version) {
    setWorkspaceGeneration(version);
    return;
  }

  const repository = await repositoryJson("");
  const branch = encodeURIComponent(repository.default_branch);
  const emptyDatabase = Object.fromEntries(
    Object.values(DATABASE_SCHEMAS).flatMap(schema => schema.sheets.map(({ store }) => [store, []]))
  );
  const freshBlobs = await Promise.all(Object.entries(DATABASE_SCHEMAS).map(async ([domain, schema]) => {
    const content = await serializeDatabase(domain, emptyDatabase, state.dataKey);
    const blob = await repositoryJson("/git/blobs", {
      method: "POST",
      body: JSON.stringify({ content, encoding: "base64" })
    });
    return { path: schema.path, mode: "100644", type: "blob", sha: blob.sha };
  }));

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const head = await repositoryJson(`/git/ref/heads/${branch}`);
    const commit = await repositoryJson(`/git/commits/${head.object.sha}`);
    const tree = await repositoryJson(`/git/trees/${commit.tree.sha}?recursive=1`);
    if (tree.truncated) throw new Error("The repository is too large to safely archive all databases.");
    const existingMarker = await getFile(DEPLOYMENT_PATH, head.object.sha);
    if (existingMarker && readJson(existingMarker).version === version) {
      setWorkspaceGeneration(version);
      return;
    }
    // A changed key must be unlocked again before creating fresh encrypted workbooks.
    const keyFile = await getFile(KEYRING_PATH, head.object.sha);
    if (!keyFile || JSON.stringify(readJson(keyFile)) !== JSON.stringify(state.keyring)) {
      throw new Error("The workspace key changed during deployment setup. Sign in again before continuing.");
    }
    const backups = await listBackups(head.object.sha);
    if (backups.some(backup => backup.version === version)) {
      throw new Error("This older application version cannot reset a newer workspace. Reload the latest application.");
    }
    const createdAt = new Date().toISOString();
    const id = `${createdAt.replace(/[^0-9]/g, "")}-${version}`;
    const files = tree.tree.filter(entry =>
      entry.type === "blob" && (/^data\/[^/]+\.xlsx$/i.test(entry.path) || entry.path === KEYRING_PATH)
    ).map(({ path, sha }) => ({ path, sha }));
    const archive = { id, version, createdAt, sourceCommit: head.object.sha, files };
    const changes = [
      ...files.map(file => ({ path: `backups/${id}/${file.path}`, mode: "100644", type: "blob", sha: file.sha })),
      ...files.filter(file => file.path !== KEYRING_PATH && !freshBlobs.some(blob => blob.path === file.path))
        .map(file => ({ path: file.path, mode: "100644", type: "blob", sha: null })),
      ...freshBlobs,
      {
        path: BACKUP_INDEX, mode: "100644", type: "blob",
        content: JSON.stringify({ format: 1, backups: [archive, ...backups] }, null, 2)
      },
      {
        path: DEPLOYMENT_PATH, mode: "100644", type: "blob",
        content: JSON.stringify({ version, createdAt, backupId: id })
      }
    ];
    const newTree = await repositoryJson("/git/trees", {
      method: "POST",
      body: JSON.stringify({ base_tree: commit.tree.sha, tree: changes })
    });
    const newCommit = await repositoryJson("/git/commits", {
      method: "POST",
      body: JSON.stringify({
        message: `Archive databases and initialize deployment ${version}`,
        tree: newTree.sha,
        parents: [head.object.sha]
      })
    });
    try {
      await repositoryJson(`/git/refs/heads/${branch}`, {
        method: "PATCH",
        body: JSON.stringify({ sha: newCommit.sha, force: false })
      });
      setWorkspaceGeneration(version);
      return;
    } catch (error) {
      if (![409, 422].includes(error.status) || attempt === 2) throw error;
    }
  }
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

export { prepareDeploymentDatabases, listBackups, buildBackupDownload };
