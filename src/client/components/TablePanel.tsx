import {
  type Component,
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
} from "solid-js";
import {
  messages,
  snapshots,
  currentSnapshotId,
  visibleTables,
  setVisibleTables,
  hasShownPanels,
  desktopTablesPanelVisible,
  desktopHistoryPanelVisible,
  mobileTablePanelOpen,
  setHintState,
  hintState,
  cmdActive,
  hoveredWrapper,
  hoveredActionType,
  selectedMessageIndex,
  hoveredSnapshotMessageIndex,
  setHoveredSnapshotMessageIndex,
  startNewConversation,
} from "../stores/appStore";
import { dropTable, dropTables, selectSnapshot } from "../utils/api";
import { SVG_ICONS } from "../utils/icons";
import {
  escapeHtml,
  filterDropStatements,
  getMessageSql,
  getTableColor,
  hashTableData,
} from "../utils/helpers";


const TablePanel: Component = () => {
  const SIDEBAR_WIDTH_KEY = "rowbot-right-sidebar-width";
  const DEFAULT_SIDEBAR_WIDTH = 360;
  const MIN_SIDEBAR_WIDTH = 280;
  const MAX_SIDEBAR_WIDTH = 640;

  const clampSidebarWidth = (width: number) =>
    Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, width));

  const getInitialSidebarWidth = () => {
    if (typeof window === "undefined") return DEFAULT_SIDEBAR_WIDTH;
    const stored = window.localStorage.getItem(SIDEBAR_WIDTH_KEY);
    if (!stored) return DEFAULT_SIDEBAR_WIDTH;
    const parsed = Number.parseInt(stored, 10);
    if (!Number.isFinite(parsed)) return DEFAULT_SIDEBAR_WIDTH;
    return clampSidebarWidth(parsed);
  };

  const snapshot = () => snapshots[currentSnapshotId()!];
  const bothPanelsVisible = createMemo(
    () => desktopTablesPanelVisible() && desktopHistoryPanelVisible(),
  );
  const tables = () => {
    const snap = snapshot();
    return snap ? Object.entries(snap.tables) : [];
  };

  const hasSnapshotHistory = createMemo(() =>
    messages.some((msg) => msg.role === "assistant" && !!msg.snapshotId),
  );

  const handleTableClick = (e: MouseEvent, tableName: string) => {
    if (e.altKey) return;

    if (e.metaKey || e.ctrlKey) {
      const snap = snapshot();
      if (visibleTables().size === 1 && visibleTables().has(tableName)) {
        setVisibleTables(new Set(Object.keys(snap?.tables || {})));
      } else {
        setVisibleTables(new Set([tableName]));
      }
    } else {
      setVisibleTables((prev) => {
        const next = new Set(prev);
        if (next.has(tableName)) {
          if (next.size > 1) {
            next.delete(tableName);
          }
        } else {
          next.add(tableName);
        }
        return next;
      });
    }
  };

  const handleTrashClick = (e: MouseEvent, tableName: string) => {
    e.stopPropagation();
    const isCmdClick = e.metaKey || e.ctrlKey;
    const snap = snapshot();

    if (isCmdClick && snap) {
      const others = Object.keys(snap.tables).filter(
        (name) => name !== tableName,
      );
      if (others.length === 0) return;
      setVisibleTables(new Set([tableName]));
      dropTables(others, { protectedTables: [tableName] });
    } else {
      dropTable(tableName);
    }
  };

  const handleMouseOver = () => {
    if (isResizing() || isSidebarWidthResizing()) return;
    setHintState("hover", true);
  };

  const handleMouseOut = (e: MouseEvent) => {
    if (isResizing() || isSidebarWidthResizing()) return;
    if (
      !e.relatedTarget ||
      !(e.relatedTarget as HTMLElement).closest(".table-item")
    ) {
      setHintState("hover", false);
    }
  };

  const getTrashBtnClass = (tableName: string) => {
    const base = "trash-btn";
    if (!cmdActive() || !hoveredWrapper() || hoveredActionType() !== "delete")
      return base;
    const hoveredTable = hoveredWrapper()
      ?.querySelector(".trash-action")
      ?.getAttribute("data-table");
    if (hoveredTable === tableName) return `${base} cmd-deemphasized`;
    return `${base} cmd-highlight`;
  };

  const [expandedSql, setExpandedSql] = createSignal<Set<number>>(new Set());
  const [tablesPanelSize, setTablesPanelSize] = createSignal(38);
  const [isResizing, setIsResizing] = createSignal(false);
  const [sidebarWidth, setSidebarWidth] = createSignal(getInitialSidebarWidth());
  const [isSidebarWidthResizing, setIsSidebarWidthResizing] = createSignal(false);
  let sidebarDockRef: HTMLDivElement | undefined;
  let moveHandler: ((e: MouseEvent) => void) | undefined;
  let upHandler: ((e: MouseEvent) => void) | undefined;
  let widthMoveHandler: ((e: MouseEvent) => void) | undefined;
  let widthUpHandler: ((e: MouseEvent) => void) | undefined;

  const stopResizing = () => {
    if (moveHandler) window.removeEventListener("mousemove", moveHandler);
    if (upHandler) window.removeEventListener("mouseup", upHandler);
    moveHandler = undefined;
    upHandler = undefined;
    setIsResizing(false);
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    document.body.classList.remove("resize-in-progress");
  };

  const stopSidebarWidthResizing = () => {
    if (widthMoveHandler)
      window.removeEventListener("mousemove", widthMoveHandler);
    if (widthUpHandler) window.removeEventListener("mouseup", widthUpHandler);
    widthMoveHandler = undefined;
    widthUpHandler = undefined;
    setIsSidebarWidthResizing(false);
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    document.body.classList.remove("resize-in-progress");
  };

  onCleanup(() => {
    stopResizing();
    stopSidebarWidthResizing();
  });

  createEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.style.setProperty(
      "--right-sidebar-width",
      `${sidebarWidth()}px`,
    );
  });

  const startResizing = (e: MouseEvent) => {
    if (!sidebarDockRef || window.innerWidth <= 768 || !bothPanelsVisible()) return;
    e.preventDefault();
    setIsResizing(true);
    setHintState("hover", false);
    document.body.classList.add("resize-in-progress");
    document.body.style.cursor = "row-resize";
    document.body.style.userSelect = "none";

    moveHandler = (event: MouseEvent) => {
      if (!sidebarDockRef) return;
      const rect = sidebarDockRef.getBoundingClientRect();
      const raw = ((rect.bottom - event.clientY) / rect.height) * 100;
      const clamped = Math.max(20, Math.min(75, raw));
      setTablesPanelSize(clamped);
    };

    upHandler = () => {
      stopResizing();
    };

    window.addEventListener("mousemove", moveHandler);
    window.addEventListener("mouseup", upHandler);
  };

  const startSidebarWidthResizing = (e: MouseEvent) => {
    if (window.innerWidth <= 768) return;
    e.preventDefault();
    setHintState("hover", false);
    setIsSidebarWidthResizing(true);
    document.body.classList.add("resize-in-progress");
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    widthMoveHandler = (event: MouseEvent) => {
      const rawWidth = window.innerWidth - event.clientX;
      setSidebarWidth(clampSidebarWidth(rawWidth));
    };

    widthUpHandler = () => {
      stopSidebarWidthResizing();
      window.localStorage.setItem(SIDEBAR_WIDTH_KEY, `${sidebarWidth()}`);
    };

    window.addEventListener("mousemove", widthMoveHandler);
    window.addEventListener("mouseup", widthUpHandler);
  };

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

  return (
    <div
      id="table-panel"
      class="panel side-panel"
      style={{ "--right-sidebar-width": `${sidebarWidth()}px` }}
      classList={{
        "hidden-initially": !hasShownPanels(),
        "mobile-open": mobileTablePanelOpen(),
      }}
    >
      <div
        class="sidebar-width-resizer"
        classList={{ active: isSidebarWidthResizing() }}
        onMouseDown={startSidebarWidthResizing}
      />
      <div class="mobile-panel-heading">Tables</div>

      <div class="panel-content sidebar-dock">
        <div
          class="sidebar-resizable"
          classList={{
            "tables-hidden": !desktopTablesPanelVisible(),
            "history-hidden": !desktopHistoryPanelVisible(),
            "single-panel": !bothPanelsVisible(),
          }}
          ref={sidebarDockRef}
        >
          <section
            class="dock-panel tables-panel"
            classList={{ hidden: !desktopTablesPanelVisible() }}
            style={{ flex: bothPanelsVisible() ? `0 0 ${tablesPanelSize()}%` : "1 1 auto" }}
          >
            <div class="dock-panel-heading">
              <div class="dock-panel-title">Tables</div>
              <div
                class="table-hint"
                classList={{
                  visible: hintState.hover,
                  "show-click": hintState.hover && !hintState.cmd,
                  "show-cmd": hintState.hover && hintState.cmd,
                }}
              >
                <span class="hint-group" data-hint="click">
                  <kbd>click</kbd>
                  <span class="hint-action">toggle</span>
                </span>
                <span class="hint-group" data-hint="cmd">
                  <kbd>⌘ click</kbd>
                  <span class="hint-action">spotlight</span>
                </span>
              </div>
            </div>

            <div
              class="dock-panel-body"
              onMouseOver={handleMouseOver}
              onMouseOut={handleMouseOut}
            >
              <div id="table-list">
                <Show when={tables().length === 0}>
                  <div class="no-tables-message">No tables loaded</div>
                </Show>

                <For each={tables()}>
                  {([name, { rows }]) => {
                    const isVisible = () => visibleTables().has(name);
                    const tableNames = () => tables().map(([n]) => n);
                    const color = () => getTableColor(tableNames(), name);
                    return (
                      <div
                        class="table-item"
                        classList={{
                          visible: isVisible(),
                          "hidden-table": !isVisible(),
                        }}
                        data-table={name}
                        onClick={(e) => handleTableClick(e, name)}
                      >
                        <span
                          class="table-color-dot"
                          style={{ background: color() }}
                        />
                        <span class="table-name" title={name}>
                          {name}
                        </span>
                        <button
                          class={getTrashBtnClass(name)}
                          data-table={name}
                          title="Drop table"
                          onClick={(e) => handleTrashClick(e, name)}
                        >
                          <SVG_ICONS.trash />
                        </button>
                      </div>
                    );
                  }}
                </For>
              </div>
            </div>
          </section>

          <Show when={bothPanelsVisible()}>
            <div
              class="dock-resizer"
              classList={{ active: isResizing() }}
              onMouseDown={startResizing}
            />
          </Show>

          <section
            class="dock-panel snapshots-panel"
            classList={{ hidden: !desktopHistoryPanelVisible() }}
            style={{ flex: bothPanelsVisible() ? undefined : "1 1 auto" }}
          >
            <div class="dock-panel-heading">
              <div class="dock-panel-title">History</div>
            </div>

            <div class="dock-panel-body">
              <div
                id="snapshots-list"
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
                  <div class="empty-state">
                    Snapshots will appear after each SQL response.
                  </div>
                </Show>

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
                          <div class="user-message-row">
                            <div
                              class="user-text"
                              data-msg-idx={idx()}
                              innerHTML={escapeHtml(message().content)}
                            />
                          </div>
                        </div>
                      );
                    }

                  const snapshot = createMemo(() => {
                    const snapshotId = message().snapshotId;
                    return snapshotId ? snapshots[snapshotId] : undefined;
                  });
                  const hasSnapshotData = createMemo(() => !!snapshot());
                  const isPending = createMemo(
                    () => message().pending && !hasSnapshotData(),
                  );
                  const previousSnapshot = createMemo(() => {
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
                    const prev = previousSnapshot();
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
                          class="snapshot-entry"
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
                            if (snapshotId) selectSnapshot(snapshotId, idx());
                          }}
                        >
                          <div class="snapshot-meta">
                            <span
                              class="message-role-icon snapshot-message-icon"
                              aria-hidden="true"
                            >
                              <SVG_ICONS.dbIcon />
                            </span>
                          </div>
                          <div class="snapshot-card">
                            <Show when={filteredSql()}>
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
                            class="snapshot-entry pending"
                            classList={{ "greyed-out": isGreyedOut() }}
                          >
                            <div class="snapshot-meta">
                              <span
                                class="message-role-icon snapshot-message-icon"
                                aria-hidden="true"
                              >
                                <SVG_ICONS.dbIcon />
                              </span>
                            </div>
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
                          class="snapshot-entry pending"
                          classList={{ "greyed-out": isGreyedOut() }}
                        >
                          <div class="snapshot-meta">
                            <span
                              class="message-role-icon snapshot-message-icon"
                              aria-hidden="true"
                            >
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
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

export default TablePanel;
