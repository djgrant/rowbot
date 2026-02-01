// ========================================
// Tables List UI Module
// ========================================

import { SVG_ICONS } from '../config.js';
import { state } from '../state.js';

export function renderTableList(elements) {
  const snapshot = state.snapshots.get(state.currentSnapshotId);

  if (!snapshot || Object.keys(snapshot.tables).length === 0) {
    elements.tableListEl.innerHTML =
      '<div class="no-tables-message">No tables loaded</div>';
    elements.tableViewerEl.innerHTML = "";
    return;
  }

  const tables = Object.entries(snapshot.tables);

  elements.tableListEl.innerHTML = tables
    .map(([name, { rows }]) => {
      const isVisible = state.visibleTables.has(name);
      return `
        <div class="table-item ${isVisible ? "visible" : "hidden-table"}" data-table="${name}">
          <span class="table-name" title="${name}">${name}</span>
          <span class="row-count">${rows.length}</span>
          <button class="trash-btn" data-table="${name}" title="Drop table">${SVG_ICONS.trash}</button>
        </div>
      `;
    })
    .join("");
}
