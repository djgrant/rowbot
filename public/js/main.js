// ES Module imports - provides utilities while preserving all original functionality
import { SVG_ICONS as CONFIG_SVG_ICONS, HINT_STATE } from './config.js';
import { state, onTurnstileSuccess as importedOnTurnstileSuccess, saveToLocalStorage as importedSaveToLocalStorage } from './state.js';
import { escapeHtml as importedEscapeHtml, hashTableData as importedHashTableData, filterDropStatements as importedFilterDropStatements, formatSnapshotSummary as importedFormatSnapshotSummary, computeChangedTables as importedComputeChangedTables, getMessageSql as importedGetMessageSql, getChartColor as importedGetChartColor } from './utils.js';

// Export for other modules if needed
export { state };

// Live reload in development
if (
  location.hostname === "localhost" ||
  location.hostname === "127.0.0.1"
) {
  const ws = new WebSocket(`ws://${location.host}`);
  ws.onmessage = (event) => {
    if (event.data === "reload") {
      console.log("Reloading due to file change...");
      location.reload();
    }
  };
  ws.onerror = () => console.log("Live reload disconnected");
}

let conversationId = crypto.randomUUID();
let messages = [];
const snapshots = new Map();
const tableHashes = new Map();
let turnstileToken = null;

function onTurnstileSuccess(token) {
  turnstileToken = token;
}
let currentSnapshotId = null;
let previousSnapshotId = null;
let visibleTables = new Set();
let pinnedTables = new Set();
let sortState = {};
let abortController = null;
let isLoading = false;
let selectedMessageIndex = -1;
let hasShownPanels = false;
let rememberedInputState = null;

const messagesEl = document.getElementById("messages");
const inputForm = document.getElementById("input-form");
const userInput = document.getElementById("user-input");
const tableListEl = document.getElementById("table-list");
const tableViewerEl = document.getElementById("table-viewer");
const inputArea = document.getElementById("input-area");
const sendBtn = document.getElementById("send-btn");
const tablePanel = document.getElementById("table-panel");
const chatPanel = document.getElementById("chat-panel");
let thinkingInterval = null;

// Mobile nav buttons
const tablesNavBtn = document.getElementById("tables-nav-btn");
const logsNavBtn = document.getElementById("logs-nav-btn");
const mobileOverlay = document.getElementById("mobile-overlay");
const mobileInputBackdrop = document.getElementById(
  "mobile-input-backdrop",
);

function adjustTableViewerPadding() {
  if (window.innerWidth > 768) {
    const viewportHeight = window.innerHeight;
    const inputRect = inputArea.getBoundingClientRect();
    const contentHeight = tableViewerEl.scrollHeight;
    const availableSpace = inputRect.top - 14; // viewport top to chat input top minus 14px

    if (contentHeight > availableSpace) {
      tableViewerEl.style.paddingBottom = "172px";
    } else {
      tableViewerEl.style.paddingBottom = "24px";
    }
  }
}

function closeMobilePanels() {
  tablePanel.classList.remove("mobile-open");
  chatPanel.classList.remove("mobile-open");
  tablesNavBtn.classList.remove("active");
  logsNavBtn.classList.remove("active");
  mobileOverlay.classList.remove("active");
  closeMobileInputModal();
}

function toggleTablesPanel() {
  const isOpen = tablePanel.classList.contains("mobile-open");
  closeMobilePanels();
  if (!isOpen) {
    tablePanel.classList.add("mobile-open");
    tablesNavBtn.classList.add("active");
    mobileOverlay.classList.add("active");
  }
  if (window.innerWidth > 768) {
    showSidePanels();
  }
}

function toggleLogsPanel() {
  const isOpen = chatPanel.classList.contains("mobile-open");
  closeMobilePanels();
  if (!isOpen) {
    chatPanel.classList.add("mobile-open");
    logsNavBtn.classList.add("active");
    mobileOverlay.classList.add("active");
    requestAnimationFrame(scrollMessagesToBottom);
  }
  if (window.innerWidth > 768) {
    showSidePanels();
  }
}

function openMobileInputModal() {
  if (window.innerWidth > 768) return;
  if (document.body.classList.contains("mobile-input-open")) return;
  if (inputArea.classList.contains("bottom")) {
    rememberedInputState = "bottom";
  } else if (inputArea.classList.contains("centered")) {
    rememberedInputState = "centered";
  } else {
    rememberedInputState = null;
  }
  inputArea.classList.remove("bottom", "centered");
  document.body.classList.add("mobile-input-open");
  inputArea.classList.add("mobile-input-modal");
  mobileInputBackdrop?.classList.add("active");
}

function closeMobileInputModal() {
  document.body.classList.remove("mobile-input-open");
  inputArea.classList.remove("mobile-input-modal");
  mobileInputBackdrop?.classList.remove("active");
  if (rememberedInputState) {
    inputArea.classList.add(rememberedInputState);
    rememberedInputState = null;
  }
  // Reset textarea height
  userInput.style.height = "auto";
}

tablesNavBtn.addEventListener("click", toggleTablesPanel);
logsNavBtn.addEventListener("click", toggleLogsPanel);
mobileOverlay.addEventListener("click", closeMobilePanels);
mobileInputBackdrop?.addEventListener("click", () => {
  closeMobileInputModal();
  userInput.blur();
});

const chartInstances = new Map();
const tableHint = document.querySelector(".table-hint");
let cmdActive = false;
let hoveredWrapper = null;
let hoveredActionType = null; // 'hide' or 'delete'
const SVG_ICONS = {
  hide: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/><line x1="3" y1="21" x2="21" y2="3"/></svg>`,
  trash: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`,
  pin: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6a1 1 0 0 1 1-1h.5a.5.5 0 0 0 .5-.5v-2a.5.5 0 0 0-.5-.5h-9a.5.5 0 0 0-.5.5v2a.5.5 0 0 0 .5.5H8a1 1 0 0 1 1 1z"/></svg>`,
  table: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/></svg>`,
  send: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>`,
  expand: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`,
  collapse: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"/></svg>`,
};

const hideIconSvg = SVG_ICONS.hide;
const hintState = { hover: false, cmd: false, alt: false };

function updateHintVisibility() {
  tableHint.classList.remove("visible", "show-click", "show-cmd");

  // Only show hints when hovering over a table item
  if (hintState.hover) {
    tableHint.classList.add("visible");
    // Show click hint only if neither cmd nor alt is active
    if (!hintState.cmd && !hintState.alt) {
      tableHint.classList.add("show-click");
    }
    // Show cmd hint only when cmd is pressed while hovering
    if (hintState.cmd) {
      tableHint.classList.add("show-cmd");
    }
  }
}

document.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey) hintState.cmd = true;
  if ((e.metaKey || e.ctrlKey) && !cmdActive) {
    cmdActive = true;
    refreshCmdActionHighlights();
  }
  updateHintVisibility();
});

document.addEventListener("keyup", (e) => {
  if (!e.metaKey && !e.ctrlKey) {
    hintState.cmd = false;
    if (cmdActive) {
      cmdActive = false;
      refreshCmdActionHighlights();
    }
  }
  updateHintVisibility();
});

tableListEl.addEventListener("mouseover", (e) => {
  if (e.target.closest(".table-item")) {
    hintState.hover = true;
    updateHintVisibility();
  }
});
tableListEl.addEventListener("mouseout", (e) => {
  if (
    e.target.closest(".table-item") &&
    !e.relatedTarget?.closest(".table-item")
  ) {
    hintState.hover = false;
    updateHintVisibility();
  }
});

function startNewConversation() {
  conversationId = crypto.randomUUID();
  messages = [];
  snapshots.clear();
  tableHashes.clear();
  currentSnapshotId = null;
  previousSnapshotId = null;
  visibleTables = new Set();
  sortState = {};
  selectedMessageIndex = -1;
  hasShownPanels = false;

  messagesEl.innerHTML = "";
  tableListEl.innerHTML = "";
  tableViewerEl.innerHTML = "";

  tablePanel.classList.add("hidden-initially");
  chatPanel.classList.add("hidden-initially");
  closeMobilePanels();
  inputArea.classList.remove("bottom");
  inputArea.classList.add("centered");

  userInput.focus();
}

function showSidePanels() {
  if (!hasShownPanels) {
    hasShownPanels = true;
    tablePanel.classList.remove("hidden-initially");
    chatPanel.classList.remove("hidden-initially");
  }
}

function moveInputToBottom() {
  inputArea.classList.remove("centered");
  inputArea.classList.add("bottom");
}

function isChatPanelVisible() {
  return (
    window.innerWidth >= 1200 ||
    chatPanel.classList.contains("mobile-open")
  );
}

function scrollMessagesToBottom() {
  if (!isChatPanelVisible()) return;
  const panelContent = messagesEl?.parentElement;
  if (!panelContent) return;
  panelContent.scrollTo({ top: panelContent.scrollHeight });
}

function setLoading(loading) {
  isLoading = loading;
  // Always clear any existing interval first
  if (thinkingInterval) {
    clearInterval(thinkingInterval);
    thinkingInterval = null;
  }

  if (loading) {
    let dotCount = 0;
    const updatePlaceholder = () => {
      dotCount = (dotCount % 3) + 1;
      userInput.placeholder = "Thinking" + ".".repeat(dotCount);
    };
    updatePlaceholder();
    thinkingInterval = setInterval(updatePlaceholder, 400);
    sendBtn.innerHTML = '<span class="spinner"></span>';
    sendBtn.classList.add("loading");
    userInput.disabled = true;
  } else {
    userInput.placeholder = "Ask anything";
    sendBtn.innerHTML = SVG_ICONS.send;
    sendBtn.classList.remove("loading");
    userInput.disabled = false;
  }
}

function saveToLocalStorage() {
  const data = {
    messages,
    snapshots: Array.from(snapshots.entries()),
    currentSnapshotId,
  };
  localStorage.setItem(
    `sql-transponder-${conversationId}`,
    JSON.stringify(data),
  );
}

function filterDropStatements(sql) {
  return sql
    .split(";")
    .map((s) => s.trim())
    .filter((s) => !s.toLowerCase().startsWith("drop"))
    .join(";\n");
}

function hashTableData(rows) {
  return JSON.stringify(rows);
}

function getMessageSql(msg) {
  if (!msg.snapshotId) return msg.content;
  const snapshot = snapshots.get(msg.snapshotId);
  return snapshot?.sql ?? msg.content;
}

function formatSnapshotSummary(data) {
  const tableList = data.tableNames?.length
    ? data.tableNames.join(", ")
    : "no tables";
  const hash = data.snapshotHash ? ` (${data.snapshotHash})` : "";
  return `Snapshot ${data.snapshotId}${hash} — Tables: ${tableList}`;
}

function renderMessages() {
  let activeIndex = selectedMessageIndex;
  if (activeIndex === -1) {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "assistant" && messages[i].snapshotId) {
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

  messagesEl.innerHTML =
    blankSlateHtml +
    messages
      .map((msg, idx) => {
        const isGreyedOut =
          selectedMessageIndex !== -1 && idx > selectedMessageIndex;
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
          // Handle pending/retry state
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

          const snapshot = snapshots.get(msg.snapshotId);
          const isActive = idx === activeIndex;
          const tableNames = snapshot ? Object.keys(snapshot.tables) : [];

          // Determine table states (new, updated, existing, removed)
          let prevSnapshot = null;
          for (let i = idx - 1; i >= 0; i--) {
            if (
              messages[i].role === "assistant" &&
              messages[i].snapshotId
            ) {
              prevSnapshot = snapshots.get(messages[i].snapshotId);
              break;
            }
          }

          const prevTables = prevSnapshot
            ? new Set(Object.keys(prevSnapshot.tables))
            : new Set();
          const currentTables = new Set(tableNames);

          const newTables = [];
          const updatedTables = [];
          const existingTables = [];

          for (const tableName of tableNames) {
            if (!prevTables.has(tableName)) {
              // Brand new table
              newTables.push(tableName);
            } else {
              // Table existed before - check if data changed
              const prevHash = hashTableData(
                prevSnapshot.tables[tableName].rows,
              );
              const currentHash = hashTableData(
                snapshot.tables[tableName].rows,
              );
              if (prevHash !== currentHash) {
                updatedTables.push(tableName);
              } else {
                existingTables.push(tableName);
              }
            }
          }

          const removedTables = [...prevTables].filter(
            (t) => !currentTables.has(t),
          );

          const summaryText = msg.content;
          const rawSql = getMessageSql(msg);
          const filteredSql = filterDropStatements(rawSql);
          const errorHtml = msg.error
            ? `<div class="error">${escapeHtml(msg.error)}</div>`
            : snapshot?.execution?.error
              ? `<div class="error">${escapeHtml(snapshot.execution.error)}</div>`
              : "";
          return `
        <div class="message assistant ${isActive ? "active" : ""} ${greyClass}" data-snapshot-id="${msg.snapshotId}" data-msg-index="${idx}">
        <div class="snapshot-card">
          ${
            newTables.length > 0 ||
            updatedTables.length > 0 ||
            existingTables.length > 0 ||
            removedTables.length > 0
              ? `
          <div class="snapshot-tables">
            ${newTables.map((t) => `<span class="table-badge new-table">${t}</span>`).join("")}
            ${updatedTables.map((t) => `<span class="table-badge updated-table">${t}</span>`).join("")}
            ${existingTables.map((t) => `<span class="table-badge existing-table">${t}</span>`).join("")}
            ${removedTables.map((t) => `<span class="table-badge removed-table">${t}</span>`).join("")}
          </div>`
              : ""
          }
          ${filteredSql ? `<button class="expand-btn expand-sql" data-msg-idx="${idx}" title="Show SQL">${SVG_ICONS.expand}<span>SQL</span></button><div class="snapshot-sql" data-msg-idx="${idx}">${escapeHtml(filteredSql)}</div>` : ""}
          ${errorHtml}
        </div>
      </div>
    `;
        }
      })
      .join("");

  messagesEl.querySelectorAll(".message.assistant").forEach((el) => {
    el.addEventListener("click", (e) => {
      if (e.target.closest(".expand-btn")) return;
      const snapshotId = el.dataset.snapshotId;
      const msgIndex = parseInt(el.dataset.msgIndex, 10);
      selectSnapshot(snapshotId, msgIndex);
    });
  });

  messagesEl.querySelectorAll(".expand-sql").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const idx = btn.dataset.msgIdx;
      const sqlEl = messagesEl.querySelector(
        `.snapshot-sql[data-msg-idx="${idx}"]`,
      );
      const isExpanded = sqlEl.classList.contains("expanded");

      if (isExpanded) {
        sqlEl.classList.remove("expanded");
        btn.title = "Show SQL";
        btn.innerHTML = `${SVG_ICONS.expand}<span>SQL</span>`;
      } else {
        sqlEl.classList.add("expanded");
        btn.title = "Hide SQL";
        btn.innerHTML = `${SVG_ICONS.collapse}<span>SQL</span>`;
      }
    });
  });

  messagesEl.querySelectorAll(".expand-user").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const idx = btn.dataset.msgIdx;
      const textEl = messagesEl.querySelector(
        `.user-text[data-msg-idx="${idx}"]`,
      );
      const isExpanded = textEl.classList.contains("expanded");

      if (isExpanded) {
        textEl.classList.remove("expanded");
        btn.innerHTML = SVG_ICONS.expand;
      } else {
        textEl.classList.add("expanded");
        btn.innerHTML = SVG_ICONS.collapse;
      }
    });
  });

  const blankBtn = messagesEl.querySelector(".blank-slate-btn");
  if (blankBtn) {
    blankBtn.addEventListener("click", startNewConversation);
  }

  // Scroll to bottom
  scrollMessagesToBottom();
}

async function selectSnapshot(snapshotId, msgIndex) {
  currentSnapshotId = snapshotId;
  selectedMessageIndex = msgIndex;

  // Check if this is the latest
  let latestIndex = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "assistant" && messages[i].snapshotId) {
      latestIndex = i;
      break;
    }
  }
  if (msgIndex === latestIndex) {
    selectedMessageIndex = -1;
  }

  // Restore backend DB to this snapshot
  await fetch("/api/restore", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      conversationId,
      snapshotId,
      messages: messages.slice(0, msgIndex + 1).map((m) => ({
        role: m.role,
        content: m.role === "assistant" ? getMessageSql(m) : m.content,
      })),
    }),
  });

  const snapshot = snapshots.get(snapshotId);
  if (snapshot) {
    visibleTables = new Set(Object.keys(snapshot.tables));
  }
  sortState = {};

  renderMessages();
  renderTableList();
}

function renderTableList() {
  const snapshot = snapshots.get(currentSnapshotId);

  if (!snapshot || Object.keys(snapshot.tables).length === 0) {
    tableListEl.innerHTML =
      '<div class="no-tables-message">No tables loaded</div>';
    tableViewerEl.innerHTML = "";
    return;
  }

  const tables = Object.entries(snapshot.tables);

  tableListEl.innerHTML = tables
    .map(([name, { rows }]) => {
      const isVisible = visibleTables.has(name);
      return `
    <div class="table-item ${isVisible ? "visible" : "hidden-table"}" data-table="${name}">
      <span class="table-name" title="${name}">${name}</span>
      <span class="row-count">${rows.length}</span>
      <button class="trash-btn" data-table="${name}" title="Drop table">${SVG_ICONS.trash}</button>
    </div>
  `;
    })
    .join("");

  tableListEl.querySelectorAll(".table-item").forEach((el) => {
    el.addEventListener("click", (e) => {
      if (e.target.closest(".trash-btn")) return;
      const tableName = el.dataset.table;

      if (e.altKey) {
        // no effect
        return;
      } else if (e.metaKey || e.ctrlKey) {
        const snapshot = snapshots.get(currentSnapshotId);
        // If already spotlighted, show all tables
        if (visibleTables.size === 1 && visibleTables.has(tableName)) {
          visibleTables = new Set(Object.keys(snapshot?.tables || {}));
        } else {
          visibleTables = new Set([tableName]);
        }
      } else {
        if (visibleTables.has(tableName)) {
          if (visibleTables.size > 1) {
            visibleTables.delete(tableName);
          }
        } else {
          visibleTables.add(tableName);
        }
      }

      renderTableList();
    });
  });

  tableListEl.querySelectorAll(".trash-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const tableName = btn.dataset.table;
      const isCmdClick = e.metaKey || e.ctrlKey;
      if (isCmdClick) {
        const snapshot = snapshots.get(currentSnapshotId);
        if (!snapshot) return;
        const others = Object.keys(snapshot.tables).filter(
          (name) => name !== tableName,
        );
        const nextVisible = new Set([tableName]);
        for (const pinned of pinnedTables) {
          if (pinned !== tableName) nextVisible.add(pinned);
        }
        visibleTables = nextVisible;
        if (others.length === 0) return;
        dropTables(others, { protectedTables: [tableName] });
      } else {
        dropTable(tableName);
      }
    });
  });

  renderTableData();
}

function refreshCmdActionHighlights() {
  const wrappers = tableViewerEl.querySelectorAll(
    ".table-wrapper, .chart-wrapper",
  );
  const hoveredTableName =
    hoveredWrapper?.querySelector(".trash-action")?.dataset.table;

  wrappers.forEach((wrapper) => {
    const visBtn = wrapper.querySelector(".eye-btn");
    const trashBtn = wrapper.querySelector(".trash-action");
    if (!visBtn || !trashBtn) return;

    visBtn.classList.remove("cmd-vis-highlight", "cmd-vis-deemphasized");
    trashBtn.classList.remove("cmd-highlight", "cmd-deemphasized");

    // Reset titles
    const isChart = wrapper.classList.contains("chart-wrapper");
    visBtn.title = isChart ? "Hide chart" : "Hide table";
    trashBtn.title = isChart ? "Drop chart" : "Drop table";

    if (cmdActive && hoveredWrapper && hoveredActionType) {
      if (wrapper === hoveredWrapper) {
        // Hovered button gets deemphasized (gray)
        if (hoveredActionType === "hide") {
          visBtn.classList.add("cmd-vis-deemphasized");
          visBtn.title = "Hide other tables";
        } else if (hoveredActionType === "delete") {
          trashBtn.classList.add("cmd-deemphasized");
          trashBtn.title = "Delete other tables";
        }
      } else {
        // Other wrappers: only highlight buttons of the same type
        if (hoveredActionType === "hide") {
          visBtn.classList.add("cmd-vis-highlight");
          visBtn.title = "Hide other tables";
        } else if (hoveredActionType === "delete") {
          trashBtn.classList.add("cmd-highlight");
          trashBtn.title = "Delete other tables";
        }
      }
    }
  });

  // Also highlight sidebar trash buttons
  tableListEl.querySelectorAll(".trash-btn").forEach((btn) => {
    btn.classList.remove("cmd-highlight", "cmd-deemphasized");
    if (cmdActive && hoveredWrapper && hoveredActionType === "delete") {
      const tableName = btn.dataset.table;
      if (tableName === hoveredTableName) {
        btn.classList.add("cmd-deemphasized");
      } else {
        btn.classList.add("cmd-highlight");
      }
    }
  });
}

async function dropTables(tableNames, options = {}) {
  const { protectedTables = [] } = options;
  const keepSet = new Set(protectedTables);
  for (const pinned of pinnedTables) {
    keepSet.add(pinned);
  }

  const uniqueNames = [...new Set(tableNames)];
  const toDrop = uniqueNames.filter((name) => name && !keepSet.has(name));
  if (toDrop.length === 0) return;

  toDrop.forEach((name) => visibleTables.delete(name));

  const dropSql = toDrop
    .map((name) => `DROP TABLE IF EXISTS "${name}"`)
    .join(";\n");
  const snapshotId = "drop-" + Date.now();
  messages.push({
    role: "assistant",
    content: dropSql,
    snapshotId,
  });

  const res = await fetch("/api/restore", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      conversationId,
      snapshotId: "drop-" + Date.now(),
      messages: messages.map((m) => ({
        role: m.role,
        content: m.role === "assistant" ? getMessageSql(m) : m.content,
      })),
    }),
  });

  const data = await res.json();
  const newSnapshotId = "drop-" + Date.now();
  snapshots.set(newSnapshotId, {
    sql: dropSql,
    tables: data.tables,
    execution: { success: true },
  });

  messages[messages.length - 1].snapshotId = newSnapshotId;
  currentSnapshotId = newSnapshotId;

  saveToLocalStorage();
  renderMessages();
  renderTableList();
}

async function dropTable(tableName) {
  return dropTables([tableName]);
}

function isChartTable(schema, rows) {
  const hasChartType = schema.some((c) => c.name === "_chart_type");
  return hasChartType && rows.length > 0;
}

function renderChart(tableName, schema, rows) {
  const chartType = rows[0]._chart_type || "bar";
  const columns = schema
    .map((c) => c.name)
    .filter((c) => !c.startsWith("_"));

  const labelColumn = columns[0];
  const dataColumns = columns.slice(1);

  const labels = rows.map((r) => r[labelColumn]);
  const datasets = dataColumns.map((col, i) => ({
    label: col,
    data: rows.map((r) => r[col]),
    backgroundColor: getChartColor(i, 0.6),
    borderColor: getChartColor(i, 1),
    borderWidth: 1,
  }));

  const containerId = `chart-${tableName}`;
  const canvasId = `canvas-${tableName}`;

  if (chartInstances.has(tableName)) {
    chartInstances.get(tableName).destroy();
  }

  const isPinned = pinnedTables.has(tableName);
  const pinBtnClass = isPinned
    ? "table-action-btn pin-btn pinned"
    : "table-action-btn pin-btn-placeholder";
  const pinIcon = isPinned ? SVG_ICONS.pin : SVG_ICONS.table;

  const html = `
    <div class="chart-wrapper">
      <div class="table-header">
        <div class="table-title-group">
          <button class="${pinBtnClass}" data-table="${tableName}" title="Pin chart">
            ${pinIcon}
          </button>
          <div class="table-label">${escapeHtml(tableName)}</div>
        </div>
        <div class="table-actions">
          <button class="table-action-btn eye-btn" data-table="${tableName}" title="Hide chart">
            ${SVG_ICONS.hide}
          </button>
          <button class="table-action-btn trash-action trash-table-btn" data-table="${tableName}" title="Drop chart">
            ${SVG_ICONS.trash}
          </button>
        </div>
      </div>
      <div class="chart-container" id="${containerId}">
        <canvas id="${canvasId}"></canvas>
      </div>
    </div>
  `;

  return { html, canvasId, chartType, labels, datasets, tableName };
}

function getChartColor(index, alpha) {
  const colors = [
    `rgba(74, 222, 128, ${alpha})`,
    `rgba(96, 165, 250, ${alpha})`,
    `rgba(251, 146, 60, ${alpha})`,
    `rgba(244, 114, 182, ${alpha})`,
    `rgba(167, 139, 250, ${alpha})`,
    `rgba(250, 204, 21, ${alpha})`,
  ];
  return colors[index % colors.length];
}

function renderTableData() {
  const snapshot = snapshots.get(currentSnapshotId);
  if (!snapshot) {
    tableViewerEl.innerHTML = "";
    return;
  }

  const tablesToRender = Object.entries(snapshot.tables).filter(
    ([name]) => visibleTables.has(name),
  );

  if (tablesToRender.length === 0) {
    tableViewerEl.innerHTML = "";
    return;
  }

  const chartsToCreate = [];
  let html = '<div class="tables-container"><div class="masonry-row">';

  for (const [tableName, { schema, rows }] of tablesToRender) {
    if (rows.length === 0) continue;

    if (isChartTable(schema, rows)) {
      const chartData = renderChart(tableName, schema, rows);
      html += chartData.html;
      chartsToCreate.push(chartData);
      continue;
    }

    const columns = schema.map((c) => c.name);
    const sort = sortState[tableName] || {
      column: null,
      direction: "asc",
    };

    let sortedRows = [...rows];
    if (sort.column) {
      sortedRows.sort((a, b) => {
        const aVal = a[sort.column];
        const bVal = b[sort.column];
        if (aVal == null && bVal == null) return 0;
        if (aVal == null) return 1;
        if (bVal == null) return -1;
        if (typeof aVal === "number" && typeof bVal === "number") {
          return sort.direction === "asc" ? aVal - bVal : bVal - aVal;
        }
        const aStr = String(aVal).toLowerCase();
        const bStr = String(bVal).toLowerCase();
        return sort.direction === "asc"
          ? aStr.localeCompare(bStr)
          : bStr.localeCompare(aStr);
      });
    }

    const isPinned = pinnedTables.has(tableName);
    const pinBtnClass = isPinned
      ? "table-action-btn pin-btn pinned"
      : "table-action-btn pin-btn-placeholder";
    const pinIcon = isPinned ? SVG_ICONS.pin : SVG_ICONS.table;

    html += `
      <div class="table-wrapper">
        <div class="table-header">
          <div class="table-title-group">
            <button class="${pinBtnClass}" data-table="${tableName}" title="Pin table">${pinIcon}</button>
            <div class="table-label">${escapeHtml(tableName)}</div>
          </div>
          <div class="table-actions">
            <button class="table-action-btn eye-btn" data-table="${tableName}" title="Hide table">${SVG_ICONS.hide}</button>
            <button class="table-action-btn trash-action trash-table-btn" data-table="${tableName}" title="Drop table">${SVG_ICONS.trash}</button>
          </div>
        </div>
        <div class="table-box">
          <table class="data-table" data-table="${tableName}">
            <thead>
              <tr>
                ${columns
                  .map((c) => {
                    const isSorted = sort.column === c;
                    const sortClass = isSorted
                      ? sort.direction === "asc"
                        ? "sorted-asc"
                        : "sorted-desc"
                      : "";
                    const arrow = isSorted
                      ? sort.direction === "asc"
                        ? "▲"
                        : "▼"
                      : "▲";
                    return `<th class="${sortClass}" data-column="${c}" data-table="${tableName}">${escapeHtml(c)}<span class="sort-icon">${arrow}</span><div class="col-resizer"></div></th>`;
                  })
                  .join("")}
              </tr>
            </thead>
            <tbody>
              ${sortedRows
                .map(
                  (row) => `
                <tr>${columns.map((c) => `<td>${escapeHtml(String(row[c] ?? ""))}</td>`).join("")}</tr>
              `,
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  html += "</div></div>";
  tableViewerEl.innerHTML = html;
  hoveredWrapper = null;

  for (const chartData of chartsToCreate) {
    const canvas = document.getElementById(chartData.canvasId);
    if (canvas) {
      const chart = new Chart(canvas, {
        type: chartData.chartType,
        data: {
          labels: chartData.labels,
          datasets: chartData.datasets,
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: {
              labels: { color: "#e0e0e0" },
            },
          },
          scales: {
            x: {
              ticks: { color: "#888" },
              grid: { color: "#2a2a2a" },
            },
            y: {
              ticks: { color: "#888" },
              grid: { color: "#2a2a2a" },
            },
          },
        },
      });
      chartInstances.set(chartData.tableName, chart);
    }
  }

  tableViewerEl.querySelectorAll(".data-table th").forEach((el) => {
    el.addEventListener("click", (e) => {
      if (e.target.classList.contains("col-resizer")) return;
      const col = el.dataset.column;
      const table = el.dataset.table;
      const current = sortState[table] || {
        column: null,
        direction: "asc",
      };

      if (current.column === col) {
        sortState[table] = {
          column: col,
          direction: current.direction === "asc" ? "desc" : "asc",
        };
      } else {
        sortState[table] = { column: col, direction: "asc" };
      }
      renderTableData();
    });
  });

  tableViewerEl.querySelectorAll(".col-resizer").forEach((resizer) => {
    resizer.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const th = resizer.parentElement;
      const table = th.closest("table");
      const colIndex = Array.from(th.parentElement.children).indexOf(th);
      const startX = e.pageX;
      const startWidth = th.offsetWidth;

      resizer.classList.add("resizing");

      function onMouseMove(e) {
        const newWidth = Math.max(60, startWidth + e.pageX - startX);
        th.style.width = newWidth + "px";
        table.querySelectorAll(`tbody tr`).forEach((row) => {
          const td = row.children[colIndex];
          if (td) td.style.width = newWidth + "px";
        });
      }

      function onMouseUp() {
        resizer.classList.remove("resizing");
        document.removeEventListener("mousemove", onMouseMove);
        document.removeEventListener("mouseup", onMouseUp);
      }

      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    });
  });

  tableViewerEl
    .querySelectorAll(".pin-btn, .pin-btn-placeholder")
    .forEach((btn) => {
      const tableName = btn.dataset.table;
      btn.addEventListener("click", () => {
        if (pinnedTables.has(tableName)) {
          pinnedTables.delete(tableName);
        } else {
          pinnedTables.add(tableName);
        }
        renderTableData();
      });
    });

  // Add hover handlers to swap icons
  tableViewerEl
    .querySelectorAll(".table-wrapper, .chart-wrapper")
    .forEach((wrapper) => {
      const btn = wrapper.querySelector(".pin-btn-placeholder");
      wrapper.addEventListener("mouseenter", () => {
        hoveredWrapper = wrapper;
        refreshCmdActionHighlights();
        if (btn) btn.innerHTML = SVG_ICONS.pin;
      });
      wrapper.addEventListener("mouseleave", () => {
        if (hoveredWrapper === wrapper) hoveredWrapper = null;
        refreshCmdActionHighlights();
        if (btn) btn.innerHTML = SVG_ICONS.table;
      });
    });

  tableViewerEl.querySelectorAll(".eye-btn").forEach((btn) => {
    const tableName = btn.dataset.table;
    btn.addEventListener("click", (event) => {
      if (event.altKey) return;
      const isCmdClick = event.metaKey || event.ctrlKey;
      if (isCmdClick) {
        const snapshot = snapshots.get(currentSnapshotId);
        if (!snapshot || !snapshot.tables[tableName]) return;
        // If already spotlighted, show all tables
        if (visibleTables.size === 1 && visibleTables.has(tableName)) {
          visibleTables = new Set(Object.keys(snapshot.tables));
        } else {
          const nextVisible = new Set([tableName]);
          for (const pinned of pinnedTables) {
            if (pinned !== tableName && snapshot.tables[pinned]) {
              nextVisible.add(pinned);
            }
          }
          visibleTables = nextVisible;
        }
      } else {
        visibleTables.delete(tableName);
      }
      renderTableList();
    });
    btn.addEventListener("mouseenter", () => {
      hoveredActionType = "hide";
      hoveredWrapper = btn.closest(".table-wrapper, .chart-wrapper");
      refreshCmdActionHighlights();
    });
    btn.addEventListener("mouseleave", () => {
      hoveredActionType = null;
      refreshCmdActionHighlights();
    });
  });

  tableViewerEl.querySelectorAll(".trash-table-btn").forEach((btn) => {
    const tableName = btn.dataset.table;
    btn.addEventListener("click", (event) => {
      event.stopPropagation();
      event.preventDefault();
      const snapshot = snapshots.get(currentSnapshotId);
      const isCmdClick = event.metaKey || event.ctrlKey;
      if (isCmdClick) {
        if (!snapshot) return;
        const others = Object.keys(snapshot.tables).filter(
          (name) => name !== tableName,
        );
        console.log(
          "CMD DELETE - keeping:",
          tableName,
          "dropping:",
          others,
        );
        if (others.length === 0) return;
        const nextVisible = new Set([tableName]);
        for (const pinned of pinnedTables) {
          if (pinned !== tableName) nextVisible.add(pinned);
        }
        visibleTables = nextVisible;
        dropTables(others, { protectedTables: [tableName] }).then(() => {
          visibleTables.add(tableName);
        });
      } else {
        dropTable(tableName);
      }
    });
    btn.addEventListener("mouseenter", () => {
      hoveredActionType = "delete";
      hoveredWrapper = btn.closest(".table-wrapper, .chart-wrapper");
      refreshCmdActionHighlights();
    });
    btn.addEventListener("mouseleave", () => {
      hoveredActionType = null;
      refreshCmdActionHighlights();
    });
  });

  refreshCmdActionHighlights();

  // Adjust padding based on content height
  requestAnimationFrame(() => adjustTableViewerPadding());
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

function computeChangedTables(oldSnapshot, newSnapshot) {
  if (!oldSnapshot) return new Set(Object.keys(newSnapshot.tables));

  const changed = new Set();
  const allTables = new Set([
    ...Object.keys(oldSnapshot.tables),
    ...Object.keys(newSnapshot.tables),
  ]);

  for (const tableName of allTables) {
    const oldTable = oldSnapshot.tables[tableName];
    const newTable = newSnapshot.tables[tableName];

    if (!oldTable || !newTable) {
      changed.add(tableName);
    } else {
      const oldHash = hashTableData(oldTable.rows);
      const newHash = hashTableData(newTable.rows);
      if (oldHash !== newHash) {
        changed.add(tableName);
      }
    }
  }

  return changed;
}

async function sendMessage(content) {
  showSidePanels();

  if (
    selectedMessageIndex !== -1 &&
    selectedMessageIndex < messages.length - 1
  ) {
    messages = messages.slice(0, selectedMessageIndex + 1);
  }
  selectedMessageIndex = -1;

  messages.push({ role: "user", content });

  // Add a placeholder message for status updates
  const placeholderIndex = messages.length;
  messages.push({
    role: "assistant",
    content: "",
    snapshotId: "pending-" + Date.now(),
    pending: true,
  });

  renderMessages();
  moveInputToBottom();
  setLoading(true);

  abortController = new AbortController();

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        conversationId,
        pinnedTables: [...pinnedTables],
        turnstileToken,
        messages: messages
          .filter((m) => m.role === "user")
          .map((m) => ({ role: m.role, content: m.content })),
      }),
      signal: abortController.signal,
    });

    if (!res.ok) {
      throw new Error(`Server error: ${res.status} ${res.statusText}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let data = null;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        if (line.startsWith("event: ")) {
          const eventType = line.slice(7);
          continue;
        }
        if (line.startsWith("data: ")) {
          const eventData = JSON.parse(line.slice(6));

          if (eventData.attempt !== undefined) {
            // Retry event - update placeholder message
            messages[placeholderIndex] = {
              role: "assistant",
              content: "",
              snapshotId: "retry-" + Date.now(),
              pending: true,
              retry: {
                attempt: eventData.attempt,
                maxRetries: eventData.maxRetries,
                error: eventData.error,
              },
            };
            renderMessages();
          } else if (eventData.snapshotId) {
            // Final result
            data = eventData;
          } else if (eventData.error) {
            // Error event
            throw new Error(eventData.error);
          }
        }
      }
    }

    if (!data) {
      throw new Error("No result received from server");
    }

    const previousSnapshot = snapshots.get(currentSnapshotId);

    snapshots.set(data.snapshotId, {
      sql: data.sql,
      tables: data.tables,
      execution: data.execution,
    });

    // Replace placeholder with final message
    messages[placeholderIndex] = {
      role: "assistant",
      content: formatSnapshotSummary(data),
      snapshotId: data.snapshotId,
      error: data.execution?.error,
    };

    previousSnapshotId = currentSnapshotId;
    currentSnapshotId = data.snapshotId;

    // Only show changed tables + pinned tables
    const changedTables = computeChangedTables(previousSnapshot, {
      tables: data.tables,
    });
    const baseTables =
      changedTables.size > 0
        ? changedTables
        : new Set(Object.keys(data.tables));
    // Always include pinned tables that still exist
    visibleTables = new Set([
      ...baseTables,
      ...[...pinnedTables].filter((t) => t in data.tables),
    ]);

    sortState = {};

    saveToLocalStorage();
    renderMessages();
    renderTableList();
  } catch (err) {
    if (err.name === "AbortError") {
      messages[placeholderIndex] = {
        role: "assistant",
        content: "",
        snapshotId: "aborted-" + Date.now(),
        error: "Request cancelled",
      };
    } else {
      const errorMsg = err.message.includes("timeout")
        ? "Request timed out"
        : err.message.includes("fetch")
          ? "Network error - check connection"
          : err.message;
      messages[placeholderIndex] = {
        role: "assistant",
        content: "",
        snapshotId: "error-" + Date.now(),
        error: errorMsg,
      };
    }
    renderMessages();
  } finally {
    abortController = null;
    setLoading(false);
    if (window.innerWidth > 768) {
      userInput.focus();
    }
    // Reset Turnstile for next request (tokens are single-use)
    if (window.turnstile) {
      turnstileToken = null;
      turnstile.reset("#turnstile-widget");
    }
  }
}

function stopRequest() {
  if (abortController) {
    abortController.abort();
  }
}

function autoResize() {
  userInput.style.height = "auto";
  userInput.style.height = Math.min(userInput.scrollHeight, 120) + "px";
}

userInput.addEventListener("input", autoResize);

userInput.addEventListener("focus", () => {
  if (window.innerWidth <= 768) {
    openMobileInputModal();
  }
});

userInput.addEventListener("blur", () => {
  if (window.innerWidth <= 768) {
    // Small delay to allow button clicks to register
    setTimeout(() => {
      if (!inputArea.contains(document.activeElement)) {
        closeMobileInputModal();
      }
    }, 100);
  }
});

sendBtn.addEventListener("click", (e) => {
  e.preventDefault();
  if (isLoading) {
    stopRequest();
    return;
  }
  const content = userInput.value.trim();
  if (!content) return;
  userInput.value = "";
  autoResize();
  sendMessage(content);
  closeMobileInputModal();
});

inputForm.addEventListener("submit", (e) => {
  e.preventDefault();
  if (isLoading) {
    stopRequest();
    return;
  }
  const content = userInput.value.trim();
  if (!content) return;
  userInput.value = "";
  autoResize();
  sendMessage(content);
  closeMobileInputModal();
});

userInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    inputForm.dispatchEvent(new Event("submit"));
  }
});

if (window.innerWidth > 768) {
  userInput.focus();
}

// Logo click handler
const logo = document.getElementById("logo");
logo.addEventListener("click", startNewConversation);

window.addEventListener("resize", () => {
  if (isChatPanelVisible()) {
    scrollMessagesToBottom();
  }
  if (window.innerWidth > 768) {
    closeMobileInputModal();
  }
  adjustTableViewerPadding();
});

// Eye tracking
const logoSvg = document.getElementById("logo-svg");
const leftPupil = document.getElementById("left-pupil");
const rightPupil = document.getElementById("right-pupil");

// Eye centers in SVG coordinates (computed from transforms)
// Left eye: -1 + (-5) + 18 = 12, 21 + 11.2522 + 14 = 46.25
// Right eye: 45.8934 + (-5) + 18 = 58.89, same y
const leftEyeX = 13;
const rightEyeX = 58.89;
const eyeY = 46.25;
const eyeRadius = 12;
const irisRadius = 9.27; // 7 * 1.32789
const maxOffset = eyeRadius - irisRadius; // ~2.73 - how far iris can move

// Center between both eyes for direction calculation
const eyesCenterX = (leftEyeX + rightEyeX) / 2;
const eyesCenterY = eyeY;

document.addEventListener("mousemove", (e) => {
  const rect = logoSvg.getBoundingClientRect();
  const scaleX = 100 / rect.width;
  const scaleY = 80 / rect.height;

  // Convert mouse to SVG coordinates
  const mouseX = (e.clientX - rect.left) * scaleX;
  const mouseY = (e.clientY - rect.top) * scaleY;

  // Calculate direction from eyes center to cursor
  const dx = mouseX - eyesCenterX;
  const dy = mouseY - eyesCenterY;
  const dist = Math.sqrt(dx * dx + dy * dy);

  // Normalize and scale by max offset
  let offsetX = 0,
    offsetY = 0;
  if (dist > 0) {
    offsetX = (dx / dist) * maxOffset;
    offsetY = (dy / dist) * maxOffset;
  }

  // Clamp: only allow right (positive X) and down (positive Y)
  offsetX = Math.max(0, offsetX);
  offsetY = Math.max(0, offsetY);

  // Apply same offset to both pupils
  leftPupil.setAttribute(
    "transform",
    `translate(${offsetX}, ${offsetY})`,
  );
  rightPupil.setAttribute(
    "transform",
    `translate(${offsetX}, ${offsetY})`,
  );
});
