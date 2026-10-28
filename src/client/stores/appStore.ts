import { createSignal, createEffect, createRoot, on } from 'solid-js';
import { createStore } from 'solid-js/store';

export interface Message {
  role: 'user' | 'assistant';
  content: string;
  snapshotId?: string;
  error?: string;
  pending?: boolean;
  /** Wikipedia search terms being fetched before the SQL is written. */
  researching?: string[];
  /** Tables drawn so far while the SQL streams in. */
  drawing?: string[];
  /** Set once the base tables are written and the panels are being drawn from them. */
  designing?: boolean;
  /** Wikipedia articles the model was given for this turn. */
  sources?: Array<{ title: string; url: string }>;
  retry?: {
    attempt: number;
    maxRetries: number;
    error?: string;
  };
}

export interface TableData {
  schema: Array<{ name: string; type: string; pk?: number }>;
  rows: Array<Record<string, any>>;
  foreignKeys?: Array<{ from: string; table: string; to: string }>;
}

export interface Snapshot {
  sql: string;
  tables: Record<string, TableData>;
  execution?: {
    success: boolean;
    error?: string;
  };
  /** Wikipedia URLs keyed by the cell text they link. */
  links?: Record<string, string>;
}

// Global state
export const [conversationId, setConversationId] = createSignal(crypto.randomUUID());
export const [messages, setMessages] = createStore<Message[]>([]);
export const [snapshots, setSnapshots] = createStore<Record<string, Snapshot>>({});
export const [turnstileToken, setTurnstileToken] = createSignal<string | null>(null);
export const [currentSnapshotId, setCurrentSnapshotId] = createSignal<string | null>(null);
export const [previousSnapshotId, setPreviousSnapshotId] = createSignal<string | null>(null);
export const [visibleTables, setVisibleTables] = createSignal(new Set<string>());
export const [pinnedTables, setPinnedTables] = createSignal(new Set<string>());
export const [sortState, setSortState] = createStore<Record<string, { column: string; direction: 'asc' | 'desc' }>>({});
export const [isLoading, setIsLoading] = createSignal(false);
export const [selectedMessageIndex, setSelectedMessageIndex] = createSignal(-1);
export const [hoveredSnapshotMessageIndex, setHoveredSnapshotMessageIndex] =
  createSignal(-1);
export const [hasShownPanels, setHasShownPanels] = createSignal(false);
export const [desktopTablesPanelVisible, setDesktopTablesPanelVisible] =
  createSignal(false);
export const [desktopHistoryPanelVisible, setDesktopHistoryPanelVisible] =
  createSignal(false);
export const [chartInstances, setChartInstances] = createStore<Record<string, any>>({});

// UI state
export const [cmdActive, setCmdActive] = createSignal(false);
export const [hoveredWrapper, setHoveredWrapper] = createSignal<HTMLElement | null>(null);
export const [hoveredActionType, setHoveredActionType] = createSignal<'hide' | 'delete' | null>(null);
export const [hintState, setHintState] = createStore({ hover: false, cmd: false, alt: false });
export const [rememberedInputState, setRememberedInputState] = createSignal<string | null>(null);

// Dynamic padding for table viewer
export const [tableViewerPadding, setTableViewerPadding] = createSignal('24px');

// Input area positioning
export const [inputAreaClass, setInputAreaClass] = createSignal('centered');

// Input value (shared for welcome screen visibility)
export const [inputValue, setInputValue] = createSignal('');

// Welcome screen hidden state
export const [welcomeHidden, setWelcomeHidden] = createSignal(false);

// Mobile state
export const [mobileTablePanelOpen, setMobileTablePanelOpen] = createSignal(false);
export const [mobileChatPanelOpen, setMobileChatPanelOpen] = createSignal(false);
export const [mobileInputOpen, setMobileInputOpen] = createSignal(false);

// View mode for table/graph/infographic toggle
export const [viewMode, setViewMode] = createSignal<'table' | 'graph' | 'infographic'>('infographic');
export const SIDEBAR_AUTO_OPEN_BREAKPOINT = 1200;

// Hovered ref chip - for highlighting target row
export const [hoveredRef, setHoveredRef] = createSignal<{ table: string; column: string; value: string } | null>(null);

// Turnstile callback (exposed globally)
if (typeof window !== 'undefined') {
  (window as any).onTurnstileSuccess = (token: string) => {
    setTurnstileToken(token);
  };
}

// Functions
export function startNewConversation() {
  // Destroy all chart instances before clearing state
  for (const tableName of Object.keys(chartInstances)) {
    if (chartInstances[tableName]) {
      chartInstances[tableName].destroy();
    }
  }
  
  setConversationId(crypto.randomUUID());
  setMessages([]);
  setSnapshots({});
  setCurrentSnapshotId(null);
  setPreviousSnapshotId(null);
  setVisibleTables(new Set<string>());
  setPinnedTables(new Set<string>());
  setSortState({});
  setChartInstances({});
  setSelectedMessageIndex(-1);
  setHoveredSnapshotMessageIndex(-1);
  setDesktopPanelVisibility(false, false);
  setMobileTablePanelOpen(false);
  setMobileChatPanelOpen(false);
  setInputAreaClass('centered');
  setViewMode('infographic');
  setInputValue('');
  setWelcomeHidden(false);

  if (typeof window !== 'undefined') {
    requestAnimationFrame(() => {
      const input = document.getElementById('user-input') as HTMLTextAreaElement | null;
      input?.focus();
    });
  }
}

export function setDesktopPanelVisibility(
  tablesVisible: boolean,
  historyVisible: boolean,
) {
  setDesktopTablesPanelVisible(tablesVisible);
  setDesktopHistoryPanelVisible(historyVisible);
  setHasShownPanels(tablesVisible || historyVisible);
}

// The infographic takes the full width, so sidebars only open on request.
function canAutoOpenSidebars() {
  if (viewMode() === 'infographic') return false;
  return typeof window === "undefined" || window.innerWidth >= SIDEBAR_AUTO_OPEN_BREAKPOINT;
}

export function showSidePanels() {
  if (!canAutoOpenSidebars()) return;
  setDesktopPanelVisibility(true, true);
}

export function showHistoryPanel() {
  if (!canAutoOpenSidebars()) return;
  setDesktopHistoryPanelVisible(true);
  setHasShownPanels(true);
}

export function adjustTableViewerPadding() {
  if (window.innerWidth <= 768) return;
  
  const inputArea = document.getElementById('input-area');
  const tableViewer = document.getElementById('table-viewer');
  if (!inputArea || !tableViewer) return;
  
  const inputRect = inputArea.getBoundingClientRect();
  const contentHeight = tableViewer.scrollHeight;
  const availableSpace = inputRect.top - 14;
  
  if (contentHeight > availableSpace) {
    setTableViewerPadding('172px');
  } else {
    setTableViewerPadding('24px');
  }
}

export function saveToLocalStorage() {
  const data = {
    messages: messages,
    snapshots: Object.entries(snapshots),
    currentSnapshotId: currentSnapshotId(),
  };
  localStorage.setItem(
    `sql-transponder-${conversationId()}`,
    JSON.stringify(data)
  );
}

// Auto-save effect scoped to its own root so the tracker can be disposed cleanly
if (typeof window !== 'undefined') {
  createRoot(() => {
    createEffect(() => {
      const id = conversationId();
      const msgs = messages;
      const snaps = snapshots;
      const current = currentSnapshotId();

      if (msgs.length > 0 || Object.keys(snaps).length > 0) {
        saveToLocalStorage();
      }
    });

    createEffect(
      on(viewMode, (mode) => {
        if (mode === 'infographic') setDesktopPanelVisibility(false, false);
      }, { defer: true }),
    );
  });
}
