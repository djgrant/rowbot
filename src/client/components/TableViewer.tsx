import { type Component, For, Show, onCleanup, createEffect, createSignal, createMemo, untrack } from 'solid-js';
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
  viewMode,
} from '../stores/appStore';
import { dropTable, dropTables } from '../utils/api';
import { isChartTable, getChartColor, getForeignKeyInfo, getTableColor } from '../utils/helpers';
import { computeLayout, type TableLayout, type TableData } from '../utils/masonry';
import LoadingStage, { pendingMessage } from './LoadingStage';
import ErrorNotice, { latestError } from './ErrorNotice';
import { SVG_ICONS } from '../utils/icons';
import RefChip from './RefChip';
import TextCell from './TextCell';
import { isPanel } from '../utils/infographic';

declare const Chart: any;

const TABLE_HEADER_HEIGHT = 28;
const TABLE_HEADER_MARGIN_TOP = 6;
const TABLE_WRAPPER_GAP = 6;
const TH_HEIGHT = 41;
const TD_HEIGHT = 41;
const TABLE_BOX_BORDER = 2;
const TABLE_CHROME_HEIGHT =
  TABLE_HEADER_MARGIN_TOP +
  TABLE_HEADER_HEIGHT +
  TABLE_WRAPPER_GAP +
  TH_HEIGHT +
  TABLE_BOX_BORDER;
const TABLE_FILLER_ROW_RATIO = 1; // Keep filler rendering in sync with masonry expansion

// Track which wrapper is being hovered for pin icon swap
const [localHoveredWrapper, setLocalHoveredWrapper] = createSignal<string | null>(null);

const INFOGRAPHIC_COLUMNS = new Set(['_visual', '_title', '_subtitle']);

function tableSignature(schema: any[], rows: any[]): string {
  return JSON.stringify([schema, rows]);
}

const TableViewer: Component<{ showTabs: boolean }> = (props) => {
  const snapshot = () => snapshots[currentSnapshotId()!];
  const tableNames = () => snapshot() ? Object.keys(snapshot()!.tables) : [];
  const tablesToRender = () => {
    const snap = snapshot();
    if (!snap) return [];
    // The infographic columns only say how to draw and title a table, so they
    // are neither shown nor measured for packing.
    // The table view shows the base data; the panels drawn from it are the infographic's.
    const base = Object.keys(snap.tables).some((name) => !isPanel(name));
    return Object.entries(snap.tables)
      .filter(([name]) => visibleTables().has(name) && !(base && isPanel(name)))
      .map(([name, data]) => [name, { ...data, schema: data.schema.filter((c: any) => !INFOGRAPHIC_COLUMNS.has(c.name)) }] as const);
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



  // Masonry layout state
  let resizeObserver: ResizeObserver | null = null;
  const [containerWidth, setContainerWidth] = createSignal(0);
  const [layoutResult, setLayoutResult] = createSignal<Map<string, TableLayout>>(new Map());
  const [totalHeight, setTotalHeight] = createSignal(0);
  const [masonryAnimated, setMasonryAnimated] = createSignal(false);

  const chartSignatures = new Map<string, string>();
  const destroyChartForTable = (tableName: string) => {
    const chart = untrack(() => chartInstances[tableName]);
    if (!chart) return;
    chart.destroy();
    setChartInstances(tableName, undefined as any);
  };

  // Ref callback - called when grid element is created/attached
  const setGridRef = (el: HTMLDivElement) => {
    // Clean up old observer
    resizeObserver?.disconnect();
    
    // Set initial width
    setContainerWidth(el.clientWidth);
    
    // Set up observer for this element
    resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setContainerWidth(entry.contentRect.width);
      }
    });
    resizeObserver.observe(el);
  };

  // Convert tables to TableData format for masonry engine (includes charts)
  const tableDataForLayout = createMemo((): TableData[] => {
    return tablesToRender()
      .map(([name, { schema, rows, foreignKeys }]) => ({
        name,
        schema,
        rows,
        chipColumns: foreignKeys?.map((fk) => fk.from),
        isChart: isChartTable(schema, rows),
      }));
  });

  // Compute layout whenever tables or container width changes
  createEffect(() => {
    const tables = tableDataForLayout();
    const width = containerWidth();
    
    if (width <= 0 || tables.length === 0) {
      setLayoutResult(new Map());
      setTotalHeight(0);
      return;
    }

    const result = computeLayout(tables, width);
    const layoutMap = new Map<string, TableLayout>();
    for (const layout of result.tables) {
      layoutMap.set(layout.name, layout);
    }
    setLayoutResult(layoutMap);
    setTotalHeight(result.totalHeight);
  });

  // Disable transition for initial table paint, then enable for subsequent layout changes.
  createEffect(() => {
    const count = tablesToRender().length;
    if (count === 0) {
      setMasonryAnimated(false);
      return;
    }
    if (masonryAnimated()) return;
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setMasonryAnimated(true);
      });
    });
    onCleanup(() => {
      if (raf1) window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    });
  });

  onCleanup(() => {
    resizeObserver?.disconnect();
    for (const tableName of untrack(() => Object.keys(chartInstances))) {
      destroyChartForTable(tableName);
    }
  });

  // Initialize charts after render and adjust padding
  createEffect(() => {
    const tables = tablesToRender();
    const chartTableNames = new Set(
      tables
        .filter(([_, { schema, rows }]) => isChartTable(schema, rows))
        .map(([name]) => name),
    );

    // Remove chart instances that no longer have a rendered chart table.
    for (const existingName of untrack(() => Object.keys(chartInstances))) {
      if (!chartTableNames.has(existingName)) {
        destroyChartForTable(existingName);
      }
    }

    // Small delay to ensure DOM is ready
    const timer = window.setTimeout(() => {
      for (const [tableName, { schema, rows }] of tables) {
        if (isChartTable(schema, rows)) {
          const canvas = document.getElementById(`canvas-${tableName}`) as HTMLCanvasElement;
          if (canvas) {
            // Leave an existing chart alone unless its canvas or data changed.
            const signature = tableSignature(schema, rows);
            const existing = untrack(() => chartInstances[tableName]);
            if (existing?.canvas === canvas && chartSignatures.get(tableName) === signature) continue;
            chartSignatures.set(tableName, signature);
            destroyChartForTable(tableName);
            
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
                  legend: { labels: { color: '#eef1f7' } },
                },
                scales: {
                  x: { ticks: { color: '#97a1b8' }, grid: { color: '#28324a' } },
                  y: { ticks: { color: '#97a1b8' }, grid: { color: '#28324a' } },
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

    onCleanup(() => {
      window.clearTimeout(timer);
    });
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
      const newWidth = Math.max(52, startWidth + e.pageX - startX);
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



  // Reuse the same item object while a table's contents are unchanged, so
  // <For> keeps its DOM (and chart) mounted across streamed snapshots.
  type RenderItem = { name: string; schema: any[]; rows: any[]; isChart: boolean };
  const itemCache = new Map<string, { signature: string; item: RenderItem }>();
  const allTables = createMemo(() =>
    tablesToRender().map(([name, data]) => {
      const signature = tableSignature(data.schema, data.rows);
      const cached = itemCache.get(name);
      if (cached && cached.signature === signature) return cached.item;
      const item = { name, ...data, isChart: isChartTable(data.schema, data.rows) };
      itemCache.set(name, { signature, item });
      return item;
    })
  );

  // Render a chart item
  const renderChart = (tableName: string, schema: any[], rows: any[]) => {
    const isPinned = () => pinnedTables().has(tableName);
    const isHovered = () => localHoveredWrapper() === tableName;
    const layout = () => layoutResult().get(tableName);
    const layoutStyle = () => {
      const l = layout();
      if (!l) return {};
      return {
        transform: `translate(${l.x}px, ${l.y}px)`,
        width: `${l.width}px`,
        height: `${l.height}px`,
      };
    };

    return (
      <div class="masonry-item" classList={{ animate: masonryAnimated() }} style={layoutStyle()}>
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
                title={cmdActive() && hoveredActionType() === 'hide' ? 'Hide other items' : 'Hide chart'}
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
                title={cmdActive() && hoveredActionType() === 'delete' ? 'Delete other items' : 'Drop chart'}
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
      </div>
    );
  };

  // Render a table item
  const renderTable = (tableName: string, schema: any[], rows: any[]) => {
    const isPinned = () => pinnedTables().has(tableName);
    const isHovered = () => localHoveredWrapper() === tableName;
    const sort = () => sortState[tableName] || { column: null, direction: 'asc' as const };
    const columns = schema.map((c: any) => c.name);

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
    const layout = () => layoutResult().get(tableName);
    const layoutStyle = () => {
      const l = layout();
      if (!l) return {};
      return {
        transform: `translate(${l.x}px, ${l.y}px)`,
        width: `${l.width}px`,
        height: `${l.height}px`,
      };
    };
    const columnWidth = (colIndex: number) => {
      const l = layout();
      return l?.columnWidths[colIndex];
    };
    const fillerRowCount = () => {
      const l = layout();
      if (!l) return 0;
      const visibleBodyPx = Math.max(0, l.height - TABLE_CHROME_HEIGHT);
      const slotRows = Math.floor(visibleBodyPx / TD_HEIGHT);
      const currentRows = sortedRows().length;
      if (currentRows <= 0) return 0;
      const computedFillers = Math.max(0, slotRows - currentRows);
      const maxFillers = Math.floor(currentRows * TABLE_FILLER_ROW_RATIO);
      return Math.min(computedFillers, maxFillers);
    };

    return (
      <div class="masonry-item" classList={{ animate: masonryAnimated() }} style={layoutStyle()}>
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
                    {(col, colIndex) => {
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
                      const width = () => columnWidth(colIndex());
                      return (
                        <th
                          class={sortClass}
                          data-column={col}
                          data-table={tableName}
                          style={{ width: width() ? `${width()}px` : undefined, 'max-width': width() ? `${width()}px` : undefined }}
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
                          {(col, colIndex) => {
                            const value = row[col];
                            // The packed width holds, so long text ends in an ellipsis inside its box.
                            const width = () => columnWidth(colIndex());
                            const style = () => (width() ? { 'max-width': `${width()}px` } : {});
                            const snap = snapshot();
                            const fkInfo = snap ? getForeignKeyInfo(tableName, col, snap.tables) : null;

                            if (fkInfo && value != null) {
                              const targetColor = getTableColor(tableNames(), fkInfo.table);
                              return (
                                <td style={style()}>
                                  <RefChip
                                    value={String(value)}
                                    targetTable={fkInfo.table}
                                    targetColumn={fkInfo.column}
                                    color={targetColor}
                                  />
                                </td>
                              );
                            }

                            const link = typeof value === 'string' ? snap?.links?.[value.trim()] : undefined;
                            return <TextCell value={String(value ?? '')} column={col} link={link} style={style()} />;
                          }}
                        </For>
                      </tr>
                    );
                  }}
                </For>
                <For each={Array.from({ length: fillerRowCount() })}>
                  {(_, idx) => (
                    <tr class="filler-row" aria-hidden="true">
                      <For each={columns}>
                        {() => <td>&nbsp;</td>}
                      </For>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div id="table-viewer" style={{ 'padding-bottom': tableViewerPadding() }}>
      <Show when={latestError()}>
        <div class="ld-table-slot">
          <ErrorNotice />
        </div>
      </Show>
      {/* Only until the first tables arrive, so they don't move when it goes. */}
      <Show when={pendingMessage() && !tablesToRender().length}>
        <div class="ld-table-slot">
          <LoadingStage compact />
        </div>
      </Show>
      <Show when={tablesToRender().length > 0}>
        <div class="tables-container">
          {/* Unified masonry grid for tables and charts */}
          <div 
            class="masonry-grid" 
            ref={setGridRef}
            style={{ height: `${totalHeight()}px` }}
          >
            <For each={allTables()}>
              {(item) => (
                item.isChart 
                  ? renderChart(item.name, item.schema, item.rows)
                  : renderTable(item.name, item.schema, item.rows)
              )}
            </For>
          </div>
        </div>
      </Show>
    </div>
  );
};

export default TableViewer;
