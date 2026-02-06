import {
  type Component,
  For,
  Show,
  createSignal,
  createEffect,
  onMount,
  createMemo,
} from "solid-js";
import {
  messages,
  snapshots,
  selectedMessageIndex,
  mobileChatPanelOpen,
  hasShownPanels,
  startNewConversation,
  currentSnapshotId,
  hoveredSnapshotMessageIndex,
  setHoveredSnapshotMessageIndex,
} from "../stores/appStore";
import { selectSnapshot } from "../utils/api";
import {
  escapeHtml,
  filterDropStatements,
  getMessageSql,
  hashTableData,
} from "../utils/helpers";
import { SVG_ICONS } from "../utils/icons";

function isChatPanelVisible(): boolean {
  return window.innerWidth >= 1200 || mobileChatPanelOpen();
}

const ChatPanel: Component = () => {
  let messagesContainerRef: HTMLDivElement | undefined;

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
        "hidden-initially": !hasShownPanels(),
        "mobile-open": mobileChatPanelOpen(),
      }}
    >
      <div class="mobile-panel-heading">History</div>
      <div class="panel-content">
        <div
          id="messages"
          ref={messagesContainerRef}
          onMouseLeave={() => setHoveredSnapshotMessageIndex(-1)}
        >
          <button
            class="blank-slate-btn history-reset-btn"
            id="blank-slate-btn"
            onClick={startNewConversation}
          >
            <span>empty database</span>
          </button>
          <For each={messages}>
            {(msg, idx) => {
              const message = createMemo(() => messages[idx()] ?? msg);
              const isGreyedOut = createMemo(
                () =>
                  selectedMessageIndex() !== -1 &&
                  idx() > selectedMessageIndex(),
              );
              const precedesActiveSnapshot = createMemo(() => {
                const nextMsg = messages[idx() + 1];
                return (
                  !!nextMsg &&
                  nextMsg.role === "assistant" &&
                  !!nextMsg.snapshotId &&
                  nextMsg.snapshotId === currentSnapshotId()
                );
              });
              const isAssociatedHoveredMessage = createMemo(
                () => hoveredSnapshotMessageIndex() === idx() + 1,
              );

              if (message().role === "user") {
                const lineCount = message().content.split("\n").length;
                const charCount = message().content.length;
                const needsExpand = lineCount > 4 || charCount > 220;
                const isExpanded = () => expandedUser().has(idx());

                return (
                  <div
                    class="message user"
                    classList={{
                      "greyed-out":
                        !isAssociatedHoveredMessage() &&
                        (isGreyedOut() ||
                          (currentSnapshotId() !== null &&
                            !precedesActiveSnapshot())),
                    }}
                  >
                    <div class="user-message-row">
                      <div
                        class="user-text"
                        classList={{ expanded: isExpanded() }}
                        data-msg-idx={idx()}
                        innerHTML={escapeHtml(message().content)}
                      />
                    </div>
                    <Show when={needsExpand}>
                      <button
                        class="expand-btn expand-user"
                        data-msg-idx={idx()}
                        title="Expand"
                        onClick={() => toggleUserExpand(idx())}
                      >
                        {isExpanded() ? (
                          <SVG_ICONS.collapse />
                        ) : (
                          <SVG_ICONS.expand />
                        )}
                      </button>
                    </Show>
                  </div>
                );
              } else {
                // Assistant message
                const snapshot = createMemo(() => {
                  const snapshotId = message().snapshotId;
                  return snapshotId ? snapshots[snapshotId] : undefined;
                });
                const hasSnapshotData = createMemo(() => !!snapshot());
                const isPending = createMemo(
                  () => message().pending && !hasSnapshotData(),
                );
                const prevSnapshot = createMemo(() => {
                  for (let i = idx() - 1; i >= 0; i--) {
                    const prevMsg = messages[i];
                    if (
                      prevMsg &&
                      prevMsg.role === "assistant" &&
                      prevMsg.snapshotId
                    ) {
                      return snapshots[prevMsg.snapshotId];
                    }
                  }
                  return null;
                });
                const tableNames = createMemo(() =>
                  snapshot() ? Object.keys(snapshot()!.tables) : [],
                );
                const tableState = createMemo(() => {
                  const prev = prevSnapshot();
                  const current = snapshot();
                  const names = tableNames();
                  const prevTables = prev
                    ? new Set(Object.keys(prev.tables))
                    : new Set<string>();
                  const currentTables = new Set(names);

                  const newTables: string[] = [];
                  const updatedTables: string[] = [];
                  const existingTables: string[] = [];

                  for (const tableName of names) {
                    if (!prevTables.has(tableName)) {
                      newTables.push(tableName);
                    } else if (prev && current) {
                      const prevHash = hashTableData(
                        prev.tables[tableName]?.rows ?? [],
                      );
                      const currentHash = hashTableData(
                        current.tables[tableName]?.rows ?? [],
                      );
                      if (prevHash !== currentHash) {
                        updatedTables.push(tableName);
                      } else {
                        existingTables.push(tableName);
                      }
                    }
                  }

                  const removedTables = [...prevTables].filter(
                    (t): t is string => !currentTables.has(t),
                  );

                  return {
                    newTables,
                    updatedTables,
                    existingTables,
                    removedTables,
                  };
                });

                const isActive = createMemo(
                  () =>
                    !!message().snapshotId &&
                    message().snapshotId === currentSnapshotId(),
                );

                const filteredSql = createMemo(() =>
                  filterDropStatements(getMessageSql(message(), snapshots)),
                );
                const isSqlExpanded = () => expandedSql().has(idx());

                return (
                  <Show
                    when={isPending()}
                    fallback={
                      <div
                        class="message assistant"
                        classList={{
                          active: isActive(),
                          "greyed-out": isGreyedOut(),
                        }}
                        data-snapshot-id={message().snapshotId}
                        data-msg-index={idx()}
                        onMouseEnter={() =>
                          setHoveredSnapshotMessageIndex(idx())
                        }
                        onMouseLeave={() =>
                          setHoveredSnapshotMessageIndex(-1)
                        }
                        onClick={() => {
                          const snapshotId = message().snapshotId;
                          if (snapshotId) handleMessageClick(snapshotId, idx());
                        }}
                      >
                        <span
                          class="message-role-icon snapshot-message-icon"
                          aria-hidden="true"
                        >
                          <SVG_ICONS.dbIcon />
                        </span>
                        <div class="snapshot-card">
                          <Show when={!snapshot()}>
                            <div class="error">
                              Snapshot missing for {message().snapshotId}
                            </div>
                          </Show>
                          <Show
                            when={
                              tableState().newTables.length > 0 ||
                              tableState().updatedTables.length > 0 ||
                              tableState().existingTables.length > 0 ||
                              tableState().removedTables.length > 0
                            }
                          >
                            <div class="snapshot-tables">
                              <For each={tableState().newTables}>
                                {(t) => (
                                  <span class="table-badge new-table">{t}</span>
                                )}
                              </For>
                              <For each={tableState().updatedTables}>
                                {(t) => (
                                  <span class="table-badge updated-table">
                                    {t}
                                  </span>
                                )}
                              </For>
                              <For each={tableState().existingTables}>
                                {(t) => (
                                  <span class="table-badge existing-table">
                                    {t}
                                  </span>
                                )}
                              </For>
                              <For each={tableState().removedTables}>
                                {(t) => (
                                  <span class="table-badge removed-table">
                                    {t}
                                  </span>
                                )}
                              </For>
                            </div>
                          </Show>
                          <Show when={filteredSql()}>
                            <div
                              class="snapshot-sql"
                              classList={{ expanded: isSqlExpanded() }}
                              data-msg-idx={idx()}
                              innerHTML={escapeHtml(filteredSql())}
                            />
                            <button
                              class="expand-btn expand-sql"
                              data-msg-idx={idx()}
                              title={isSqlExpanded() ? "Hide SQL" : "Show SQL"}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleSqlExpand(idx());
                              }}
                            >
                              <SVG_ICONS.code />
                            </button>
                          </Show>
                          <Show
                            when={
                              message().error || snapshot()?.execution?.error
                            }
                          >
                            <div class="error">
                              {message().error || snapshot()?.execution?.error}
                            </div>
                          </Show>
                        </div>
                      </div>
                    }
                  >
                    <Show
                      when={message().retry}
                      fallback={
                        <div
                          class="message assistant pending"
                          classList={{ "greyed-out": isGreyedOut() }}
                        >
                          <span
                            class="message-role-icon snapshot-message-icon"
                            aria-hidden="true"
                          >
                            <SVG_ICONS.dbIcon />
                          </span>
                          <div class="snapshot-card">
                            <div class="generating-indicator">
                              <span class="generating-spinner" />
                              <span>Generating...</span>
                            </div>
                          </div>
                        </div>
                      }
                    >
                      <div
                        class="message assistant pending"
                        classList={{ "greyed-out": isGreyedOut() }}
                      >
                        <span
                          class="message-role-icon snapshot-message-icon"
                          aria-hidden="true"
                        >
                          <SVG_ICONS.dbIcon />
                        </span>
                        <div class="snapshot-card">
                          <div class="retry-indicator">
                            <span class="retry-spinner" />
                            <span>
                              Retrying (attempt {message().retry!.attempt}/
                              {message().retry!.maxRetries})
                            </span>
                          </div>
                        </div>
                      </div>
                    </Show>
                  </Show>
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
