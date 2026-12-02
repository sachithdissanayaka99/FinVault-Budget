import { state } from '../state.js';
import { saveChat, loadAllDomainData } from '../db/excel-store.js';
import { showToast } from '../ui/toast.js';
import { escapeHtml, generateId, nowISO, formatDateTime } from '../core/utils.js';

let isChatOpen = false;

function ensureChatWidget() {
  let root = document.getElementById('fvChatWidget');
  if (!root) {
    root = document.createElement('div');
    root.id = 'fvChatWidget';
    root.className = 'fv-chat-widget';
    document.body.appendChild(root);
  }
  return root;
}

export function destroyChatWidget() {
  const root = document.getElementById('fvChatWidget');
  if (root) root.remove();
  isChatOpen = false;
}

export function renderChatWidget() {
  if (!state.session.isAuthenticated) {
    destroyChatWidget();
    return;
  }

  const root = ensureChatWidget();
  const messages = (state.domain.chatMessages || []).filter((m) => !m.deleted);
  const currentUser = state.session.username;

  if (!isChatOpen) {
    root.innerHTML = `
      <button type="button" class="fv-chat-fab" id="fvChatOpenBtn" aria-label="Open Workspace Chat">
        Chat (${messages.length})
      </button>
    `;
    root.querySelector('#fvChatOpenBtn').addEventListener('click', () => {
      isChatOpen = true;
      renderChatWidget();
    });
    return;
  }

  root.innerHTML = `
    <div class="fv-chat-panel">
      <div class="fv-chat-panel__head">
        <strong>Encrypted Team Chat</strong>
        <div class="fv-btn-group">
          <button type="button" class="fv-btn fv-btn--sm" id="fvChatRefreshBtn" title="Sync">Sync</button>
          <button type="button" class="fv-modal__close" id="fvChatCloseBtn">&times;</button>
        </div>
      </div>

      <div class="fv-chat-panel__body" id="fvChatMessages">
        ${
          messages.length === 0
            ? '<p class="fv-muted">No messages yet. Start an AES-256-GCM encrypted thread.</p>'
            : messages
                .map((m) => {
                  const isMine = m.sender === currentUser;
                  return `
                    <div class="fv-chat-msg ${isMine ? 'fv-chat-msg--mine' : ''}">
                      <div class="fv-chat-msg__meta">
                        <strong>${escapeHtml(m.senderDisplay || m.sender)}</strong>
                        <span>${formatDateTime(m.createdAt)}${m.editedAt ? ' (edited)' : ''}</span>
                      </div>
                      <div class="fv-chat-msg__text">${escapeHtml(m.text)}</div>
                      ${
                        isMine
                          ? `<div class="fv-chat-msg__actions">
                              <button type="button" data-chat-edit="${escapeHtml(m.id)}">Edit</button>
                              <button type="button" data-chat-del="${escapeHtml(m.id)}">Delete</button>
                            </div>`
                          : ''
                      }
                    </div>`;
                })
                .join('')
        }
      </div>

      <form id="fvChatForm" class="fv-chat-panel__form">
        <input type="text" id="fvChatInput" required placeholder="Write encrypted message..." autocomplete="off" />
        <button type="submit" class="fv-btn fv-btn--primary fv-btn--sm">Send</button>
      </form>
    </div>
  `;

  const bodyEl = root.querySelector('#fvChatMessages');
  bodyEl.scrollTop = bodyEl.scrollHeight;

  root.querySelector('#fvChatCloseBtn').addEventListener('click', () => {
    isChatOpen = false;
    renderChatWidget();
  });

  root.querySelector('#fvChatRefreshBtn').addEventListener('click', async () => {
    try {
      await loadAllDomainData();
      renderChatWidget();
      showToast('Chat synced.', 'info', 2000);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Send Message
  root.querySelector('#fvChatForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = root.querySelector('#fvChatInput');
    const text = input.value.trim();
    if (!text) return;

    input.value = '';
    state.domain.chatMessages.push({
      id: generateId('msg'),
      sender: state.session.username,
      senderDisplay: state.session.displayName,
      text,
      createdAt: nowISO(),
      editedAt: null,
      deleted: false
    });

    renderChatWidget();
    try {
      await saveChat('feat(chat): post encrypted message');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Edit Own Message
  root.querySelectorAll('[data-chat-edit]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const msg = state.domain.chatMessages.find((m) => m.id === btn.dataset.chatEdit);
      if (!msg) return;
      const updated = prompt('Edit message:', msg.text);
      if (!updated || updated.trim() === msg.text) return;
      msg.text = updated.trim();
      msg.editedAt = nowISO();
      renderChatWidget();
      try {
        await saveChat('feat(chat): edit message');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Delete Own Message
  root.querySelectorAll('[data-chat-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const msg = state.domain.chatMessages.find((m) => m.id === btn.dataset.chatDel);
      if (!msg || !confirm('Delete this message?')) return;
      msg.deleted = true;
      msg.updatedAt = nowISO();
      renderChatWidget();
      try {
        await saveChat('chore(chat): delete message');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}
