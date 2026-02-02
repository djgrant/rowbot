import { type Component, For, Show, createSignal } from 'solid-js';
import {
  snapshots,
  currentSnapshotId,
  visibleTables,
  setVisibleTables,
  hasShownPanels,
  mobileTablePanelOpen,
  setHintState,
  hintState,
  cmdActive,
  hoveredWrapper,
  hoveredActionType,
} from '../stores/appStore';
import { dropTable, dropTables } from '../utils/api';
import { SVG_ICONS } from '../utils/icons';
import { getTableColor } from '../utils/helpers';

const TablePanel: Component = () => {
  const snapshot = () => snapshots[currentSnapshotId()!];
  const tables = () => {
    const snap = snapshot();
    return snap ? Object.entries(snap.tables) : [];
  };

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
      const others = Object.keys(snap.tables).filter((name) => name !== tableName);
      if (others.length === 0) return;
      setVisibleTables(new Set([tableName]));
      dropTables(others, { protectedTables: [tableName] });
    } else {
      dropTable(tableName);
    }
  };

  const handleMouseOver = () => {
    setHintState('hover', true);
  };

  const handleMouseOut = (e: MouseEvent) => {
    if (!e.relatedTarget || !(e.relatedTarget as HTMLElement).closest('.table-item')) {
      setHintState('hover', false);
    }
  };

  const getTrashBtnClass = (tableName: string) => {
    const base = 'trash-btn';
    if (!cmdActive() || !hoveredWrapper() || hoveredActionType() !== 'delete') return base;
    const hoveredTable = hoveredWrapper()?.querySelector('.trash-action')?.getAttribute('data-table');
    if (hoveredTable === tableName) return `${base} cmd-deemphasized`;
    return `${base} cmd-highlight`;
  };

  return (
    <div
      id="table-panel"
      class="panel side-panel"
      classList={{
        'hidden-initially': !hasShownPanels(),
        'mobile-open': mobileTablePanelOpen(),
      }}
    >
      <div class="mobile-panel-heading">
        <SVG_ICONS.tablesIcon />
        Tables
      </div>
      <div class="panel-content">
        <div id="table-list" onMouseOver={handleMouseOver} onMouseOut={handleMouseOut}>
          <Show when={tables().length === 0}>
            <div class="no-tables-message">No tables loaded</div>
          </Show>
          <For each={tables()}>
            {([name, { rows }], index) => {
              const isVisible = () => visibleTables().has(name);
              const tableNames = () => tables().map(([n]) => n);
              const color = () => getTableColor(tableNames(), name);
              return (
                <div
                  class="table-item"
                  classList={{ visible: isVisible(), 'hidden-table': !isVisible() }}
                  data-table={name}
                  onClick={(e) => handleTableClick(e, name)}
                >
                  <span class="table-color-dot" style={{ background: color() }} />
                  <span class="table-name" title={name}>
                    {name}
                  </span>
                  <span class="row-count">{rows.length}</span>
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
        <div
          class="table-hint"
          classList={{
            visible: hintState.hover,
            'show-click': hintState.hover && !hintState.cmd,
            'show-cmd': hintState.hover && hintState.cmd,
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
    </div>
  );
};

export default TablePanel;
