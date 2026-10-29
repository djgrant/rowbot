import { For, Show, createMemo, createSignal, type Component } from "solid-js";
import {
  currentSnapshotId,
  hoveredSnapshotMessageIndex,
  messages,
  selectedMessageIndex,
  setHoveredSnapshotMessageIndex,
  snapshots,
  startNewConversation,
} from "../stores/appStore";
import { selectSnapshot } from "../utils/api";
import { SVG_ICONS } from "../utils/icons";
import {
  escapeHtml,
  filterDropStatements,
  getMessageSql,
  hashTableData,
} from "../utils/helpers";

interface HistoryListProps {
  showSqlButton?: boolean;
  enableUserExpand?: boolean;
}

const HistoryList: Component<HistoryListProps> = (props) => {
  const showSqlButton = () => props.showSqlButton ?? true;
  const enableUserExpand = () => props.enableUserExpand ?? true;

  const hasSnapshotHistory = createMemo(() =>
    messages.some((msg) => msg.role === "assistant" && !!msg.snapshotId),
  );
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
      class="history-list"
      onMouseLeave={() => setHoveredSnapshotMessageIndex(-1)}
    >
      <button
        class="blank-slate-btn history-reset-btn"
        id="blank-slate-btn"
        onClick={startNewConversation}
      >
        <span class="history-reset-icon" aria-hidden="true">
          <SVG_ICONS.dbIcon />
        </span>
        <span class="history-reset-capsule">empty database</span>
      </button>

      <Show when={!hasSnapshotHistory()}>
        <div class="empty-state">Snapshots will appear after each SQL response.</div>
      </Show>

      <For each={messages}>
        {(msg, idx) => {
          const message = createMemo(() => messages[idx()] ?? msg);
          const isGreyedOut = createMemo(
            () => selectedMessageIndex() !== -1 && idx() > selectedMessageIndex(),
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
                class="chat-bubble-entry"
                classList={{
                  "greyed-out":
                    !isAssociatedHoveredMessage() &&
                    (isGreyedOut() ||
                      (currentSnapshotId() !== null &&
                        !precedesActiveSnapshot())),
                }}
              >
                <div
                  class="user-message-row"
                  classList={{ truncated: needsExpand && !isExpanded() }}
                >
                  <div
                    class="user-text"
                    classList={{ expanded: isExpanded() }}
                    data-msg-idx={idx()}
                    innerHTML={escapeHtml(message().content)}
                  />
                </div>
                <Show when={enableUserExpand() && needsExpand}>
                  <button
                    class="expand-btn expand-user"
                    data-msg-idx={idx()}
                    title={isExpanded() ? "Collapse" : "Expand"}
                    onClick={() => toggleUserExpand(idx())}
                  >
                    {isExpanded() ? <SVG_ICONS.collapse /> : <SVG_ICONS.expand />}
                  </button>
                </Show>
              </div>
            );
          }

          const snapshot = createMemo(() => {
            const snapshotId = message().snapshotId;
            return snapshotId ? snapshots[snapshotId] : undefined;
          });
          const hasSnapshotData = createMemo(() => !!snapshot());
          const isPending = createMemo(() => message().pending && !hasSnapshotData());
          const previousSnapshot = createMemo(() => {
            for (let i = idx() - 1; i >= 0; i--) {
              const prevMsg = messages[i];
              if (prevMsg && prevMsg.role === "assistant" && prevMsg.snapshotId) {
                return snapshots[prevMsg.snapshotId];
              }
            }
            return null;
          });

          const tableNames = createMemo(() =>
            snapshot() ? Object.keys(snapshot()!.tables) : [],
          );

          const tableState = createMemo(() => {
            const prev = previousSnapshot();
            const current = snapshot();
            const names = tableNames();
            const prevTables = prev ? new Set(Object.keys(prev.tables)) : new Set<string>();
            const currentTables = new Set(names);

            const newTables: string[] = [];
            const updatedTables: string[] = [];
            const existingTables: string[] = [];

            for (const tableName of names) {
              if (!prevTables.has(tableName)) {
                newTables.push(tableName);
              } else if (prev && current) {
                const prevHash = hashTableData(prev.tables[tableName]?.rows ?? []);
                const currentHash = hashTableData(current.tables[tableName]?.rows ?? []);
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
              !!message().snapshotId && message().snapshotId === currentSnapshotId(),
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
                  class="snapshot-entry"
                  classList={{
                    active: isActive(),
                    "greyed-out": isGreyedOut(),
                  }}
                  data-snapshot-id={message().snapshotId}
                  data-msg-index={idx()}
                  onMouseEnter={() => setHoveredSnapshotMessageIndex(idx())}
                  onMouseLeave={() => setHoveredSnapshotMessageIndex(-1)}
                  onClick={() => {
                    const snapshotId = message().snapshotId;
                    if (snapshotId) selectSnapshot(snapshotId, idx());
                  }}
                >
                  <div class="snapshot-meta">
                    <span class="message-role-icon snapshot-message-icon" aria-hidden="true">
                      <SVG_ICONS.dbIcon />
                    </span>
                  </div>
                  <div class="snapshot-card">
                    <Show when={showSqlButton() && filteredSql()}>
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
                    <Show when={!snapshot()}>
                      <div class="error">Snapshot missing for {message().snapshotId}</div>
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
                          {(t) => <span class="table-badge new-table">{t}</span>}
                        </For>
                        <For each={tableState().updatedTables}>
                          {(t) => <span class="table-badge updated-table">{t}</span>}
                        </For>
                        <For each={tableState().existingTables}>
                          {(t) => <span class="table-badge existing-table">{t}</span>}
                        </For>
                        <For each={tableState().removedTables}>
                          {(t) => <span class="table-badge removed-table">{t}</span>}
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
                    </Show>

                    <Show when={message().error || snapshot()?.execution?.error}>
                      <div class="error">
                        {message().error || snapshot()?.execution?.error}
                      </div>
                    </Show>

                    <Show when={message().sources}>
                      {(sources) => (
                        <div class="snapshot-sources">
                          <span class="snapshot-sources-label">Sources</span>
                          <For each={sources()}>
                            {(source) => (
                              <a
                                class="source-link"
                                href={source.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {source.title}
                              </a>
                            )}
                          </For>
                        </div>
                      )}
                    </Show>
                  </div>
                </div>
              }
            >
              <Show
                when={message().retry}
                fallback={
                  <div class="snapshot-entry pending" classList={{ "greyed-out": isGreyedOut() }}>
                    <div class="snapshot-meta">
                      <span class="message-role-icon snapshot-message-icon" aria-hidden="true">
                        <SVG_ICONS.dbIcon />
                      </span>
                    </div>
                    <div class="snapshot-card">
                      <div class="generating-indicator">
                        <span class="generating-spinner" />
                        <Show when={message().researching} fallback={<span>Generating...</span>}>
                          {(terms) => <span>Reading Wikipedia: {terms().join(", ")}...</span>}
                        </Show>
                      </div>
                    </div>
                  </div>
                }
              >
                <div class="snapshot-entry pending" classList={{ "greyed-out": isGreyedOut() }}>
                  <div class="snapshot-meta">
                    <span class="message-role-icon snapshot-message-icon" aria-hidden="true">
                      <SVG_ICONS.dbIcon />
                    </span>
                  </div>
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
        }}
      </For>
    </div>
  );
};

export default HistoryList;
