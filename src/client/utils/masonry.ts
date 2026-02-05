/**
 * Optimal Masonry Layout Engine
 * 
 * Full top-down control of table layout:
 * 1. Calculate column widths from content (chars → pixels)
 * 2. Calculate table dimensions (width + height)
 * 3. Optimal bin-packing to minimize height while maximizing horizontal density
 * 4. Return positions AND dimensions for each table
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

function isJunctionTable(schema: Array<{ name: string; type?: string }>): boolean {
  const columns = schema.map(c => c.name);
  if (columns.length < 2 || columns.length > 4) return false;
  
  const idColumns = columns.filter(c => c.toLowerCase().endsWith('_id'));
  if (idColumns.length < 2) return false;
  
  const nonIdColumns = columns.filter(c => !c.toLowerCase().endsWith('_id'));
  return nonIdColumns.length <= 1;
}

// ═══════════════════════════════════════════════════════════════════════════
// Masonry Column Selection (optimize height + density)
// ═══════════════════════════════════════════════════════════════════════════

interface TableWithDims {
  index: number;
  name: string;
  minWidth: number;        // Minimum table width
  maxWidth: number;        // Maximum table width  
  height: number;
  columnRanges: ColumnWidthRange[];
  contentWeight: number;   // Unclamped content width for expansion weighting
  isJunction: boolean;
  isChart: boolean;
}

/**
 * Calculate a "badness" score for a row assignment.
 * Lower is better. Inspired by Knuth-Plass line-breaking.
 * 
 * Prefers:
 * - Rows that fill close to 100% (using max widths)
 * - Final rows can have a single small table
 */
function calculateRowBadness(
  rowIndices: number[],
  tables: TableWithDims[],
  containerWidth: number,
  isFinalRow: boolean
): number {
  if (rowIndices.length === 0) return Infinity;
  
  const gapsWidth = (rowIndices.length - 1) * GAP;
  const availableForTables = containerWidth - gapsWidth;
  
  const totalMin = rowIndices.reduce((sum, i) => sum + tables[i]!.minWidth, 0);
  const totalMax = rowIndices.reduce((sum, i) => sum + tables[i]!.maxWidth, 0);
  
  // Perfect: tables can expand to exactly fill the row
  if (totalMax >= availableForTables && totalMin <= availableForTables) {
    const compressionRatio = (availableForTables - totalMin) / (totalMax - totalMin || 1);
    return (1 - compressionRatio) * 10;
  }
  
  // Row doesn't fill 100% (tables at max width still have space)
  if (totalMax < availableForTables) {
    // We allow expansion beyond max widths to fill the row,
    // so treat this as a good fit.
    return 0;
  }
  
  return 1000;
}

function computeColumnWidthsForSet(
  columnSet: number[],
  tables: TableWithDims[],
  containerWidth: number
): number[] | null {
  if (columnSet.length === 0) return null;
  
  const gapsWidth = (columnSet.length - 1) * GAP;
  const availableForTables = containerWidth - gapsWidth;
  if (availableForTables <= 0) return null;
  
  const totalMin = columnSet.reduce((sum, i) => sum + tables[i]!.minWidth, 0);
  const totalMax = columnSet.reduce((sum, i) => sum + tables[i]!.maxWidth, 0);
  
  if (totalMin > availableForTables) {
    return null;
  }
  
  const baseWidths = columnSet.map(i => {
    const t = tables[i]!;
    if (totalMax <= availableForTables) {
      return t.maxWidth;
    } else if (totalMin >= availableForTables) {
      return t.minWidth;
    }
    const stretchFactor = (availableForTables - totalMin) / (totalMax - totalMin);
    return Math.round(t.minWidth + (t.maxWidth - t.minWidth) * stretchFactor);
  });
  
  const baseTotal = baseWidths.reduce((sum, w) => sum + w, 0);
  if (baseTotal >= availableForTables) return baseWidths;
  
  const extra = availableForTables - baseTotal;
  const weights = columnSet.map(i => Math.max(1, tables[i]!.contentWeight));
  const weightTotal = weights.reduce((sum, w) => sum + w, 0);
  
  const expanded = baseWidths.map((w, idx) => w + Math.floor((extra * weights[idx]!) / weightTotal));
  let distributed = expanded.reduce((sum, w) => sum + w, 0);
  let remaining = availableForTables - distributed;
  let cursor = 0;
  while (remaining > 0) {
    expanded[cursor] = (expanded[cursor] ?? 0) + 1;
    remaining -= 1;
    cursor = (cursor + 1) % expanded.length;
  }
  
  return expanded;
}

// ═══════════════════════════════════════════════════════════════════════════
// Layout Computation (with flexible width distribution)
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
 * Row-based packing with variable widths (no holes).
 * Preserves order and expands within/beyond max to fully fill each row.
 */
interface RowEntry {
  layoutIndex: number;
  tableIndex: number;
}

function assignPositionsFreeform(
  tables: TableWithDims[],
  containerWidth: number,
  tableOrder: number[]
): TableLayout[] {
  if (tableOrder.length === 0 || containerWidth <= 0) return [];

  const layouts: TableLayout[] = [];

  let rowY = 0;
  let rowHeight = 0;
  let rowUsed = 0;
  let rowEntries: RowEntry[] = [];

  const finalizeRow = () => {
    if (rowEntries.length === 0) return;
    const remaining = containerWidth - rowUsed;
    if (remaining > 0) {
      // Expand within max first, then beyond max (minimize expansion).
      let remainingExtra = remaining;

      // Fill slack toward max.
      while (remainingExtra > 0) {
        let bestSlack = 0;
        let bestIdx = -1;
        for (const entry of rowEntries) {
          const layout = layouts[entry.layoutIndex]!;
          const t = tables[entry.tableIndex]!;
          const slack = Math.max(0, t.maxWidth - layout.width);
          if (slack > bestSlack) {
            bestSlack = slack;
            bestIdx = entry.layoutIndex;
          }
        }
        if (bestSlack <= 0 || bestIdx === -1) break;
        const add = Math.min(bestSlack, remainingExtra);
        layouts[bestIdx]!.width += add;
        remainingExtra -= add;
      }

      // If still remaining, expand the table with the largest max width / weight.
      if (remainingExtra > 0) {
        let bestIdx = rowEntries[0]!.layoutIndex;
        let bestScore = -Infinity;
        for (const entry of rowEntries) {
          const t = tables[entry.tableIndex]!;
          const score = Math.max(t.maxWidth, t.contentWeight);
          if (score > bestScore) {
            bestScore = score;
            bestIdx = entry.layoutIndex;
          }
        }
        layouts[bestIdx]!.width += remainingExtra;
      }

      // Recompute column widths for resized tables in this row.
      for (const entry of rowEntries) {
        const layout = layouts[entry.layoutIndex]!;
        const t = tables[entry.tableIndex]!;
        if (!t.isChart) {
          layout.columnWidths = distributeColumnWidths(t.columnRanges, layout.width);
        }
      }
    }

    // Reflow x positions to avoid gaps.
    let cursor = 0;
    for (const entry of rowEntries) {
      const layout = layouts[entry.layoutIndex]!;
      layout.x = cursor;
      layout.y = rowY;
      cursor += layout.width + GAP;
    }

    // Next row
    rowY += rowHeight + GAP;
    rowHeight = 0;
    rowUsed = 0;
    rowEntries = [];
  };

  for (const tableIndex of tableOrder) {
    const t = tables[tableIndex]!;
    const minW = Math.min(t.minWidth, containerWidth);
    const maxW = Math.min(t.maxWidth, containerWidth);

    const gap = rowEntries.length > 0 ? GAP : 0;
    const required = gap + minW;
    if (rowUsed + required > containerWidth) {
      finalizeRow();
    }

    const newGap = rowEntries.length > 0 ? GAP : 0;
    const remaining = containerWidth - rowUsed - newGap;
    const width = Math.min(maxW, remaining);

    const layoutIndex = layouts.length;
    layouts.push({
      name: t.name,
      x: rowUsed + newGap,
      y: rowY,
      width,
      height: t.height,
      columnWidths: t.isChart ? [] : distributeColumnWidths(t.columnRanges, width),
      isChart: t.isChart,
    });

    rowEntries.push({ layoutIndex, tableIndex });
    rowUsed += newGap + width;
    rowHeight = Math.max(rowHeight, t.height);
  }

  finalizeRow();

  return layouts;
}


/**
 * Main entry point: compute optimal layout for tables
 */
export function computeLayout(
  tables: TableData[],
  containerWidth: number
): LayoutResult {
  if (tables.length === 0 || containerWidth <= 0) {
    return { tables: [], totalHeight: 0 };
  }
  
  // Step 1: Calculate width ranges for all tables
  const tablesWithDims: TableWithDims[] = tables.map((t, index) => {
    const range = calculateTableWidthRange(t);
    return {
      index,
      name: t.name,
      minWidth: Math.min(range.min, containerWidth),
      maxWidth: Math.min(range.max, containerWidth),
      height: range.height,
      columnRanges: range.columnRanges,
      contentWeight: range.weight,
      isJunction: !range.isChart && isJunctionTable(t.schema),
      isChart: range.isChart,
    };
  });
  
  // Step 2: Choose column set that minimizes height, then badness, then prefers more columns
  const n = tablesWithDims.length;
  const maxMask = 1 << n;
  const tableOrder = [...tablesWithDims]
    .map(t => t.index)
    .sort((a, b) => {
      const ta = tablesWithDims[a]!;
      const tb = tablesWithDims[b]!;
      const weightDiff = tb.contentWeight - ta.contentWeight;
      const weightTol = Math.max(tb.contentWeight, ta.contentWeight) * 0.05;
      if (Math.abs(weightDiff) > weightTol) return weightDiff;
      if (tb.height !== ta.height) return tb.height - ta.height;
      if (tb.minWidth !== ta.minWidth) return tb.minWidth - ta.minWidth;
      return ta.index - tb.index;
    });
  
  const layouts = assignPositionsFreeform(tablesWithDims, containerWidth, tableOrder);
  const height = layouts.length > 0
    ? Math.max(...layouts.map(l => l.y + l.height))
    : 0;
  
  return { tables: layouts, totalHeight: height };
}
