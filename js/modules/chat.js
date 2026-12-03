import { esc, nowTimestamp, uid } from "../core/utils.js";
import { commitDatabase, fetchDatabase } from "../db/github-client.js";
import { state } from "../state.js";
import { showToast } from "../ui/toast.js";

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
    try {
      await fetchDatabase("chat");
      renderChatMessages();
      updateChatBadge();
      if (!silent) showToast("Messages updated");
    } catch (_) {
      if (!silent) showToast("Unable to refresh messages");
    }
  }

function renderChatMessages() {
    const container = document.getElementById("chatMessagesList");
    if (!state.db.chatMessages.length) {
      container.innerHTML = `<div class="empty-state" style="margin:auto;">No messages yet. Start a conversation with your team.</div>`;
      return;
    }

    const myUser = String(state.currentSession?.username || "").toLowerCase();

    container.innerHTML = state.db.chatMessages.map(m => {
      const isMine = String(m.Sender_Username || "").toLowerCase() === myUser;
      const senderDisplay = isMine
        ? `You (${esc(m.Sender_Username)})`
        : `${esc(m.Sender_Name || m.Sender_Username)} (@${esc(m.Sender_Username)})`;

      return `
        <div class="chat-msg-row ${isMine ? "mine" : "theirs"}">
          <div class="chat-sender">${senderDisplay}</div>
          <div class="chat-bubble">${esc(m.Message_Text)}</div>
          <div class="chat-meta">
            <span>${esc(m.Timestamp)}${m.Edited === "Yes" ? " (edited)" : ""}</span>
            ${isMine ? `
              <button type="button" class="chat-link-btn" onclick="startEditChat('${m.Message_ID}')">Edit</button>
              <button type="button" class="chat-link-btn del" onclick="deleteChatMessage('${m.Message_ID}')">Delete</button>
            ` : ""}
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

    try {
      // Pull latest workbook before writing to avoid overwriting concurrent edits
      await fetchDatabase("chat");

      if (state.editingMessageId) {
        const target = state.db.chatMessages.find(m => m.Message_ID === state.editingMessageId);
        if (target && String(target.Sender_Username).toLowerCase() === state.currentSession.username.toLowerCase()) {
          target.Message_Text = text;
          target.Edited = "Yes";
        }
        cancelEditChat();
        renderChatMessages();
        await commitDatabase("chat");
        showToast("Message updated");
      } else {
        state.db.chatMessages.push({
          Message_ID: uid("MSG"),
          Sender_Username: state.currentSession.username,
          Sender_Name: state.currentSession.fullName || state.currentSession.username,
          Message_Text: text,
          Timestamp: nowTimestamp(),
          Edited: ""
        });
        input.value = "";
        renderChatMessages();
        updateChatBadge();
        await commitDatabase("chat");
      }
    } catch (err) {
      showToast(`Error: ${err.message}`);
    } finally {
      btn.disabled = false;
      input.focus();
    }
  }

async function deleteChatMessage(msgId) {
    if (!confirm("Delete this message?")) return;
    try {
      await fetchDatabase("chat");
      state.db.chatMessages = state.db.chatMessages.filter(m => m.Message_ID !== msgId);
      if (state.editingMessageId === msgId) cancelEditChat();
      renderChatMessages();
      updateChatBadge();
      await commitDatabase("chat");
      showToast("Message deleted");
    } catch (err) {
      showToast(`Error: ${err.message}`);
    }
  }

export { updateChatBadge, openChatDrawer, closeChatDrawer, refreshChatMessages, renderChatMessages, startEditChat, cancelEditChat, handleChatSubmit, deleteChatMessage };
