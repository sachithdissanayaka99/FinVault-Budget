import { esc } from "../core/utils.js";
import { buildBackupDownload, listBackups } from "../db/backups.js";
import { repositoryJson } from "../db/github-client.js";
import { state } from "../state.js";
import { closeDrawer } from "../ui/drawer.js";
import { openModal } from "../ui/modal.js";
import { showToast } from "../ui/toast.js";

let archives = [];

async function openDatabaseBackups() {
  if (!state.currentSession) return;
  closeDrawer();
  openModal("Database backups", '<p role="status">Loading backups...</p>');
  try {
    archives = await listBackups();
    openModal("Database backups", `
      <p class="workspace-security-note">Each new deployment starts with empty databases after your first sign-in.
      Previous encrypted workbooks and their encrypted key metadata are kept here, without automatic deletion.
      Keep the password used at backup time to unlock an older backup.</p>
      ${archives.length ? archives.map((archive, index) => `
        <div class="card">
          <div class="card-hdr"><h2>${esc(new Date(archive.createdAt).toLocaleString())}</h2></div>
          <p>Workbooks: ${archive.files.filter(file => file.path.endsWith(".xlsx")).length}</p>
          <button class="btn btn-outline btn-xs" onclick="downloadDatabaseBackup(${index}, this)">Download all (JSON)</button>
          <details>
            <summary>Individual files</summary>
            ${archive.files.map((file, fileIndex) => `
              <p><button class="btn btn-outline btn-xs" onclick="downloadDatabaseBackup(${index}, this, ${fileIndex})">
                Download ${esc(file.path.split("/").pop())}
              </button></p>
            `).join("")}
          </details>
        </div>
      `).join("") : '<p>No deployment backups yet. Your first new-version sign-in creates one automatically.</p>'}
    `);
  } catch (error) {
    openModal("Database backups", `<p role="alert">${esc(error.message)}</p>
      <button class="btn btn-outline" onclick="openDatabaseBackups()">Retry</button>`);
  }
}

function saveDownload(content, name, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

async function downloadDatabaseBackup(index, button, fileIndex) {
  if (!state.currentSession) return;
  const archive = archives[index];
  if (!archive) {
    showToast("This backup is no longer listed. Reopen Database backups.");
    return;
  }
  button.disabled = true;
  try {
    if (fileIndex === undefined) {
      const bundle = await buildBackupDownload(archive);
      saveDownload(JSON.stringify(bundle, null, 2), `finvault-backup-${archive.id}.json`, "application/json");
    } else {
      const file = archive.files[fileIndex];
      if (!file) throw new Error("The requested archive file is not listed.");
      const blob = await repositoryJson(`/git/blobs/${file.sha}`);
      if (blob.encoding !== "base64" || typeof blob.content !== "string") {
        throw new Error("GitHub returned an invalid archive file.");
      }
      const bytes = Uint8Array.from(atob(blob.content.replace(/\s/g, "")), character => character.charCodeAt(0));
      saveDownload(bytes, file.path.split("/").pop(), "application/octet-stream");
    }
  } catch (error) {
    showToast(`Backup download failed: ${error.message}`);
  } finally {
    button.disabled = false;
  }
}

export { openDatabaseBackups, downloadDatabaseBackup };
