// ========================================
// Chart Rendering Module
// ========================================

import { SVG_ICONS } from './config.js';
import { getChartColor, escapeHtml } from './utils.js';

export function isChartTable(schema, rows) {
  const hasChartType = schema.some((c) => c.name === "_chart_type");
  return hasChartType && rows.length > 0;
}

export function renderChart(tableName, schema, rows, pinnedTables) {
  const chartType = rows[0]._chart_type || "bar";
  const columns = schema
    .map((c) => c.name)
    .filter((c) => !c.startsWith("_"));

  const labelColumn = columns[0];
  const dataColumns = columns.slice(1);

  const labels = rows.map((r) => r[labelColumn]);
  const datasets = dataColumns.map((col, i) => ({
    label: col,
    data: rows.map((r) => r[col]),
    backgroundColor: getChartColor(i, 0.6),
    borderColor: getChartColor(i, 1),
    borderWidth: 1,
  }));

  const containerId = `chart-${tableName}`;
  const canvasId = `canvas-${tableName}`;

  const isPinned = pinnedTables.has(tableName);
  const pinBtnClass = isPinned
    ? "table-action-btn pin-btn pinned"
    : "table-action-btn pin-btn-placeholder";
  const pinIcon = isPinned ? SVG_ICONS.pin : SVG_ICONS.table;

  const html = `
    <div class="chart-wrapper">
      <div class="table-header">
        <div class="table-title-group">
          <button class="${pinBtnClass}" data-table="${tableName}" title="Pin chart">
            ${pinIcon}
          </button>
          <div class="table-label">${escapeHtml(tableName)}</div>
        </div>
        <div class="table-actions">
          <button class="table-action-btn eye-btn" data-table="${tableName}" title="Hide chart">
            ${SVG_ICONS.hide}
          </button>
          <button class="table-action-btn trash-action trash-table-btn" data-table="${tableName}" title="Drop chart">
            ${SVG_ICONS.trash}
          </button>
        </div>
      </div>
      <div class="chart-container" id="${containerId}">
        <canvas id="${canvasId}"></canvas>
      </div>
    </div>
  `;

  return { html, canvasId, chartType, labels, datasets, tableName };
}

export function createChart(canvas, chartData) {
  return new Chart(canvas, {
    type: chartData.chartType,
    data: {
      labels: chartData.labels,
      datasets: chartData.datasets,
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          labels: { color: "#e0e0e0" },
        },
      },
      scales: {
        x: {
          ticks: { color: "#888" },
          grid: { color: "#2a2a2a" },
        },
        y: {
          ticks: { color: "#888" },
          grid: { color: "#2a2a2a" },
        },
      },
    },
  });
}
