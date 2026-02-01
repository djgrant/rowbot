// ========================================
// Messages UI Module
// ========================================

import { SVG_ICONS } from '../config.js';
import { state } from '../state.js';
import { escapeHtml } from '../utils.js';

export function renderMessages(elements) {
  let activeIndex = state.selectedMessageIndex;
  if (activeIndex === -1) {
    for (let i = state.messages.length - 1; i >= 0; i--) {
      if (state.messages[i].role === "assistant" && state.messages[i].snapshotId) {
        activeIndex = i;
        break;
      }
    }
  }

  const blankSlateHtml = `
    <button class="blank-slate-btn" id="blank-slate-btn">
      <span>empty database</span>
    </button>
  `;

  elements.messagesEl.innerHTML =
    blankSlateHtml +
    state.messages
      .map((msg, idx) => {
        const isGreyedOut =
          state.selectedMessageIndex !== -1 && idx > state.selectedMessageIndex;
        const greyClass = isGreyedOut ? "greyed-out" : "";

        if (msg.role === "user") {
          const lineCount = msg.content.split("\n").length;
          const charCount = msg.content.length;
          const needsExpandUser = lineCount > 5 || charCount > 300;
          return `<div class="message user ${greyClass}">
            <div class="user-text" data-msg-idx="${idx}">${escapeHtml(msg.content)}</div>
            ${needsExpandUser ? `<button class="expand-btn expand-user" data-msg-idx="${idx}" title="Expand">${SVG_ICONS.expand}</button>` : ""}
          </div>`;
        } else {
          if (msg.pending) {
            if (msg.retry) {
              return `
                <div class="retry-indicator">
                  <span class="retry-spinner"></span>
                  <span>Retrying (attempt ${msg.retry.attempt}/${msg.retry.maxRetries})</span>
                </div>
              `;
            } else {
              return `
                <div class="generating-indicator">
                  <span class="generating-spinner"></span>
                  <span>Generating...</span>
                </div>
              `;
            }
          }

          const snapshot = state.snapshots.get(msg.snapshotId);
          const isActive = idx === activeIndex;
          const tableNames = snapshot ? Object.keys(snapshot.tables) : [];

          return `
            <div class="message assistant ${isActive ? "active" : ""} ${greyClass}" data-snapshot-id="${msg.snapshotId}" data-msg-index="${idx}">
              <div class="snapshot-card">
                <div class="snapshot-tables">
                  ${tableNames.map((t) => `<span class="table-badge">${t}</span>`).join("")}
                </div>
              </div>
            </div>
          `;
        }
      })
      .join("");
}
