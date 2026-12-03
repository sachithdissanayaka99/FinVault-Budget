import { esc, nowTimestamp, uid } from "../core/utils.js";
import { commitDatabase, fetchDatabase } from "../db/github-client.js";
import { state } from "../state.js";
import { showToast } from "../ui/toast.js";

let pendingNotesOperation = Promise.resolve();

function queueNotesOperation(action) {
    const operation = pendingNotesOperation.then(action, action);
    pendingNotesOperation = operation;
    return operation;
  }

function updateChatBadge() {
    const badge = document.getElementById("chatCountBadge");
    const count = state.db.chatMessages.length;
    if (count > 0) {
      badge.textContent = count > 99 ? "99+" : String(count);
      badge.classList.remove("hidden");
    } else {
      badge.classList.add("hidden");
    }
  }

async function openChatDrawer() {
    document.getElementById("chatBackdrop").classList.add("open");
    renderChatMessages();
    await refreshChatMessages(true);
  }

function closeChatDrawer() {
    document.getElementById("chatBackdrop").classList.remove("open");
    cancelEditChat();
  }

async function refreshChatMessages(silent = false) {
    return queueNotesOperation(async () => {
      try {
        await fetchDatabase("chat");
        renderChatMessages();
        updateChatBadge();
        if (!silent) showToast("Notes updated");
      } catch (error) {
        showToast(`Unable to refresh notes: ${error.message}`);
      }
    });
  }

function renderChatMessages() {
    const container = document.getElementById("chatMessagesList");
    if (!state.db.chatMessages.length) {
      container.innerHTML = `<div class="empty-state" style="margin:auto;">No notes yet. Save ideas, reminders, or financial references here.</div>`;
      return;
    }

    container.innerHTML = state.db.chatMessages.map(m => {
      return `
        <div class="chat-msg-row theirs">
          <div class="chat-bubble">${esc(m.Message_Text)}</div>
          <div class="chat-meta">
            <span>${esc(m.Timestamp)}${m.Edited === "Yes" ? " (edited)" : ""}</span>
              <button type="button" class="chat-link-btn" onclick="startEditChat('${m.Message_ID}')">Edit</button>
              <button type="button" class="chat-link-btn del" onclick="deleteChatMessage('${m.Message_ID}')">Delete</button>
          </div>
        </div>
      `;
    }).join("");

    container.scrollTop = container.scrollHeight;
  }

function startEditChat(msgId) {
    const msg = state.db.chatMessages.find(m => m.Message_ID === msgId);
    if (!msg) return;
    state.editingMessageId = msgId;
    document.getElementById("chatEditIndicator").classList.remove("hidden");
    const input = document.getElementById("chatInput");
    input.value = msg.Message_Text;
    input.focus();
  }

function cancelEditChat() {
    state.editingMessageId = null;
    document.getElementById("chatEditIndicator").classList.add("hidden");
    document.getElementById("chatInput").value = "";
  }

async function handleChatSubmit(e) {
    e.preventDefault();
    const input = document.getElementById("chatInput");
    const btn = document.getElementById("chatSendBtn");
    const text = input.value.trim();
    if (!text || !state.currentSession) return;

    btn.disabled = true;
    const editingMessageId = state.editingMessageId;
    return queueNotesOperation(async () => {
      const previousNotes = state.db.chatMessages.map(note => ({ ...note }));

      try {
        if (editingMessageId) {
          const target = state.db.chatMessages.find(m => m.Message_ID === editingMessageId);
          if (!target) throw new Error("This note was removed on another device. Copy your text and refresh notes.");
          target.Message_Text = text;
          target.Edited = "Yes";
          await commitDatabase("chat");
          if (input.value.trim() === text && state.editingMessageId === editingMessageId) cancelEditChat();
          renderChatMessages();
          showToast("Note updated");
        } else {
          state.db.chatMessages.push({
            Message_ID: uid("MSG"),
            Sender_Username: state.currentSession.username,
            Sender_Name: state.currentSession.fullName || state.currentSession.username,
            Message_Text: text,
            Timestamp: nowTimestamp(),
            Edited: ""
          });
          await commitDatabase("chat");
          if (input.value.trim() === text && !state.editingMessageId) input.value = "";
          renderChatMessages();
          updateChatBadge();
          showToast("Note saved");
        }
      } catch (err) {
        state.db.chatMessages = previousNotes;
        renderChatMessages();
        updateChatBadge();
        showToast(`Error: ${err.message}`);
      } finally {
        btn.disabled = false;
        input.focus();
      }
    });
  }

async function deleteChatMessage(msgId) {
    if (!confirm("Delete this note?")) return;
    return queueNotesOperation(async () => {
      const previousNotes = state.db.chatMessages.map(note => ({ ...note }));
      try {
        state.db.chatMessages = state.db.chatMessages.filter(m => m.Message_ID !== msgId);
        if (state.editingMessageId === msgId) cancelEditChat();
        renderChatMessages();
        updateChatBadge();
        await commitDatabase("chat");
        showToast("Note deleted");
      } catch (err) {
        state.db.chatMessages = previousNotes;
        renderChatMessages();
        updateChatBadge();
        showToast(`Error: ${err.message}`);
      }
    });
  }

export { updateChatBadge, openChatDrawer, closeChatDrawer, refreshChatMessages, renderChatMessages, startEditChat, cancelEditChat, handleChatSubmit, deleteChatMessage };
