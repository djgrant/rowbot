// ========================================
// Main Application Entry Point
// ========================================

import { SVG_ICONS, HINT_STATE } from './config.js';
import { state, onTurnstileSuccess } from './state.js';
import { escapeHtml, formatSnapshotSummary, getChartColor } from './utils.js';
import { initEyeTracking } from './eye-tracking.js';

// Make onTurnstileSuccess available globally for Turnstile callback
window.onTurnstileSuccess = onTurnstileSuccess;

// DOM Elements
const elements = {
  messagesEl: document.getElementById("messages"),
  inputForm: document.getElementById("input-form"),
  userInput: document.getElementById("user-input"),
  tableListEl: document.getElementById("table-list"),
  tableViewerEl: document.getElementById("table-viewer"),
  inputArea: document.getElementById("input-area"),
  sendBtn: document.getElementById("send-btn"),
  tablePanel: document.getElementById("table-panel"),
  chatPanel: document.getElementById("chat-panel"),
  tablesNavBtn: document.getElementById("tables-nav-btn"),
  logsNavBtn: document.getElementById("logs-nav-btn"),
  mobileOverlay: document.getElementById("mobile-overlay"),
  mobileInputBackdrop: document.getElementById("mobile-input-backdrop"),
  tableHint: document.querySelector(".table-hint"),
  logo: document.getElementById("logo"),
};

// Live reload
if (location.hostname === "localhost" || location.hostname === "127.0.0.1") {
  const ws = new WebSocket(`ws://${location.host}`);
  ws.onmessage = (event) => {
    if (event.data === "reload") location.reload();
  };
}

// Key functions implementation
function setLoading(loading) {
  state.isLoading = loading;
  if (state.thinkingInterval) {
    clearInterval(state.thinkingInterval);
    state.thinkingInterval = null;
  }
  if (loading) {
    let dotCount = 0;
    state.thinkingInterval = setInterval(() => {
      dotCount = (dotCount % 3) + 1;
      elements.userInput.placeholder = "Thinking" + ".".repeat(dotCount);
    }, 400);
    elements.sendBtn.innerHTML = '<span class="spinner"></span>';
    elements.sendBtn.classList.add("loading");
    elements.userInput.disabled = true;
  } else {
    elements.userInput.placeholder = "Ask anything";
    elements.sendBtn.innerHTML = SVG_ICONS.send;
    elements.sendBtn.classList.remove("loading");
    elements.userInput.disabled = false;
  }
}

function autoResize() {
  elements.userInput.style.height = "auto";
  elements.userInput.style.height = Math.min(elements.userInput.scrollHeight, 120) + "px";
}

// Initialize
elements.userInput.addEventListener("input", autoResize);

if (window.innerWidth > 768) {
  elements.userInput.focus();
}

// Initialize eye tracking
initEyeTracking();

console.log("RowBot app initialized with ES modules");
