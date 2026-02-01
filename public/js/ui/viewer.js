// ========================================
// Table Viewer UI Module
// ========================================

import { SVG_ICONS } from '../config.js';
import { state } from '../state.js';
import { escapeHtml } from '../utils.js';
import { isChartTable, renderChart, createChart } from '../charts.js';

const chartInstances = new Map();

export function renderTableData(elements) {
  const snapshot = state.snapshots.get(state.currentSnapshotId);
  if (!snapshot) {
    elements.tableViewerEl.innerHTML = "";
    return;
  }

  const tablesToRender = Object.entries(snapshot.tables).filter(
    ([name]) => state.visibleTables.has(name),
  );

  if (tablesToRender.length === 0) {
    elements.tableViewerEl.innerHTML = "";
    return;
  }

  const chartsToCreate = [];
  let html = '<div class="tables-container"><div class="masonry-row">';

  for (const [tableName, { schema, rows }] of tablesToRender) {
    if (rows.length === 0) continue;

    if (isChartTable(schema, rows)) {
      const chartData = renderChart(tableName, schema, rows, state.pinnedTables);
      html += chartData.html;
      chartsToCreate.push(chartData);
      continue;
    }

    const columns = schema.map((c) => c.name);
    const sort = state.sortState[tableName] || { column: null, direction: "asc" };

    let sortedRows = [...rows];
    if (sort.column) {
      sortedRows.sort((a, b) => {
        const aVal = a[sort.column];
        const bVal = b[sort.column];
        if (aVal == null && bVal == null) return 0;
        if (aVal == null) return 1;
        if (bVal == null) return -1;
        if (typeof aVal === "number" && typeof bVal === "number") {
          return sort.direction === "asc" ? aVal - bVal : bVal - aVal;
        }
        const aStr = String(aVal).toLowerCase();
        const bStr = String(bVal).toLowerCase();
        return sort.direction === "asc"
          ? aStr.localeCompare(bStr)
          : bStr.localeCompare(aStr);
      });
    }

    const isPinned = state.pinnedTables.has(tableName);
    const pinBtnClass = isPinned
      ? "table-action-btn pin-btn pinned"
      : "table-action-btn pin-btn-placeholder";
    const pinIcon = isPinned ? SVG_ICONS.pin : SVG_ICONS.table;

    html += `
      <div class="table-wrapper">
        <div class="table-header">
          <div class="table-title-group">
            <button class="${pinBtnClass}" data-table="${tableName}" title="Pin table">${pinIcon}</button>
            <div class="table-label">${escapeHtml(tableName)}</div>
          </div>
          <div class="table-actions">
            <button class="table-action-btn eye-btn" data-table="${tableName}" title="Hide table">${SVG_ICONS.hide}</button>
            <button class="table-action-btn trash-action trash-table-btn" data-table="${tableName}" title="Drop table">${SVG_ICONS.trash}</button>
          </div>
        </div>
        <div class="table-box">
          <table class="data-table" data-table="${tableName}">
            <thead>
              <tr>
                ${columns
                  .map((c) => {
                    const isSorted = sort.column === c;
                    const sortClass = isSorted
                      ? sort.direction === "asc"
                        ? "sorted-asc"
                        : "sorted-desc"
                      : "";
                    const arrow = isSorted
                      ? sort.direction === "asc"
                        ? "▲"
                        : "▼"
                      : "▲";
                    return `<th class="${sortClass}" data-column="${c}" data-table="${tableName}">${escapeHtml(c)}<span class="sort-icon">${arrow}</span><div class="col-resizer"></div></th>`;
                  })
                  .join("")}
              </tr>
            </thead>
            <tbody>
              ${sortedRows
                .map(
                  (row) =>
                    `<tr>${columns.map((c) => `<td>${escapeHtml(String(row[c] ?? ""))}</td>`).join("")}</tr>`,
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  html += "</div></div>";
  elements.tableViewerEl.innerHTML = html;

  // Create charts
  for (const chartData of chartsToCreate) {
    const canvas = document.getElementById(chartData.canvasId);
    if (canvas) {
      const chart = createChart(canvas, chartData);
      chartInstances.set(chartData.tableName, chart);
    }
  }
}
