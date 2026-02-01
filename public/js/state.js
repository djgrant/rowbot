// ========================================
// Application State Management
// ========================================

export const state = {
  conversationId: crypto.randomUUID(),
  messages: [],
  snapshots: new Map(),
  tableHashes: new Map(),
  turnstileToken: null,
  currentSnapshotId: null,
  previousSnapshotId: null,
  visibleTables: new Set(),
  pinnedTables: new Set(),
  sortState: {},
  abortController: null,
  isLoading: false,
  selectedMessageIndex: -1,
  hasShownPanels: false,
  rememberedInputState: null,
  thinkingInterval: null,
  cmdActive: false,
  hoveredWrapper: null,
  hoveredActionType: null,
  chartInstances: new Map(),
};

export function onTurnstileSuccess(token) {
  state.turnstileToken = token;
}

export function resetState() {
  state.conversationId = crypto.randomUUID();
  state.messages = [];
  state.snapshots.clear();
  state.tableHashes.clear();
  state.currentSnapshotId = null;
  state.previousSnapshotId = null;
  state.visibleTables.clear();
  state.pinnedTables.clear();
  state.sortState = {};
  state.selectedMessageIndex = -1;
  state.hasShownPanels = false;
}

export function showSidePanels() {
  if (!state.hasShownPanels) {
    state.hasShownPanels = true;
    return true;
  }
  return false;
}

export function saveToLocalStorage() {
  const data = {
    messages: state.messages,
    snapshots: Array.from(state.snapshots.entries()),
    currentSnapshotId: state.currentSnapshotId,
  };
  localStorage.setItem(
    `sql-transponder-${state.conversationId}`,
    JSON.stringify(data),
  );
}
