import { type Accessor, type Component, type JSX, For, Show, onMount, onCleanup, createEffect, createSignal } from 'solid-js';
import { createMasonry } from '@solid-primitives/masonry';
import {
  snapshots,
  currentSnapshotId,
  visibleTables,
  setVisibleTables,
  pinnedTables,
  setPinnedTables,
  sortState,
  setSortState,
  chartInstances,
  setChartInstances,
  setHoveredWrapper,
  setHoveredActionType,
  hoveredWrapper,
  hoveredActionType,
  cmdActive,
  tableViewerPadding,
  adjustTableViewerPadding,
  hoveredRef,
} from '../stores/appStore';
import { dropTable, dropTables } from '../utils/api';
import { escapeHtml, isChartTable, getChartColor, getForeignKeyInfo, getTableColor } from '../utils/helpers';
import { SVG_ICONS } from '../utils/icons';
import RefChip from './RefChip';
import ViewModeTabs from './ViewModeTabs';

declare const Chart: any;

// Track which wrapper is being hovered for pin icon swap
const [localHoveredWrapper, setLocalHoveredWrapper] = createSignal<string | null>(null);

const TableViewer: Component<{ showTabs: boolean }> = (props) => {
  const snapshot = () => snapshots[currentSnapshotId()!];
  const tableNames = () => snapshot() ? Object.keys(snapshot()!.tables) : [];
  const tablesToRender = () => {
    const snap = snapshot();
    if (!snap) return [];
    return Object.entries(snap.tables).filter(([name]) => visibleTables().has(name));
  };

  const handleSort = (tableName: string, column: string) => {
    const current = sortState[tableName] || { column: null, direction: 'asc' as const };
    if (current.column === column) {
      setSortState(tableName, {
        column,
        direction: current.direction === 'asc' ? 'desc' : 'asc',
      });
    } else {
      setSortState(tableName, { column, direction: 'asc' });
    }
  };

  const togglePinned = (tableName: string) => {
    setPinnedTables((prev) => {
      const next = new Set(prev);
      if (next.has(tableName)) {
        next.delete(tableName);
      } else {
        next.add(tableName);
      }
      return next;
    });
  };

  const handleEyeClick = (e: MouseEvent, tableName: string) => {
    e.stopPropagation();
    if (e.altKey) return;
    const isCmdClick = e.metaKey || e.ctrlKey;
    const snap = snapshot();

    if (isCmdClick && snap) {
      if (visibleTables().size === 1 && visibleTables().has(tableName)) {
        setVisibleTables(new Set(Object.keys(snap.tables)));
      } else {
        const nextVisible = new Set([tableName]);
        for (const pinned of pinnedTables()) {
          if (pinned !== tableName && snap.tables[pinned]) {
            nextVisible.add(pinned);
          }
        }
        setVisibleTables(nextVisible);
      }
    } else {
      setVisibleTables((prev) => {
        const next = new Set(prev);
        next.delete(tableName);
        return next;
      });
    }
  };

  const handleTrashClick = (e: MouseEvent, tableName: string) => {
    e.stopPropagation();
    e.preventDefault();
    const snap = snapshot();
    const isCmdClick = e.metaKey || e.ctrlKey;

    if (isCmdClick && snap) {
      const others = Object.keys(snap.tables).filter((name) => name !== tableName);
      if (others.length === 0) return;
      const nextVisible = new Set([tableName]);
      for (const pinned of pinnedTables()) {
        if (pinned !== tableName) nextVisible.add(pinned);
      }
      setVisibleTables(nextVisible);
      dropTables(others, { protectedTables: [tableName] }).then(() => {
        setVisibleTables((prev) => new Set([...prev, tableName]));
      });
    } else {
      dropTable(tableName);
    }
  };

  const masonryRowGap = 42;
  const masonryColumnGap = 54;
  const masonryMinColumnWidth = 420;
  const masonryFallbackHeight = 220;

  let masonryRef: HTMLDivElement | undefined;
  const heightSignals = new Map<string, [Accessor<number>, (value: number) => void]>();

  const getHeightAccessor = (key: string) => {
    const existing = heightSignals.get(key);
    if (existing) return existing[0];
    const [height, setHeight] = createSignal(masonryFallbackHeight);
    heightSignals.set(key, [height, setHeight]);
    return height;
  };

  const setHeightFor = (key: string, value: number) => {
    const existing = heightSignals.get(key);
    if (!existing) return;
    existing[1](value);
  };

  const [masonryColumns, setMasonryColumns] = createSignal(1);
  const [columnWidth, setColumnWidth] = createSignal(masonryMinColumnWidth);

  const updateColumns = (width: number) => {
    const nextColumns = Math.max(
      1,
      Math.floor((width + masonryColumnGap) / (masonryMinColumnWidth + masonryColumnGap)),
    );
    const gaps = masonryColumnGap * (nextColumns - 1);
    const nextWidth = Math.max(0, (width - gaps) / nextColumns);
    setMasonryColumns(nextColumns);
    setColumnWidth(nextWidth || width || masonryMinColumnWidth);
  };

  let masonryContainerObserver: ResizeObserver | null = null;

  createEffect(() => {
    tablesToRender();
    if (!masonryRef) return;
    if (!masonryContainerObserver) {
      masonryContainerObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          updateColumns(entry.contentRect.width);
        }
      });
      masonryContainerObserver.observe(masonryRef);
    }
    updateColumns(masonryRef.getBoundingClientRect().width);
  });

  onCleanup(() => {
    masonryContainerObserver?.disconnect();
    masonryContainerObserver = null;
  });

  const masonry = createMasonry({
    source: tablesToRender,
    columns: masonryColumns,
    mapHeight: ([tableName]) => {
      const height = getHeightAccessor(tableName);
      return () => height() + masonryRowGap;
    },
  });

  const MasonryItem: Component<{
    tableName: string;
    order: Accessor<number>;
    contentHeight: Accessor<number>;
    children: JSX.Element;
  }> = (props) => {
    let contentRef: HTMLDivElement | undefined;

    onMount(() => {
      if (!contentRef) return;
      const update = () => {
        const nextHeight = Math.ceil(contentRef?.scrollHeight || 0);
        if (nextHeight > 0) setHeightFor(props.tableName, nextHeight);
      };
      update();
      const observer = new ResizeObserver(update);
      observer.observe(contentRef);
      onCleanup(() => observer.disconnect());
    });

    return (
      <div
        class="masonry-item"
        style={{
          height: `${props.contentHeight()}px`,
          order: props.order(),
          width: `${columnWidth()}px`,
        }}
      >
        <div ref={contentRef} class="masonry-item-content">
          {props.children}
        </div>
      </div>
    );
  };

  // Initialize charts after render and adjust padding
  createEffect(() => {
    const tables = tablesToRender();
    // Small delay to ensure DOM is ready
    setTimeout(() => {
      for (const [tableName, { schema, rows }] of tables) {
        if (isChartTable(schema, rows)) {
          const canvas = document.getElementById(`canvas-${tableName}`) as HTMLCanvasElement;
          if (canvas) {
            // Destroy existing chart if present
            if (chartInstances[tableName]) {
              chartInstances[tableName].destroy();
            }
            
            const firstRow = rows[0] as Record<string, any> | undefined;
            const chartType = firstRow?._chart_type || 'bar';
            const columns = schema.map((c: any) => c.name).filter((c: string) => !c.startsWith('_'));
            const labelColumn = columns[0];
            const dataColumns = columns.slice(1);
            const labels = rows.map((r: any) => r[labelColumn]);
            const datasets = dataColumns.map((col: string, i: number) => ({
              label: col,
              data: rows.map((r: any) => r[col]),
              backgroundColor: getChartColor(i, 0.6),
              borderColor: getChartColor(i, 1),
              borderWidth: 1,
            }));

            const chart = new Chart(canvas, {
              type: chartType,
              data: { labels, datasets },
              options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: { labels: { color: '#e0e0e0' } },
                },
                scales: {
                  x: { ticks: { color: '#888' }, grid: { color: '#2a2a2a' } },
                  y: { ticks: { color: '#888' }, grid: { color: '#2a2a2a' } },
                },
              },
            });
            setChartInstances(tableName, chart);
          }
        }
      }
      // Adjust padding after rendering
      adjustTableViewerPadding();
    }, 50);
  });

  // Column resizer handler
  const handleColumnResize = (e: MouseEvent, th: HTMLTableCellElement, tableName: string) => {
    e.preventDefault();
    e.stopPropagation();
    const table = th.closest('table');
    if (!table) return;
    const colIndex = Array.from(th.parentElement!.children).indexOf(th);
    const startX = e.pageX;
    const startWidth = th.offsetWidth;
    const resizer = th.querySelector('.col-resizer') as HTMLElement;
    if (resizer) resizer.classList.add('resizing');

    const onMouseMove = (e: MouseEvent) => {
      const newWidth = Math.max(60, startWidth + e.pageX - startX);
      th.style.width = newWidth + 'px';
      table.querySelectorAll('tbody tr').forEach((row) => {
        const td = row.children[colIndex] as HTMLElement;
        if (td) td.style.width = newWidth + 'px';
      });
    };

    const onMouseUp = () => {
      if (resizer) resizer.classList.remove('resizing');
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  };

  // Get CSS classes for cmd action highlights
  const getEyeBtnClass = (tableName: string) => {
    const base = 'table-action-btn eye-btn';
    if (!cmdActive() || !hoveredWrapper() || hoveredActionType() !== 'hide') return base;
    const hoveredTable = hoveredWrapper()?.querySelector('.trash-action')?.getAttribute('data-table');
    if (hoveredTable === tableName) return `${base} cmd-vis-deemphasized`;
    return `${base} cmd-vis-highlight`;
  };

  const getTrashBtnClass = (tableName: string) => {
    const base = 'table-action-btn trash-action trash-table-btn';
    if (!cmdActive() || !hoveredWrapper() || hoveredActionType() !== 'delete') return base;
    const hoveredTable = hoveredWrapper()?.querySelector('.trash-action')?.getAttribute('data-table');
    if (hoveredTable === tableName) return `${base} cmd-deemphasized`;
    return `${base} cmd-highlight`;
  };

  return (
    <div id="table-viewer" style={{ 'padding-bottom': tableViewerPadding() }}>
      <ViewModeTabs show={props.showTabs} variant="mobile" />
      <Show when={tablesToRender().length > 0}>
        <div class="tables-container">
          <div
            class="masonry-row"
            ref={(el) => (masonryRef = el)}
            style={{
              height: `${Math.max(0, masonry.height() - masonryRowGap)}px`,
              '--masonry-row-gap': `${masonryRowGap}px`,
              '--masonry-column-gap': `${masonryColumnGap}px`,
              '--masonry-column-width': `${columnWidth()}px`,
            }}
          >
            <For each={masonry()}>
              {(item) => {
                const [tableName, { schema, rows }] = item.source;
                const isPinned = () => pinnedTables().has(tableName);
                const isHovered = () => localHoveredWrapper() === tableName;
                const sort = () => sortState[tableName] || { column: null, direction: 'asc' as const };

                // Render chart if it's a chart table
                if (isChartTable(schema, rows)) {
                  return (
                    <MasonryItem
                      tableName={tableName}
                      order={item.order}
                      contentHeight={getHeightAccessor(tableName)}
                    >
                      <div
                        class="chart-wrapper"
                        onMouseEnter={() => setLocalHoveredWrapper(tableName)}
                        onMouseLeave={() => setLocalHoveredWrapper(null)}
                      >
                        <div class="table-header">
                          <div class="table-title-group">
                            <button
                              class={isPinned() ? 'table-action-btn pin-btn pinned' : 'table-action-btn pin-btn-placeholder'}
                              data-table={tableName}
                              title="Pin chart"
                              onClick={() => togglePinned(tableName)}
                            >
                              {isPinned() || isHovered() ? <SVG_ICONS.pin /> : <SVG_ICONS.table />}
                            </button>
                            <div class="table-label">{tableName}</div>
                          </div>
                          <div class="table-actions">
                            <button
                              class={getEyeBtnClass(tableName)}
                              data-table={tableName}
                              title={cmdActive() && hoveredActionType() === 'hide' ? 'Hide other tables' : 'Hide chart'}
                              onClick={(e) => handleEyeClick(e, tableName)}
                              onMouseEnter={(e) => {
                                setHoveredActionType('hide');
                                setHoveredWrapper(e.currentTarget.closest('.chart-wrapper') as HTMLElement);
                              }}
                              onMouseLeave={() => setHoveredActionType(null)}
                            >
                              <SVG_ICONS.hide />
                            </button>
                            <button
                              class={getTrashBtnClass(tableName)}
                              data-table={tableName}
                              title={cmdActive() && hoveredActionType() === 'delete' ? 'Delete other tables' : 'Drop chart'}
                              onClick={(e) => handleTrashClick(e, tableName)}
                              onMouseEnter={(e) => {
                                setHoveredActionType('delete');
                                setHoveredWrapper(e.currentTarget.closest('.chart-wrapper') as HTMLElement);
                              }}
                              onMouseLeave={() => setHoveredActionType(null)}
                            >
                              <SVG_ICONS.trash />
                            </button>
                          </div>
                        </div>
                        <div class="chart-container" id={`chart-${tableName}`}>
                          <canvas id={`canvas-${tableName}`} />
                        </div>
                      </div>
                    </MasonryItem>
                  );
                }

                // Render data table
                const columns = schema.map((c) => c.name);
                const sortedRows = () => {
                  const s = sort();
                  if (!s.column) return rows;
                  return [...rows].sort((a, b) => {
                    const aVal = a[s.column];
                    const bVal = b[s.column];
                    if (aVal == null && bVal == null) return 0;
                    if (aVal == null) return 1;
                    if (bVal == null) return -1;
                    if (typeof aVal === 'number' && typeof bVal === 'number') {
                      return s.direction === 'asc' ? aVal - bVal : bVal - aVal;
                    }
                    const aStr = String(aVal).toLowerCase();
                    const bStr = String(bVal).toLowerCase();
                    return s.direction === 'asc'
                      ? aStr.localeCompare(bStr)
                      : bStr.localeCompare(aStr);
                  });
                };

                const tableColor = () => getTableColor(tableNames(), tableName);
                
                return (
                  <MasonryItem
                    tableName={tableName}
                    order={item.order}
                    contentHeight={getHeightAccessor(tableName)}
                  >
                    <div
                      class="table-wrapper"
                      style={{ '--table-color': tableColor() }}
                      onMouseEnter={() => setLocalHoveredWrapper(tableName)}
                      onMouseLeave={() => setLocalHoveredWrapper(null)}
                    >
                      <div class="table-header">
                        <div class="table-title-group">
                          <button
                            class={isPinned() ? 'table-action-btn pin-btn pinned' : 'table-action-btn pin-btn-placeholder'}
                            data-table={tableName}
                            title="Pin table"
                            onClick={() => togglePinned(tableName)}
                          >
                            {isPinned() || isHovered() ? <SVG_ICONS.pin /> : <SVG_ICONS.table />}
                          </button>
                          <div class="table-label">{tableName}</div>
                        </div>
                        <div class="table-actions">
                          <button
                            class={getEyeBtnClass(tableName)}
                            data-table={tableName}
                            title={cmdActive() && hoveredActionType() === 'hide' ? 'Hide other tables' : 'Hide table'}
                            onClick={(e) => handleEyeClick(e, tableName)}
                            onMouseEnter={(e) => {
                              setHoveredActionType('hide');
                              setHoveredWrapper(e.currentTarget.closest('.table-wrapper') as HTMLElement);
                            }}
                            onMouseLeave={() => setHoveredActionType(null)}
                          >
                            <SVG_ICONS.hide />
                          </button>
                          <button
                            class={getTrashBtnClass(tableName)}
                            data-table={tableName}
                            title={cmdActive() && hoveredActionType() === 'delete' ? 'Delete other tables' : 'Drop table'}
                            onClick={(e) => handleTrashClick(e, tableName)}
                            onMouseEnter={(e) => {
                              setHoveredActionType('delete');
                              setHoveredWrapper(e.currentTarget.closest('.table-wrapper') as HTMLElement);
                            }}
                            onMouseLeave={() => setHoveredActionType(null)}
                          >
                            <SVG_ICONS.trash />
                          </button>
                        </div>
                      </div>
                      <div class="table-box">
                        <table class="data-table" data-table={tableName}>
                          <thead>
                            <tr>
                              <For each={columns}>
                                {(col) => {
                                  const s = sort();
                                  const isSorted = s.column === col;
                                  const sortClass = isSorted
                                    ? s.direction === 'asc'
                                      ? 'sorted-asc'
                                      : 'sorted-desc'
                                    : '';
                                  const arrow = isSorted
                                    ? s.direction === 'asc'
                                      ? '▲'
                                      : '▼'
                                    : '▲';
                                  return (
                                    <th
                                      class={sortClass}
                                      data-column={col}
                                      data-table={tableName}
                                      onClick={(e) => {
                                        if ((e.target as HTMLElement).classList.contains('col-resizer')) return;
                                        handleSort(tableName, col);
                                      }}
                                    >
                                      {col}
                                      <span class="sort-icon">{arrow}</span>
                                      <div
                                        class="col-resizer"
                                        onMouseDown={(e) => handleColumnResize(e, e.currentTarget.parentElement as HTMLTableCellElement, tableName)}
                                      />
                                    </th>
                                  );
                                }}
                              </For>
                            </tr>
                          </thead>
                          <tbody>
                            <For each={sortedRows()}>
                              {(row) => {
                                const isHighlighted = () => {
                                  const ref = hoveredRef();
                                  if (!ref || ref.table !== tableName) return false;
                                  return String(row[ref.column]) === ref.value;
                                };
                                
                                return (
                                <tr classList={{ 'ref-highlight': isHighlighted() }}>
                                  <For each={columns}>
                                    {(col) => {
                                      const value = row[col];
                                      const snap = snapshot();
                                      const fkInfo = snap ? getForeignKeyInfo(tableName, col, snap.tables) : null;
                                      
                                      if (fkInfo && value != null) {
                                        const targetColor = getTableColor(tableNames(), fkInfo.table);
                                        return (
                                          <td>
                                            <RefChip 
                                              value={String(value)} 
                                              targetTable={fkInfo.table} 
                                              targetColumn={fkInfo.column}
                                              color={targetColor}
                                            />
                                          </td>
                                        );
                                      }
                                      
                                      return <td innerHTML={escapeHtml(String(value ?? ''))} />;
                                    }}
                                  </For>
                                </tr>
                                );
                              }}
                            </For>
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </MasonryItem>
                );
              }}
            </For>
          </div>
        </div>
      </Show>
    </div>
  );
};

export default TableViewer;
