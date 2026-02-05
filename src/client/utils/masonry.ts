/**
 * Masonry Layout Engine (Spec-driven)
 *
 * NOTE: Bin-packing/skyline code removed per request.
 * The actual packing algorithm is specified in docs/layout-spec.md.
 * This file currently implements a simple stacked fallback to keep
 * the app functional until the new algorithm is implemented.
 */

// ═══════════════════════════════════════════════════════════════════════════
// CSS-derived constants (must match styles.css)
// ═══════════════════════════════════════════════════════════════════════════

// Column constraints
const MIN_COL_WIDTH = 52;    // .data-table th/td min-width
const MAX_COL_WIDTH = 400;   // .data-table td max-width

// Typography
const CHAR_WIDTH = 7.2;      // Monospace char width at 13px font-size
const CELL_H_PADDING = 30;   // th/td padding: 15px * 2
const SORT_ICON_WIDTH = 16;  // .sort-icon margin-left + icon width

// Heights
const TH_HEIGHT = 41;        // th: padding 10px*2 + font 12px + border 1px + line-height
const TD_HEIGHT = 41;        // td: padding 10px*2 + content ~20px + border 1px
const TABLE_HEADER_HEIGHT = 28; // .table-header: button height + padding

// Table chrome
const TABLE_BOX_BORDER = 2;  // .table-box border: 1px * 2
const TABLE_WRAPPER_GAP = 6; // .table-wrapper gap

// Chart dimensions
const CHART_MIN_WIDTH = 300;
const CHART_MAX_WIDTH = 500;
const CHART_CONTAINER_HEIGHT = 250; // .chart-container height
const CHART_HEIGHT = TABLE_HEADER_HEIGHT + TABLE_WRAPPER_GAP + CHART_CONTAINER_HEIGHT;

// Layout
const GAP = 16;              // Gap between tables

// ═══════════════════════════════════════════════════════════════════════════
// Types
// ═══════════════════════════════════════════════════════════════════════════

export interface TableData {
  name: string;
  schema: Array<{ name: string; type?: string }>;
  rows: Array<Record<string, any>>;
  isChart?: boolean;  // If true, uses fixed chart dimensions
}

export interface TableLayout {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  columnWidths: number[];
  isChart?: boolean;
}

export interface LayoutResult {
  tables: TableLayout[];
  totalHeight: number;
}

// ═══════════════════════════════════════════════════════════════════════════
// Width Calculation (with ranges for flexible layout)
// ═══════════════════════════════════════════════════════════════════════════

interface ColumnWidthRange {
  min: number;  // Minimum usable width (header + sort icon)
  max: number;  // Maximum useful width (fits all content)
  weight: number; // Unclamped content width for expansion weighting
}

interface TableWidthRange {
  min: number;           // Sum of column mins + chrome
  max: number;           // Sum of column maxes + chrome
  preferred: number;     // Natural width based on content
  columnRanges: ColumnWidthRange[];
  weight: number;        // Unclamped content width for expansion weighting
}

function calculateColumnWidthRange(
  columnName: string,
  rows: Array<Record<string, any>>
): ColumnWidthRange {
  // Minimum: header text + sort icon (columns can't shrink below header)
  // Headers must always be fully visible without truncation
  const headerWidth = columnName.length * CHAR_WIDTH + CELL_H_PADDING + SORT_ICON_WIDTH;
  const headerMin = Math.max(MIN_COL_WIDTH, Math.ceil(headerWidth));

  // Maximum: widest content in column
  let maxChars = columnName.length;
  for (const row of rows) {
    const value = row[columnName];
    const strValue = value == null ? '' : String(value);
    maxChars = Math.max(maxChars, strValue.length);
  }
  const contentWidth = maxChars * CHAR_WIDTH + CELL_H_PADDING + SORT_ICON_WIDTH;
  const max = Math.max(headerMin, Math.min(MAX_COL_WIDTH, Math.ceil(contentWidth)));

  // Min must be at least header width (never truncate headers)
  // This ensures tables don't scroll horizontally to see headers
  const min = headerMin;

  const weight = Math.max(headerWidth, contentWidth);
  return { min, max, weight };
}

function calculateTableWidthRange(table: TableData): TableWidthRange & { height: number; isChart: boolean } {
  // Charts have fixed dimensions
  if (table.isChart) {
    return {
      min: CHART_MIN_WIDTH,
      max: CHART_MAX_WIDTH,
      preferred: CHART_MAX_WIDTH,
      columnRanges: [], // No columns for charts
      weight: CHART_MAX_WIDTH,
      height: CHART_HEIGHT,
      isChart: true,
    };
  }

  const columnRanges = table.schema.map(col =>
    calculateColumnWidthRange(col.name, table.rows)
  );

  const min = columnRanges.reduce((sum, r) => sum + r.min, 0) + TABLE_BOX_BORDER;
  const max = columnRanges.reduce((sum, r) => sum + r.max, 0) + TABLE_BOX_BORDER;
  const preferred = max; // Natural width is max (show all content)
  const weight = columnRanges.reduce((sum, r) => sum + r.weight, 0) + TABLE_BOX_BORDER;

  // Height: table-header + th row + td rows + wrapper gap + table-box border
  const rowCount = Math.min(table.rows.length, 12);
  const height = TABLE_HEADER_HEIGHT + TABLE_WRAPPER_GAP + TH_HEIGHT + (rowCount * TD_HEIGHT) + TABLE_BOX_BORDER;

  return { min, max, preferred, columnRanges, weight, height, isChart: false };
}

// ═══════════════════════════════════════════════════════════════════════════
// Layout Computation (stacked fallback)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Distribute available width among columns proportionally.
 * Each column gets expanded from its min toward its max based on available space.
 */
function distributeColumnWidths(
  columnRanges: ColumnWidthRange[],
  targetTableWidth: number
): number[] {
  const tableChrome = TABLE_BOX_BORDER;
  const availableForColumns = targetTableWidth - tableChrome;

  const totalMin = columnRanges.reduce((sum, r) => sum + r.min, 0);
  const totalMax = columnRanges.reduce((sum, r) => sum + r.max, 0);

  if (availableForColumns <= totalMin) {
    // Can't shrink below min, use mins
    return columnRanges.map(r => r.min);
  }

  if (availableForColumns >= totalMax) {
    // Have room for max, expand proportionally beyond max to fill
    const base = columnRanges.map(r => r.max);
    const baseTotal = base.reduce((sum, w) => sum + w, 0);
    if (baseTotal === 0) return base;
    const extra = availableForColumns - baseTotal;
    if (extra <= 0) return base;

    const weights = base.map((_, idx) => Math.max(1, columnRanges[idx]!.weight));
    const weightTotal = weights.reduce((sum, w) => sum + w, 0);
    const expanded = base.map((w, idx) => w + Math.floor((extra * weights[idx]!) / weightTotal));
    let distributed = expanded.reduce((sum, w) => sum + w, 0);
    let remaining = availableForColumns - distributed;
    let cursor = 0;
    while (remaining > 0) {
      expanded[cursor] = (expanded[cursor] ?? 0) + 1;
      remaining -= 1;
      cursor = (cursor + 1) % expanded.length;
    }

    return expanded;
  }

  // Distribute proportionally between min and max
  const totalStretch = totalMax - totalMin;
  const stretchFactor = (availableForColumns - totalMin) / totalStretch;

  return columnRanges.map(r => {
    const stretch = (r.max - r.min) * stretchFactor;
    return Math.round(r.min + stretch);
  });
}

/**
 * Main entry point: compute layout for tables.
 * Stacked fallback: each table occupies a full row.
 */
export function computeLayout(
  tables: TableData[],
  containerWidth: number
): LayoutResult {
  if (tables.length === 0 || containerWidth <= 0) {
    return { tables: [], totalHeight: 0 };
  }

  const layouts: TableLayout[] = [];
  let y = 0;

  for (const table of tables) {
    const range = calculateTableWidthRange(table);
    const width = Math.min(range.max, containerWidth);
    const colWidths = range.isChart ? [] : distributeColumnWidths(range.columnRanges, width);

    layouts.push({
      name: table.name,
      x: 0,
      y,
      width,
      height: range.height,
      columnWidths: colWidths,
      isChart: range.isChart,
    });

    y += range.height + GAP;
  }

  return { tables: layouts, totalHeight: y };
}
