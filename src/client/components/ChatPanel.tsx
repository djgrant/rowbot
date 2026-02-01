import { type Component, For, Show, createSignal, createEffect, onMount } from 'solid-js';
import {
  messages,
  snapshots,
  selectedMessageIndex,
  mobileChatPanelOpen,
  hasShownPanels,
  startNewConversation,
  currentSnapshotId,
} from '../stores/appStore';
import { selectSnapshot } from '../utils/api';
import { escapeHtml, filterDropStatements, getMessageSql, hashTableData } from '../utils/helpers';
import { SVG_ICONS } from '../utils/icons';

function isChatPanelVisible(): boolean {
  return window.innerWidth >= 1200 || mobileChatPanelOpen();
}

const ChatPanel: Component = () => {
  let messagesContainerRef: HTMLDivElement | undefined;

  const activeIndex = () => {
    if (selectedMessageIndex() !== -1) return selectedMessageIndex();
    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i];
      if (msg && msg.role === 'assistant' && msg.snapshotId) {
        return i;
      }
    }
    return -1;
  };

  const scrollToBottom = () => {
    if (!isChatPanelVisible()) return;
    const container = messagesContainerRef?.parentElement;
    if (container) {
      container.scrollTo({ top: container.scrollHeight });
    }
  };

  // Scroll to bottom when messages change
  createEffect(() => {
    const _ = messages.length; // Track message count
    scrollToBottom();
  });

  // Scroll when mobile panel opens
  createEffect(() => {
    if (mobileChatPanelOpen()) {
      requestAnimationFrame(scrollToBottom);
    }
  });

  const handleMessageClick = (snapshotId: string, msgIndex: number) => {
    selectSnapshot(snapshotId, msgIndex);
  };

  const [expandedSql, setExpandedSql] = createSignal<Set<number>>(new Set());
  const [expandedUser, setExpandedUser] = createSignal<Set<number>>(new Set());

  const toggleSqlExpand = (idx: number) => {
    setExpandedSql((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) {
        next.delete(idx);
      } else {
        next.add(idx);
      }
      return next;
    });
  };

  const toggleUserExpand = (idx: number) => {
    setExpandedUser((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) {
        next.delete(idx);
      } else {
        next.add(idx);
      }
      return next;
    });
  };

  return (
    <div
      id="chat-panel"
      class="panel side-panel"
      classList={{
        'hidden-initially': !hasShownPanels(),
        'mobile-open': mobileChatPanelOpen(),
      }}
    >
      <div class="mobile-panel-heading">
        <SVG_ICONS.logsIcon />
        Log
      </div>
      <div class="panel-content">
        <div id="messages" ref={messagesContainerRef}>
          <button class="blank-slate-btn" id="blank-slate-btn" onClick={startNewConversation}>
            <span>empty database</span>
          </button>
          <For each={messages}>
            {(msg, idx) => {
              const isGreyedOut = selectedMessageIndex() !== -1 && idx() > selectedMessageIndex();

              if (msg.role === 'user') {
                const lineCount = msg.content.split('\n').length;
                const charCount = msg.content.length;
                const needsExpand = lineCount > 5 || charCount > 300;
                const isExpanded = expandedUser().has(idx());

                return (
                  <div class="message user" classList={{ 'greyed-out': isGreyedOut }}>
                    <div
                      class="user-text"
                      classList={{ expanded: isExpanded }}
                      data-msg-idx={idx()}
                      innerHTML={escapeHtml(msg.content)}
                    />
                    <Show when={needsExpand}>
                      <button
                        class="expand-btn expand-user"
                        data-msg-idx={idx()}
                        title="Expand"
                        onClick={() => toggleUserExpand(idx())}
                      >
                        {isExpanded ? <SVG_ICONS.collapse /> : <SVG_ICONS.expand />}
                      </button>
                    </Show>
                  </div>
                );
              } else {
                // Assistant message
                if (msg.pending) {
                  if (msg.retry) {
                    return (
                      <div class="retry-indicator">
                        <span class="retry-spinner" />
                        <span>
                          Retrying (attempt {msg.retry.attempt}/{msg.retry.maxRetries})
                        </span>
                      </div>
                    );
                  } else {
                    return (
                      <div class="generating-indicator">
                        <span class="generating-spinner" />
                        <span>Generating...</span>
                      </div>
                    );
                  }
                }

                const snapshot = snapshots[msg.snapshotId!];
                const isActive = idx() === activeIndex();
                const tableNames = snapshot ? Object.keys(snapshot.tables) : [];

                // Determine table states
                let prevSnapshot: typeof snapshot | null = null;
                for (let i = idx() - 1; i >= 0; i--) {
                  const prevMsg = messages[i];
                  if (prevMsg && prevMsg.role === 'assistant' && prevMsg.snapshotId) {
                    prevSnapshot = snapshots[prevMsg.snapshotId];
                    break;
                  }
                }

                const prevTables = prevSnapshot ? new Set(Object.keys(prevSnapshot.tables)) : new Set<string>();
                const currentTables = new Set(tableNames);

                const newTables: string[] = [];
                const updatedTables: string[] = [];
                const existingTables: string[] = [];

                for (const tableName of tableNames) {
                  if (!prevTables.has(tableName)) {
                    newTables.push(tableName);
                  } else if (prevSnapshot && snapshot) {
                    const prevHash = hashTableData(prevSnapshot.tables[tableName]?.rows ?? []);
                    const currentHash = hashTableData(snapshot.tables[tableName]?.rows ?? []);
                    if (prevHash !== currentHash) {
                      updatedTables.push(tableName);
                    } else {
                      existingTables.push(tableName);
                    }
                  }
                }

                const removedTables = [...prevTables].filter((t): t is string => !currentTables.has(t));
                const rawSql = getMessageSql(msg, snapshots);
                const filteredSql = filterDropStatements(rawSql);
                const isSqlExpanded = expandedSql().has(idx());

                return (
                  <div
                    class="message assistant"
                    classList={{ active: isActive, 'greyed-out': isGreyedOut }}
                    data-snapshot-id={msg.snapshotId}
                    data-msg-index={idx()}
                    onClick={() => msg.snapshotId && handleMessageClick(msg.snapshotId, idx())}
                  >
                    <div class="snapshot-card">
                      <Show
                        when={
                          newTables.length > 0 ||
                          updatedTables.length > 0 ||
                          existingTables.length > 0 ||
                          removedTables.length > 0
                        }
                      >
                        <div class="snapshot-tables">
                          <For each={newTables}>
                            {(t) => <span class="table-badge new-table">{t}</span>}
                          </For>
                          <For each={updatedTables}>
                            {(t) => <span class="table-badge updated-table">{t}</span>}
                          </For>
                          <For each={existingTables}>
                            {(t) => <span class="table-badge existing-table">{t}</span>}
                          </For>
                          <For each={removedTables}>
                            {(t) => <span class="table-badge removed-table">{t}</span>}
                          </For>
                        </div>
                      </Show>
                      <Show when={filteredSql}>
                        <button
                          class="expand-btn expand-sql"
                          data-msg-idx={idx()}
                          title={isSqlExpanded ? 'Hide SQL' : 'Show SQL'}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSqlExpand(idx());
                          }}
                        >
                          {isSqlExpanded ? <SVG_ICONS.collapse /> : <SVG_ICONS.expand />}
                          <span>SQL</span>
                        </button>
                        <div
                          class="snapshot-sql"
                          classList={{ expanded: isSqlExpanded }}
                          data-msg-idx={idx()}
                          innerHTML={escapeHtml(filteredSql)}
                        />
                      </Show>
                      <Show when={msg.error || snapshot?.execution?.error}>
                        <div class="error">
                          {msg.error || snapshot?.execution?.error}
                        </div>
                      </Show>
                    </div>
                  </div>
                );
              }
            }}
          </For>
        </div>
      </div>
    </div>
  );
};

export default ChatPanel;
