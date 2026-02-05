/**
 * Masonry Layout Engine (Spec-driven)
 *
 * Objective:
 * - Implement the bin-packing + upside-down skyline layout from docs/layout-spec.md.
 * - Precompute sizes from content (no DOM measurement), then pack globally.
 * - Use a heuristic, multi-pass search: rank + sort tables, greedily place into
 *   the skyline, score the result, and retry with alternate orders.
 *
 * This file intentionally keeps the packing logic self-contained so future
 * contributors can evolve the heuristic without touching rendering code.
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
  min: number;  // Minimum usable width (clamped at 240px per column)
  max: number;  // Natural width (clamped at 400px per column)
  weight: number; // Unclamped content width for expansion weighting
  headerWidth: number; // Header-only width (never truncated)
  maxContentWidth: number; // Widest content width (unclamped)
}

interface TableWidthRange {
  min: number;           // Sum of column mins + chrome (240px clamp)
  max: number;           // Sum of natural widths + chrome (400px clamp)
  preferred: number;     // Natural width based on content (400px clamp)
  minTable: number;      // Explicit min-table size (240px clamp)
  naturalTable: number;  // Explicit natural-table size (400px clamp)
  maxTable: number;      // Explicit max-table size (natural + 40px/col)
  columnRanges: ColumnWidthRange[];
  weight: number;        // Unclamped content width for expansion weighting
}

function calculateColumnWidthRange(
  columnName: string,
  rows: Array<Record<string, any>>
): ColumnWidthRange {
  // Header width (headers must always be fully visible without truncation)
  const headerWidth = Math.ceil(columnName.length * CHAR_WIDTH + CELL_H_PADDING + SORT_ICON_WIDTH);
  const headerMin = Math.max(MIN_COL_WIDTH, headerWidth);

  // Widest content in column (unclamped)
  let maxChars = columnName.length;
  for (const row of rows) {
    const value = row[columnName];
    const strValue = value == null ? '' : String(value);
    maxChars = Math.max(maxChars, strValue.length);
  }
  const maxContentWidth = Math.ceil(maxChars * CHAR_WIDTH + CELL_H_PADDING + SORT_ICON_WIDTH);

  // Column width bands
  const min = Math.max(headerMin, Math.min(240, maxContentWidth));
  const max = Math.max(headerMin, Math.min(MAX_COL_WIDTH, maxContentWidth));

  const weight = Math.max(headerWidth, maxContentWidth);
  return { min, max, weight, headerWidth, maxContentWidth };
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

  const minTable = columnRanges.reduce((sum, r) => sum + r.min, 0) + TABLE_BOX_BORDER;
  const naturalTable = columnRanges.reduce((sum, r) => sum + r.max, 0) + TABLE_BOX_BORDER;
  const maxTable = columnRanges.reduce((sum, r) => sum + (r.max + 40), 0) + TABLE_BOX_BORDER;
  const preferred = naturalTable; // Natural width is max (show all content)
  const weight = columnRanges.reduce((sum, r) => sum + r.weight, 0) + TABLE_BOX_BORDER;

  // Height: table-header + th row + td rows + wrapper gap + table-box border
  const rowCount = Math.min(table.rows.length, 12);
  const height = TABLE_HEADER_HEIGHT + TABLE_WRAPPER_GAP + TH_HEIGHT + (rowCount * TD_HEIGHT) + TABLE_BOX_BORDER;

  return {
    min: minTable,
    max: naturalTable,
    preferred,
    minTable,
    naturalTable,
    maxTable,
    columnRanges,
    weight,
    height,
    isChart: false,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// Layout Computation (inputs + constraints only)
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

interface TableSpec {
  data: TableData;
  index: number;
  // Inputs for packing:
  // - min: table min width (columns clamped at 240px, never below headers).
  // - max: table natural width (columns clamped at 400px, never below headers).
  // - height: fixed height based on row count.
  min: number;
  max: number;
  height: number;
  columnRanges: ColumnWidthRange[];
  isChart: boolean;
}

function buildTableSpecs(tables: TableData[]): TableSpec[] {
  return tables.map((table, index) => {
    const range = calculateTableWidthRange(table);
    return {
      data: table,
      index,
      min: range.minTable,
      max: range.naturalTable,
      height: range.height,
      columnRanges: range.columnRanges,
      isChart: range.isChart,
    };
  });
}

/**
 * Main entry point: compute layout for tables.
 *
 * Objectives (per spec):
 * - Maximize packing density (minimize total height and unused area).
 * - Use an upside-down skyline: place each table at the lowest possible y.
 * - Respect min/max widths and preserve content where possible.
 *
 * This implementation is a heuristic global packer:
 * 1) Precompute table sizes from content (no DOM measurement).
 * 2) Generate multiple ranked orders (size-based + seeded shuffles).
 * 3) For each order, greedily place into the skyline and score the result.
 * 4) Keep the best score; stop early if we hit a perfect score.
 */
export function computeLayout(
 tables: TableData[],
  containerWidth: number
): LayoutResult {
  /**
   * NOTE FOR FUTURE IMPLEMENTERS
   * - This function intentionally returns an empty layout.
   * - The packing algorithm was removed per request so that only the
   *   inputs, ranges, and constraints remain in this module.
   * - Use buildTableSpecs(tables) to get:
   *   - Per-column header width + max content width.
   *   - Per-table min/natural/max size ranges.
   *   - Per-table height (row-count based).
   * - Use containerWidth and GAP as the global constraints.
   */
  void buildTableSpecs(tables);
  void containerWidth;
  return { tables: [], totalHeight: 0 };
}
