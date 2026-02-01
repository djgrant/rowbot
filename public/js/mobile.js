// ========================================
// Mobile Navigation Module
// ========================================

import { state } from './state.js';

// DOM Elements (will be passed in from app.js)
let elements = {};

export function initMobile(els) {
  elements = els;
  setupEventListeners();
}

export function adjustTableViewerPadding() {
  if (window.innerWidth > 768) {
    const viewportHeight = window.innerHeight;
    const inputRect = elements.inputArea.getBoundingClientRect();
    const contentHeight = elements.tableViewerEl.scrollHeight;
    const availableSpace = inputRect.top - 14;

    if (contentHeight > availableSpace) {
      elements.tableViewerEl.style.paddingBottom = "172px";
    } else {
      elements.tableViewerEl.style.paddingBottom = "24px";
    }
  }
}

export function closeMobilePanels() {
  elements.tablePanel.classList.remove("mobile-open");
  elements.chatPanel.classList.remove("mobile-open");
  elements.tablesNavBtn.classList.remove("active");
  elements.logsNavBtn.classList.remove("active");
  elements.mobileOverlay.classList.remove("active");
  closeMobileInputModal();
}

export function toggleTablesPanel() {
  const isOpen = elements.tablePanel.classList.contains("mobile-open");
  closeMobilePanels();
  if (!isOpen) {
    elements.tablePanel.classList.add("mobile-open");
    elements.tablesNavBtn.classList.add("active");
    elements.mobileOverlay.classList.add("active");
  }
  if (window.innerWidth > 768) {
    showSidePanels();
  }
}

export function toggleLogsPanel() {
  const isOpen = elements.chatPanel.classList.contains("mobile-open");
  closeMobilePanels();
  if (!isOpen) {
    elements.chatPanel.classList.add("mobile-open");
    elements.logsNavBtn.classList.add("active");
    elements.mobileOverlay.classList.add("active");
    requestAnimationFrame(scrollMessagesToBottom);
  }
  if (window.innerWidth > 768) {
    showSidePanels();
  }
}

export function openMobileInputModal() {
  if (window.innerWidth > 768) return;
  if (document.body.classList.contains("mobile-input-open")) return;
  
  if (elements.inputArea.classList.contains("bottom")) {
    state.rememberedInputState = "bottom";
  } else if (elements.inputArea.classList.contains("centered")) {
    state.rememberedInputState = "centered";
  } else {
    state.rememberedInputState = null;
  }
  
  elements.inputArea.classList.remove("bottom", "centered");
  document.body.classList.add("mobile-input-open");
  elements.inputArea.classList.add("mobile-input-modal");
  elements.mobileInputBackdrop?.classList.add("active");
}

export function closeMobileInputModal() {
  document.body.classList.remove("mobile-input-open");
  elements.inputArea.classList.remove("mobile-input-modal");
  elements.mobileInputBackdrop?.classList.remove("active");
  
  if (state.rememberedInputState) {
    elements.inputArea.classList.add(state.rememberedInputState);
    state.rememberedInputState = null;
  }
  
  elements.userInput.style.height = "auto";
}

function setupEventListeners() {
  elements.tablesNavBtn.addEventListener("click", toggleTablesPanel);
  elements.logsNavBtn.addEventListener("click", toggleLogsPanel);
  elements.mobileOverlay.addEventListener("click", closeMobilePanels);
  elements.mobileInputBackdrop?.addEventListener("click", () => {
    closeMobileInputModal();
    elements.userInput.blur();
  });
}

function showSidePanels() {
  if (!state.hasShownPanels) {
    state.hasShownPanels = true;
    elements.tablePanel.classList.remove("hidden-initially");
    elements.chatPanel.classList.remove("hidden-initially");
  }
}

function scrollMessagesToBottom() {
  const panelContent = elements.messagesEl?.parentElement;
  if (!panelContent) return;
  panelContent.scrollTo({ top: panelContent.scrollHeight });
}
